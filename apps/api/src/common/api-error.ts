import { HttpException } from '@nestjs/common';

/**
 * An error in the API's one shape: { "error": { "code", "message" } }.
 * The message is sent to the client, so it must never contain a password,
 * a session token or other request input.
 */
export class ApiError extends HttpException {
  constructor(status: number, code: string, message: string) {
    super({ error: { code, message } }, status);
  }
}
