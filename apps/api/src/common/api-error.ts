import { HttpException } from '@nestjs/common';

/**
 * An error in the API's one shape: { "error": { "code", "message" } }, plus an
 * optional "details" object for data the client needs to act on (for example
 * the existing request's id on a duplicate). The message and details are sent
 * to the client, so they must never contain a password, a session token or
 * other request input.
 */
export class ApiError extends HttpException {
  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(
      { error: details ? { code, message, details } : { code, message } },
      status,
    );
  }
}
