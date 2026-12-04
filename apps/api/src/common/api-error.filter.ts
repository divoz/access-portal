import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiError } from './api-error.js';

const GENERIC: Record<number, { code: string; message: string }> = {
  400: { code: 'BAD_REQUEST', message: 'The request is not valid.' },
  401: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
  403: { code: 'FORBIDDEN', message: 'You do not have permission to do this.' },
  404: { code: 'NOT_FOUND', message: 'Not found.' },
  409: {
    code: 'CONFLICT',
    message: 'The request conflicts with the current state.',
  },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large.' },
  429: {
    code: 'TOO_MANY_REQUESTS',
    message: 'Too many requests. Try again later.',
  },
};
const INTERNAL = { code: 'INTERNAL_ERROR', message: 'Something went wrong.' };

/**
 * Sends every error as { "error": { "code", "message" } } (system design, step 6).
 * ApiError bodies pass through; other HTTP errors get a generic message for
 * their status, so framework messages (which can echo paths or input) never
 * reach the client. Anything else is a 500, logged with its stack.
 */
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiError');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof ApiError) {
      res.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      res
        .status(status)
        .json({
          error: GENERIC[status] ?? (status >= 500 ? INTERNAL : GENERIC[400]),
        });
      return;
    }
    this.logger.error(
      exception instanceof Error ? exception.stack : String(exception),
    );
    res.status(500).json({ error: INTERNAL });
  }
}
