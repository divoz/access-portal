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
 * Called by ApprovalsService.decide right after the request is found inside
 * the caller's decision scope, before any status, version or hard check.
 * A database trigger (decisions_no_self_approval) is the backstop.
 *
 * Nobody approves their own request (system design, step 7).
 * Written by hand (security-critical, see CLAUDE.md).
 * The database trigger decisions_no_self_approval is the backstop. * Until then this stub throws for EVERY decision, so every approve and reject
 * returns 403 (and is audited as decision.self_approval_blocked). It must:
 *
 * - throw new SelfApprovalError() when approverId === requesterId;
 * - otherwise return normally.
 *
 * Keep it pure: no database access and no audit write here. Throw only
 * SelfApprovalError (the service audits that class and nothing else).
 *
 * Tests that depend on this: every POST /requests/:id/decision test in
 * test/approvals.e2e-spec.ts that expects 200, 409 or 422.
 */
export function assertNotSelfApproval(
  approverId: string,
  requesterId: string,
): void {
  if (requesterId === approverId) {
    throw new SelfApprovalError();
  }
}
