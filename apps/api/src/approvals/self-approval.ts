import { ApiError } from '../common/api-error.js';

/**
 * The error for "you can't decide your own request". Its own class, so
 * ApprovalsService can recognise it after the transaction has rolled back,
 * write decision.self_approval_blocked to the audit log, and rethrow it.
 */
export class SelfApprovalError extends ApiError {
  constructor() {
    super(403, 'SELF_APPROVAL', 'You cannot decide your own request.');
  }
}

/**
 * Nobody decides their own request (system design, steps 1, 7 and 10).
 * Written by hand (security-critical, see CLAUDE.md).
 *
 * Called by ApprovalsService.decide right after the request is found inside
 * the caller's decision scope, before any status, version or hard check.
 * Keep it pure: no database access and no audit write here. It throws only
 * SelfApprovalError, which the service audits after the rollback.
 * A database trigger (decisions_no_self_approval) is the backstop.
 */
export function assertNotSelfApproval(
  approverId: string,
  requesterId: string,
): void {
  if (requesterId === approverId) {
    throw new SelfApprovalError();
  }
}
