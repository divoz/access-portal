import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { ApiError } from '../common/api-error.js';
import type { AuthContext, AuthenticatedRequest } from './session.js';

/**
 * The session SessionGuard attached to the request. Throws 401 if there is
 * none, so a route that forgot the guard fails closed instead of running
 * without a user.
 */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthContext => {
    const auth = ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth;
    if (!auth)
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    return auth;
  },
);
