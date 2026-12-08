import { hardChecks, type HardCheckFacts } from './hard-checks.js';

const ok: HardCheckFacts = {
  level: {
    active: true,
    maxDurationDays: 14,
    requiresSecuritySignoff: false,
    requestableByContractors: true,
    system: { active: true },
  },
  requester: { status: 'active', employmentType: 'employee' },
  durationDays: 7,
  hasActiveGrant: false,
};

const codes = (facts: HardCheckFacts, stage: 'submit' | 'approve') =>
  hardChecks(facts, stage).map((b) => b.code);

describe('hard checks', () => {
  it('passes a request that breaks no rule, at both stages', () => {
    expect(hardChecks(ok, 'submit')).toEqual([]);
    expect(hardChecks(ok, 'approve')).toEqual([]);
  });

  it.each([
    [
      'inactive level',
      { level: { ...ok.level, active: false } },
      'ACCESS_LEVEL_UNAVAILABLE',
    ],
    [
      'inactive system',
      { level: { ...ok.level, system: { active: false } } },
      'ACCESS_LEVEL_UNAVAILABLE',
    ],
    [
      'contractor on a restricted level',
      {
        level: { ...ok.level, requestableByContractors: false },
        requester: { ...ok.requester, employmentType: 'contractor' as const },
      },
      'NOT_REQUESTABLE_BY_CONTRACTORS',
    ],
    ['duration over the maximum', { durationDays: 15 }, 'DURATION_TOO_LONG'],
  ])('blocks %s at submit and at approval', (_name, change, code) => {
    const facts = { ...ok, ...change };
    expect(codes(facts, 'submit')).toEqual([code]);
    expect(codes(facts, 'approve')).toEqual([code]);
  });

  it.each([
    [
      'an inactive requester',
      { requester: { ...ok.requester, status: 'disabled' as const } },
      'REQUESTER_INACTIVE',
    ],
    [
      'a level needing security sign-off',
      { level: { ...ok.level, requiresSecuritySignoff: true } },
      'SECURITY_SIGNOFF_REQUIRED',
    ],
    [
      'an active grant for the level',
      { hasActiveGrant: true },
      'ALREADY_HAS_ACCESS',
    ],
  ])('blocks %s at approval only', (_name, change, code) => {
    const facts = { ...ok, ...change };
    expect(codes(facts, 'submit')).toEqual([]);
    expect(codes(facts, 'approve')).toEqual([code]);
  });

  it('allows a contractor on a level that permits contractors', () => {
    const facts = {
      ...ok,
      requester: { ...ok.requester, employmentType: 'contractor' as const },
    };
    expect(codes(facts, 'approve')).toEqual([]);
  });

  it('allows a duration equal to the maximum', () => {
    expect(codes({ ...ok, durationDays: 14 }, 'approve')).toEqual([]);
  });

  it('lists every failing rule, in the fixed order', () => {
    const facts: HardCheckFacts = {
      level: {
        active: false,
        maxDurationDays: 7,
        requiresSecuritySignoff: true,
        requestableByContractors: false,
        system: { active: true },
      },
      requester: { status: 'disabled', employmentType: 'contractor' },
      durationDays: 30,
      hasActiveGrant: true,
    };
    expect(codes(facts, 'approve')).toEqual([
      'ACCESS_LEVEL_UNAVAILABLE',
      'REQUESTER_INACTIVE',
      'NOT_REQUESTABLE_BY_CONTRACTORS',
      'DURATION_TOO_LONG',
      'SECURITY_SIGNOFF_REQUIRED',
      'ALREADY_HAS_ACCESS',
    ]);
    expect(hardChecks({ ...ok, durationDays: 30 }, 'approve')[0]?.message).toBe(
      'This access level can be granted for at most 14 days.',
    );
  });
});
