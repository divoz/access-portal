import type { Prisma } from '@prisma/client';

/**
 * Which access requests a user may see through GET /requests/:id (system
 * design, step 7, layer 2). The service combines it with the id:
 *
 *   findFirst({ where: { AND: [{ id }, requestVisibleTo(userId, permissions)] } })
 *
 * so a request outside the scope is simply not found (404, never 403), and
 * nothing is loaded before the rule applies.
 *
 * Written by hand (security-critical, see CLAUDE.md).
 * Admins return early with {}: Prisma ignores an empty {} inside an OR,
 * so pushing it into the rules would NOT give "everything".
 * Return an OR of these three rules; a user matching none sees nothing:
 *
 * (a) Own request: the user holds 'request:read_own' AND
 *       requesterId = userId.
 *     RBAC and ownership both apply.
 * (b) A report's request: the user holds 'request:decide' AND
 *       requester.managerId = userId.
 *     Every status (pending, approved, rejected, cancelled), so a manager
 *     can look back at decided requests. The manager is the requester's
 *     CURRENT manager_id (step 13).
 * (c) Any request: the user holds 'request:read_all'.
 *
 * `permissions` comes from PermissionService.forUser (the same list the
 * guard checked). Rules whose permission the user lacks must not appear in
 * the OR at all; with none left, keep returning a where that matches nothing,
 * never an empty object (which matches everything).
 *
 * Tests that depend on this: the GET /api/v1/requests/:id block in
 * test/requests.e2e-spec.ts.
 */
export function requestVisibleTo(
  userId: string,
  permissions: readonly string[],
): Prisma.AccessRequestWhereInput {
  // admin: every request
  if (permissions.includes('request:read_all')) {
    return {};
  }

  const rules: Prisma.AccessRequestWhereInput[] = [];

  // my own requests
  if (permissions.includes('request:read_own')) {
    rules.push({ requesterId: userId });
  }

  // requests from people I manage
  if (permissions.includes('request:decide')) {
    rules.push({ requester: { managerId: userId } });
  }

  // No matching permission: match NOTHING (never {} here)
  if (rules.length === 0) {
    return { id: { in: [] } };
  }

  return { OR: rules };
}
