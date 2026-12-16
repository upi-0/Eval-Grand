import type { ErrorHandler } from 'hono';
import { ZodError } from 'zod';
import { ServiceError } from '../services/responseAudit.service.js';

export const errorHandler: ErrorHandler = (err, c) => {
  if (err instanceof ServiceError) {
    return c.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      },
      err.statusCode as 400 | 401 | 403 | 404 | 409 | 500,
    );
  }

  if (err instanceof ZodError) {
    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Payload tidak valid',
          details: err.flatten(),
        },
      },
      400,
    );
  }

  console.error('[core-api] Unhandled error:', err);
  return c.json(
    {
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Terjadi kesalahan internal pada server',
      },
    },
    500,
  );
};
