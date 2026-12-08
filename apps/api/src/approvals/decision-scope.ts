import type { Prisma } from '@prisma/client';

/**
 * Whose requests a user may decide (system design, step 7, layer 2). Used
 * inside the query, never after loading, so a request outside the scope is
 * not found (404):
 *
 * (a) the requester's CURRENT manager is the user, and the user holds
 *     'request:decide' (step 13: the approver is worked out at decision time);
 * (b) the requester has no manager, and the user holds
 *     'request:decide_unmanaged' (admins only: the no-manager exception);
 *
 * and in both cases the requester is not the user. Admins never hold
 * 'request:decide', so they can't decide for anyone who has a manager.
 *
 * Rules whose permission the user lacks are left out of the OR. With none
 * left, the result matches nothing: never {}, which matches everything.
 *
 * Used by GET /approvals (with status = pending) and by the conditional update
 * of a decision, so a manager change between reading and writing a request
 * makes the update match nothing.
 */
export function decidableBy(
  userId: string,
  permissions: readonly string[],
): Prisma.AccessRequestWhereInput {
  console.log('decidableBy ', { userId, permissions });
  const rules: Prisma.AccessRequestWhereInput[] = [];
  if (permissions.includes('request:decide')) {
    rules.push({ requester: { managerId: userId } });
  }
  if (permissions.includes('request:decide_unmanaged')) {
    rules.push({ requester: { managerId: null } });
  }
  if (rules.length === 0) {
    return { id: { in: [] } };
  }
  console.log('rules decidableBy return ', {
    AND: [{ requesterId: { not: userId } }, { OR: rules }],
  });
  return { AND: [{ requesterId: { not: userId } }, { OR: rules }] };
}

/**
 * The lookup for POST /requests/:id/decision: the requests the user may
 * decide, plus the user's own. Finding one's own request lets the service
 * answer 403 SELF_APPROVAL (the caller already knows it exists) instead of
 * 404. Anything else is not found.
 */
export function decisionLookup(
  userId: string,
  permissions: readonly string[],
): Prisma.AccessRequestWhereInput {

  return { OR: [decidableBy(userId, permissions), { requesterId: userId }] };
}
