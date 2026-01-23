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

### Extended Error Response Type

**File:** `src/types.ts:67-71`

```typescript
export type OpenApiErrorResponse = {
  message: string;
  code: TRPC_ERROR_CODE_KEY;
  issues?: $ZodIssue[];
} & Record<string, any>;  // ← Allows arbitrary custom fields
```

The library already spreads `...errorShape` in `src/adapters/node-http/core.ts:228`, so custom fields from your error formatter flow through automatically.

## Usage

```typescript
// In your tRPC error formatter
const t = initTRPC.create({
  errorFormatter: ({ shape, error }) => ({
    ...shape,
    data: {
      ...shape.data,
      errorId: 'err_abc123',
      timestamp: new Date().toISOString(),
    },
  }),
});
```

**REST Response:**
```json
{
  "code": "BAD_REQUEST",
  "message": "Validation failed",
  "data": {
    "errorId": "err_abc123",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

## Upstream

Original library: https://github.com/mcampa/trpc-to-openapi
