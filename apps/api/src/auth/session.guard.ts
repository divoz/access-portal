import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AuthenticatedRequest,
  hashSessionToken,
  SESSION_COOKIE,
} from './session.js';

/**
 * Checks the session cookie on routes that need a signed-in user.
 *
 * TODO(maintainer): security-critical, written by the maintainer (CLAUDE.md).
 * Until then this stub rejects every request, so nothing is reachable by
 * accident. It must:
 *
 * 1. Read the session cookie: `req.cookies[SESSION_COOKIE]` (cookie-parser is
 *    set up in app.setup.ts). Missing or not a string → 401.
 * 2. Hash it with `hashSessionToken()` from ./session.js (SHA-256, hex). Never
 *    log, store or echo the raw token.
 * 3. Find the session in ONE Prisma query, with every condition in the WHERE:
 *      tokenHash = hash, revokedAt = null, expiresAt > now,
 *      user: { status: 'active' }
 *    select: { id, userId }. A disabled user's sessions stop working at once.
 * 4. Attach `req.auth = { sessionId, userId }` (type `AuthContext` in
 *    ./session.js). `@CurrentAuth()`, `GET /auth/me` and `POST /auth/logout`
 *    read exactly this shape.
 * 5. Return true. For every failure (no cookie, unknown, expired, revoked,
 *    disabled user) throw the same error:
 *      new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
 *
 * Inject PrismaService through the constructor; AuthModule already provides it.
 * Tests that depend on this: "GET /auth/me" and "POST /auth/logout" in
 * test/auth.e2e-spec.ts.
 */

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();

    // TODO 1: read the token from the cookie
    const token = req.cookies?.[SESSION_COOKIE];

    // TODO 2: if it isn't a string, throw the 401
    if (typeof token !== 'string') {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    }

    // TODO 3: find ONE session matching all 4 conditions, in one query
    const session = await this.prisma.session.findUnique({
      where: {
        tokenHash: hashSessionToken(token),
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { status: 'active' },
      },
      select: { id: true, userId: true },
    });

    // TODO 4: if nothing was found, throw the same 401
    if (!session) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    }

    // TODO 5: attach { sessionId, userId } to req.auth
    req.auth = { sessionId: session.id, userId: session.userId };

    return true;
  }
}
