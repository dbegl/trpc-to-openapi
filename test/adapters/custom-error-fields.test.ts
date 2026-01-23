import { TRPCError, initTRPC } from '@trpc/server';
import { Server } from 'http';
import fetch from 'node-fetch';
import { z } from 'zod';

import {
  CreateOpenApiHttpHandlerOptions,
  OpenApiMeta,
  OpenApiRouter,
  createOpenApiHttpHandler,
} from '../../src';

// @ts-expect-error - global fetch
global.fetch = fetch;

let server: Server;

const createHttpServerWithRouter = <TRouter extends OpenApiRouter>(
  handlerOpts: CreateOpenApiHttpHandlerOptions<TRouter>,
) => {
  const openApiHttpHandler = createOpenApiHttpHandler<TRouter>({
    router: handlerOpts.router,
    createContext: handlerOpts.createContext,
    responseMeta: handlerOpts.responseMeta,
    onError: handlerOpts.onError,
  } as any);

  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  server = new Server((req, res) => openApiHttpHandler(req, res));

  server.listen(0);
  const port = (server.address() as any).port as number;
  const url = `http://localhost:${port}`;

  return { url, close: () => server.close() };
};

describe('custom error fields', () => {
  afterEach(() => {
    server?.close();
  });

  test('custom fields from errorFormatter appear in response', async () => {
    const t = initTRPC
      .meta<OpenApiMeta>()
      .context<any>()
      .create({
        errorFormatter: ({ shape, error }) => ({
          ...shape,
          data: {
            ...shape.data,
            errorId: 'err_12345',
            timestamp: '2024-01-01T00:00:00Z',
            customField: 'custom-value',
          },
        }),
      });

    const appRouter = t.router({
      fail: t.procedure
        .meta({ openapi: { method: 'GET', path: '/fail' } })
        .input(z.void())
        .output(z.object({ success: z.boolean() }))
        .query(() => {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Something went wrong',
          });
        }),
    });

    const { url, close } = createHttpServerWithRouter({ router: appRouter });

    try {
      const res = await fetch(`${url}/fail`, { method: 'GET' });
      const body = (await res.json()) as any;

      expect(res.status).toBe(400);
      expect(body.code).toBe('BAD_REQUEST');
      expect(body.message).toBe('Something went wrong');

      // Custom fields from errorFormatter should be present
      expect(body.data.errorId).toBe('err_12345');
      expect(body.data.timestamp).toBe('2024-01-01T00:00:00Z');
      expect(body.data.customField).toBe('custom-value');
    } finally {
      close();
    }
  });

  test('nested custom data structures are preserved', async () => {
    const t = initTRPC
      .meta<OpenApiMeta>()
      .context<any>()
      .create({
        errorFormatter: ({ shape }) => ({
          ...shape,
          data: {
            ...shape.data,
            metadata: {
              service: 'user-service',
              requestId: 'req_abc123',
              trace: ['db.query', 'user.findOne'],
            },
          },
        }),
      });

    const appRouter = t.router({
      nested: t.procedure
        .meta({ openapi: { method: 'GET', path: '/nested' } })
        .input(z.void())
        .output(z.object({ success: z.boolean() }))
        .query(() => {
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Database error',
          });
        }),
    });

    const { url, close } = createHttpServerWithRouter({ router: appRouter });

    try {
      const res = await fetch(`${url}/nested`, { method: 'GET' });
      const body = (await res.json()) as any;

      expect(res.status).toBe(500);
      expect(body.data.metadata).toEqual({
        service: 'user-service',
        requestId: 'req_abc123',
        trace: ['db.query', 'user.findOne'],
      });
    } finally {
      close();
    }
  });

  test('validation errors include Zod issues', async () => {
    const t = initTRPC.meta<OpenApiMeta>().context<any>().create();

    const appRouter = t.router({
      validate: t.procedure
        .meta({ openapi: { method: 'POST', path: '/validate' } })
        .input(
          z.object({
            email: z.string().email(),
            age: z.number().min(18),
          }),
        )
        .output(z.object({ success: z.boolean() }))
        .mutation(() => ({ success: true })),
    });

    const { url, close } = createHttpServerWithRouter({ router: appRouter });

    try {
      const res = await fetch(`${url}/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email', age: 15 }),
      });
      const body = (await res.json()) as any;

      expect(res.status).toBe(400);
      expect(body.code).toBe('BAD_REQUEST');
      expect(body.message).toBe('Input validation failed');
      expect(body.issues).toBeDefined();
      expect(Array.isArray(body.issues)).toBe(true);
      expect(body.issues.length).toBeGreaterThan(0);
    } finally {
      close();
    }
  });

  test('custom fields from TRPCError subclass appear in response', async () => {
    // Define a custom error class with additional fields
    class AppError extends TRPCError {
      public errorId: string;
      public statusCode: number;
      public targetUrl?: string;

      constructor(opts: {
        code: typeof TRPCError.prototype.code;
        message: string;
        errorId: string;
        statusCode: number;
        targetUrl?: string;
      }) {
        super({ code: opts.code, message: opts.message });
        this.errorId = opts.errorId;
        this.statusCode = opts.statusCode;
        this.targetUrl = opts.targetUrl;
      }
    }

    const t = initTRPC.meta<OpenApiMeta>().context<any>().create();

    const appRouter = t.router({
      custom: t.procedure
        .meta({ openapi: { method: 'GET', path: '/custom' } })
        .input(z.void())
        .output(z.object({ success: z.boolean() }))
        .query(() => {
          throw new AppError({
            code: 'BAD_REQUEST',
            message: 'Custom error with fields',
            errorId: 'err_subclass_123',
            statusCode: 422,
            targetUrl: '/redirect-here',
          });
        }),
    });

    const { url, close } = createHttpServerWithRouter({ router: appRouter });

    try {
      const res = await fetch(`${url}/custom`, { method: 'GET' });
      const body = (await res.json()) as any;

      expect(res.status).toBe(400);
      expect(body.code).toBe('BAD_REQUEST');
      expect(body.message).toBe('Custom error with fields');

      // Custom fields from TRPCError subclass should be present
      expect(body.errorId).toBe('err_subclass_123');
      expect(body.statusCode).toBe(422);
      expect(body.targetUrl).toBe('/redirect-here');

      // Sensitive fields should NOT be present
      expect(body.stack).toBeUndefined();
      expect(body.cause).toBeUndefined();
      expect(body.name).toBeUndefined();
    } finally {
      close();
    }
  });

  test('TRPCError subclass fields combined with errorFormatter fields', async () => {
    class AppError extends TRPCError {
      public errorId: string;

      constructor(opts: { code: typeof TRPCError.prototype.code; message: string; errorId: string }) {
        super({ code: opts.code, message: opts.message });
        this.errorId = opts.errorId;
      }
    }

    const t = initTRPC
      .meta<OpenApiMeta>()
      .context<any>()
      .create({
        errorFormatter: ({ shape }) => ({
          ...shape,
          data: {
            ...shape.data,
            fromFormatter: 'formatter-value',
          },
        }),
      });

    const appRouter = t.router({
      combined: t.procedure
        .meta({ openapi: { method: 'GET', path: '/combined' } })
        .input(z.void())
        .output(z.object({ success: z.boolean() }))
        .query(() => {
          throw new AppError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Combined error',
            errorId: 'err_combined_456',
          });
        }),
    });

    const { url, close } = createHttpServerWithRouter({ router: appRouter });

    try {
      const res = await fetch(`${url}/combined`, { method: 'GET' });
      const body = (await res.json()) as any;

      expect(res.status).toBe(500);
      expect(body.code).toBe('INTERNAL_SERVER_ERROR');
      expect(body.message).toBe('Combined error');

      // Field from TRPCError subclass
      expect(body.errorId).toBe('err_combined_456');

      // Field from errorFormatter
      expect(body.data.fromFormatter).toBe('formatter-value');
    } finally {
      close();
    }
  });

  test('standard error fields are always present', async () => {
    const t = initTRPC.meta<OpenApiMeta>().context<any>().create();

    const appRouter = t.router({
      notFound: t.procedure
        .meta({ openapi: { method: 'GET', path: '/resource/{id}' } })
        .input(z.object({ id: z.string() }))
        .output(z.object({ data: z.string() }))
        .query(({ input }) => {
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: `Resource ${input.id} not found`,
          });
        }),
    });

    const { url, close } = createHttpServerWithRouter({ router: appRouter });

    try {
      const res = await fetch(`${url}/resource/123`, { method: 'GET' });
      const body = (await res.json()) as any;

      expect(res.status).toBe(404);
      expect(typeof body.message).toBe('string');
      expect(body.message).toBe('Resource 123 not found');
      expect(body.code).toBe('NOT_FOUND');
    } finally {
      close();
    }
  });
});
