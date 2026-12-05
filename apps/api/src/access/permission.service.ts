import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedRequest } from '../auth/session.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface UserAccess {
  roles: string[];
  permissions: string[];
}

/**
 * The one rule for "what may this user do", used by GET /auth/me and by
 * PermissionGuard. Read from the database on every call, with no cache, so a
 * role change applies on the user's next request.
 */
@Injectable()
export class PermissionService {
  private readonly logger = new Logger(PermissionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Roles and permissions (sorted, no duplicates) of an active user.
   * Empty for an unknown or disabled user, so they can never pass a check.
   */
  async forUser(userId: string): Promise<UserAccess> {
    const roles = await this.prisma.role.findMany({
      where: { users: { some: { userId, user: { status: 'active' } } } },
      select: {
        key: true,
        permissions: { select: { permission: { select: { key: true } } } },
      },
    });
    return {
      roles: roles.map((r) => r.key).sort(),
      permissions: [
        ...new Set(
          roles.flatMap((r) => r.permissions.map((p) => p.permission.key)),
        ),
      ].sort(),
    };
  }

  /**
   * Writes a permission.denied audit event for a 403. Never throws: if the
   * write fails, the error is logged and the caller still denies the request.
   *
   * Records the route's path pattern (e.g. /api/v1/requests/:id), never the
   * URL as requested, which could carry query strings, ids or tokens.
   */
  async recordDenied(
    req: AuthenticatedRequest,
    required: readonly string[],
  ): Promise<void> {
    const method = req.method;
    const path = routePattern(req);
    try {
      await this.audit.record({
        actorType: req.auth ? 'user' : 'anonymous',
        actorId: req.auth?.userId ?? null,
        action: 'permission.denied',
        targetType: 'route',
        targetId: `${method} ${path}`,
        metadata: { method, path, required: [...required] },
      });
    } catch (error) {
      this.logger.error(
        `Could not record permission.denied for ${method} ${path}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

/** The matched route's pattern, never the requested URL. */
function routePattern(req: AuthenticatedRequest): string {
  const routePath: unknown = (req.route as { path?: unknown } | undefined)
    ?.path;
  return typeof routePath === 'string'
    ? `${req.baseUrl}${routePath}`
    : '(unknown route)';
}
