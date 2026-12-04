import type { CookieOptions, Request } from 'express';
import { createHash } from 'node:crypto';

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

/** Attributes used both to set and to clear the cookie (they must match to clear it). */
export const SESSION_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
};

/** SHA-256 of the cookie token, hex. Only this is stored in sessions.token_hash. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** What SessionGuard attaches to the request once a session is valid. */
export interface AuthContext {
  sessionId: string;
  userId: string;
}

export type AuthenticatedRequest = Request & { auth?: AuthContext };
