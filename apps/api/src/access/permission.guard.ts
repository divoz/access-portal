import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error.js';
import { readAccessLabels } from './access.decorators.js';
import { AuthenticatedRequest } from '../auth/session.js';
import { PermissionService } from './permission.service.js';

/**
 * Global guard that decides, from the route's access label, whether the
 * signed-in user may use it. Runs after SessionGuard (order fixed in
 * access.module.ts).
 *
 * TODO(maintainer): security-critical, written by the maintainer (CLAUDE.md).
 * Until then this stub denies every request with 403. It must:
 *
 * 1. Read the labels from the route METHOD only:
 *      const labels = readAccessLabels(context.getHandler());
 *    (from ./access.decorators.js). Never read the controller class:
 *    class-level labels are not allowed.
 * 2. labels.public → return true.
 * 3. No req.auth (getRequest<AuthenticatedRequest>()) → throw
 *      new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
 *    A safety net: SessionGuard should already have stopped the request.
 * 4. labels.authenticated → return true.
 * 5. labels.permissions (non-empty) →
 *      const { permissions } = await this.permissions.forUser(req.auth.userId);
 *    return true if the user holds ANY of labels.permissions.
 * 6. Everything else (no label, or none of the permissions):
 *      await this.permissions.recordDenied(req, labels.permissions ?? []);
 *      throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to do this.');
 *    recordDenied never throws; if it ever did, the request must still be
 *    denied, never allowed. Same 403 body in every case.
 *
 * Inject PermissionService (./permission.service.js) through the constructor;
 * AccessModule provides it.
 * Tests that depend on this: test/access.e2e-spec.ts, and the /auth/me and
 * logout tests in test/auth.e2e-spec.ts (@Authenticated() routes).
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly permissions: PermissionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const labels = readAccessLabels(context.getHandler());
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (labels.public) {
      return true;
    }

    if (!req.auth) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    }

    if (labels.authenticated) {
      return true;
    }

    if (labels.permissions?.length) {
      const { permissions } = await this.permissions.forUser(req.auth.userId);
      if (
        labels.permissions.some((permission) =>
          permissions.includes(permission),
        )
      ) {
        return true;
      }
    }

    try {
      await this.permissions.recordDenied(req, labels.permissions ?? []);
    } catch {
      // Recording a denial must never turn it into an allowed request.
    }
    throw new ApiError(
      403,
      'FORBIDDEN',
      'You do not have permission to do this.',
    );
  }
}
