# Custom Error Fields: Fork Intent Documentation

## Why This Fork Exists

This is a fork of [trpc-to-openapi](https://github.com/mcampa/trpc-to-openapi) with a single modification: **custom error fields flow through to REST API responses**.

## The Problem

Standard trpc-to-openapi has a fixed error response structure:
```json
{
  "message": "Something went wrong",
  "code": "BAD_REQUEST"
}
```

We need to include **custom metadata** in error responses (e.g., `errorId`, `timestamp`, `details`) for:
- Error tracking/correlation
- Debugging in production
- Client-side error handling with rich context

## The Solution

### 1. Extended Error Response Type

**File:** `src/types.ts:67-71`

```typescript
export type OpenApiErrorResponse = {
  message: string;
  code: TRPC_ERROR_CODE_KEY;
  issues?: $ZodIssue[];
} & Record<string, any>;  // ← Allows arbitrary custom fields
```

### 2. Custom Field Extraction

**File:** `src/adapters/node-http/core.ts:228-246`

Custom fields are collected from two sources:

1. **errorFormatter output** (`...errorShape`) - fields added via tRPC's errorFormatter
2. **TRPCError instance properties** (`...customErrorFields`) - fields added directly to error objects

Sensitive fields are explicitly filtered out: `cause`, `stack`, `name`, `message`, `code`

```typescript
// Extract custom public properties from the error instance
const customErrorFields: Record<string, unknown> = {};
for (const key of Object.keys(error)) {
  if (key !== 'cause' && key !== 'stack' && key !== 'name' && key !== 'message' && key !== 'code') {
    customErrorFields[key] = errorAsRecord[key];
  }
}

const body: OpenApiErrorResponse = {
  ...errorShape,        // From errorFormatter
  ...customErrorFields, // From TRPCError instance (filtered)
  message: ...,
  code: error.code,
  issues: ...,
};
```

## Usage

### Option 1: Via errorFormatter

```typescript
const t = initTRPC.create({
  errorFormatter: ({ shape, error }) => ({
    ...shape,
    errorId: 'err_abc123',
    timestamp: new Date().toISOString(),
  }),
});
```

### Option 2: Via TRPCError subclass

```typescript
class AppError extends TRPCError {
  public errorId: string;
  public timestamp: string;

  constructor(opts: { code: TRPC_ERROR_CODE_KEY; message: string; errorId: string }) {
    super(opts);
    this.errorId = opts.errorId;
    this.timestamp = new Date().toISOString();
  }
}

throw new AppError({
  code: 'BAD_REQUEST',
  message: 'Validation failed',
  errorId: 'err_abc123',
});
```

**REST Response (both options):**
```json
{
  "code": "BAD_REQUEST",
  "message": "Validation failed",
  "errorId": "err_abc123",
  "timestamp": "2024-01-15T10:30:00.000Z"
}
```

## Upstream

Original library: https://github.com/mcampa/trpc-to-openapi
