import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';

import {
  AuthenticatedRequest,
  hashSessionToken,
  SESSION_COOKIE,
} from './session.js';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC } from '../access/access.decorators.js';

/**
 * Lets a request through only with a valid session cookie.
 * All conditions are checked in one query, so a missing check can only
 * deny access, never grant it. Every failure returns the same 401.
 * Written by hand (security-critical, see CLAUDE.md).
 */

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (this.reflector.get(IS_PUBLIC, context.getHandler())) {
      return true;
    }

    // Read the session token from the cookie
    const token = req.cookies?.[SESSION_COOKIE];

    // No cookie: not signed in
    if (typeof token !== 'string') {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    }

    // One query: hash matches, not revoked, not expired, user active
    const session = await this.prisma.session.findUnique({
      where: {
        tokenHash: hashSessionToken(token),
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { status: 'active' },
      },
      select: { id: true, userId: true },
    });

    // Same 401 for every failure, so nothing is revealed
    if (!session) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    }

    // Controllers read this
    req.auth = { sessionId: session.id, userId: session.userId };

    return true;
  }
}
