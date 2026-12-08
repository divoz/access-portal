import type { EmploymentType, Prisma, UserStatus } from '@prisma/client';

/**
 * The hard checks (system design, step 8): rules that must never depend on a
 * model. One function, used when a request is submitted, when it is approved,
 * and to show blockers in the approver's queue (later also as facts for the
 * agent). Pure: the caller loads the facts.
 *
 * The rules run in a fixed order, and that order is the order of the result:
 * an API error uses the first blocker's code.
 */

export interface HardCheckFacts {
  level: {
    active: boolean;
    maxDurationDays: number;
    requiresSecuritySignoff: boolean;
    requestableByContractors: boolean;
    system: { active: boolean };
  };
  requester: { status: UserStatus; employmentType: EmploymentType };
  durationDays: number;
  /** The requester holds a grant for this level that isn't revoked or expired. */
  hasActiveGrant: boolean;
}

/** What to select from access_levels and users to fill HardCheckFacts. */
export const HARD_CHECK_LEVEL_SELECT = {
  active: true,
  maxDurationDays: true,
  requiresSecuritySignoff: true,
  requestableByContractors: true,
  system: { select: { active: true } },
} satisfies Prisma.AccessLevelSelect;

export const HARD_CHECK_REQUESTER_SELECT = {
  status: true,
  employmentType: true,
} satisfies Prisma.UserSelect;

/** submit: POST /requests. approve: a decision to approve, and the queue. */
export type HardCheckStage = 'submit' | 'approve';

export type BlockerCode =
  | 'ACCESS_LEVEL_UNAVAILABLE'
  | 'REQUESTER_INACTIVE'
  | 'NOT_REQUESTABLE_BY_CONTRACTORS'
  | 'DURATION_TOO_LONG'
  | 'SECURITY_SIGNOFF_REQUIRED'
  | 'ALREADY_HAS_ACCESS';

export interface Blocker {
  code: BlockerCode;
  message: string;
}

/** Also used on its own when the one-active-grant index catches a race. */
export const ALREADY_HAS_ACCESS: Blocker = {
  code: 'ALREADY_HAS_ACCESS',
  message: 'The requester already has active access at this level.',
};

interface Rule {
  code: BlockerCode;
  stages: readonly HardCheckStage[];
  fails: (f: HardCheckFacts) => boolean;
  message: (f: HardCheckFacts) => string;
}

const BOTH: readonly HardCheckStage[] = ['submit', 'approve'];
const APPROVE: readonly HardCheckStage[] = ['approve'];

const RULES: readonly Rule[] = [
  {
    code: 'ACCESS_LEVEL_UNAVAILABLE',
    stages: BOTH,
    fails: (f) => !f.level.active || !f.level.system.active,
    message: () => 'This access level is not available to request.',
  },
  {
    // A submitter is always active (they have a session); at approval time
    // the account may have been disabled since.
    code: 'REQUESTER_INACTIVE',
    stages: APPROVE,
    fails: (f) => f.requester.status !== 'active',
    message: () => "The requester's account is not active.",
  },
  {
    code: 'NOT_REQUESTABLE_BY_CONTRACTORS',
    stages: BOTH,
    fails: (f) =>
      f.requester.employmentType === 'contractor' &&
      !f.level.requestableByContractors,
    message: () => 'Contractors cannot request this access level.',
  },
  {
    code: 'DURATION_TOO_LONG',
    stages: BOTH,
    fails: (f) => f.durationDays > f.level.maxDurationDays,
    message: (f) =>
      `This access level can be granted for at most ${f.level.maxDurationDays} days.`,
  },
  {
    // Submitting is allowed; approving is not, because v1 has no second
    // (Security) approver. Known gap, step 13.
    code: 'SECURITY_SIGNOFF_REQUIRED',
    stages: APPROVE,
    fails: (f) => f.level.requiresSecuritySignoff,
    message: () =>
      'This access level needs Security sign-off, which this version cannot record.',
  },
  {
    code: 'ALREADY_HAS_ACCESS',
    stages: APPROVE,
    fails: (f) => f.hasActiveGrant,
    message: () => ALREADY_HAS_ACCESS.message,
  },
];

/** Every rule that fails for this stage, in the fixed order. Empty: all pass. */
export function hardChecks(
  facts: HardCheckFacts,
  stage: HardCheckStage,
): Blocker[] {
  return RULES.filter((r) => r.stages.includes(stage) && r.fails(facts)).map(
    (r) => ({ code: r.code, message: r.message(facts) }),
  );
}
