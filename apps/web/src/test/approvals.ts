import type { ApprovalRequest } from '../types';

/** One item of GET /approvals, with id "r<number>". */
export function approvalRequest(
  number: number,
  overrides: Partial<ApprovalRequest> = {},
): ApprovalRequest {
  return {
    id: `r${number}`,
    number,
    createdAt: '2026-10-31T12:00:00.000Z',
    requester: {
      id: 'priya',
      name: 'Priya Shah',
      jobTitle: 'Backend developer',
      team: 'Payments',
      employmentType: 'employee',
      startedAt: '2024-06-03T00:00:00.000Z',
    },
    system: { id: 's1', name: 'payments-db' },
    level: {
      id: 'l1',
      name: 'Read-only',
      riskLevel: 'medium',
      requiresSecuritySignoff: false,
    },
    durationDays: 7,
    justification: 'Investigating incident INC-2291: refunds failing.',
    reviewStatus: 'queued',
    rowVersion: 1,
    blockers: [],
    ...overrides,
  };
}
