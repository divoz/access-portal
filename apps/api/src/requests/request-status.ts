import type { RequestStatus } from '@prisma/client';

/**
 * The one rule for how an access request's status may change (system design,
 * step 4). Anything not listed is refused. Who may make a move (the requester
 * cancels, the manager decides) is checked in the query that makes it.
 *
 * pending → cancelled: the requester, slice 4.
 * pending → approved / rejected: the approver, slice 5.
 */
const ALLOWED: Readonly<Record<RequestStatus, readonly RequestStatus[]>> = {
  pending: ['approved', 'rejected', 'cancelled'],
  approved: [],
  rejected: [],
  cancelled: [],
};

export function canTransition(from: RequestStatus, to: RequestStatus): boolean {
  return ALLOWED[from].includes(to);
}

/**
 * The statuses a request may be in to move to `to`. Used in the WHERE of the
 * conditional update, so the update and this rule can't disagree.
 */
export function statusesThatCanMoveTo(to: RequestStatus): RequestStatus[] {
  return (Object.keys(ALLOWED) as RequestStatus[]).filter((from) =>
    canTransition(from, to),
  );
}
