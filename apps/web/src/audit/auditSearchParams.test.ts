import { describe, expect, it } from 'vitest';
import { auditSearchParams } from './auditSearchParams';
import type { AuditQuery } from './filters';

const NOW = new Date('2026-11-01T12:00:00.000Z');
const ACTOR = '11111111-1111-4111-8111-111111111111';
const REQUEST = '3f2a8c1e-0000-4000-8000-000000000000';

/** The result as a plain object; fails if a key was added twice. */
function build(filters: AuditQuery, now = NOW) {
  const entries = [...auditSearchParams(filters, now)];
  const result = Object.fromEntries(entries);
  expect(Object.keys(result)).toHaveLength(entries.length);
  return result;
}

describe('auditSearchParams', () => {
  it('adds nothing when no filter is set and the range is "all"', () => {
    expect(build({ range: 'all' })).toEqual({});
  });

  it('adds actorId only when set', () => {
    expect(build({ range: 'all', actorId: ACTOR })).toEqual({ actorId: ACTOR });
  });

  it.each(['decision.', 'permission.denied'])(
    'adds the action %s as it is',
    (action) => {
      expect(build({ range: 'all', action })).toEqual({ action });
    },
  );

  it('adds targetType and targetId together', () => {
    const target = { targetType: 'access_request', targetId: REQUEST };
    expect(build({ range: 'all', ...target })).toEqual(target);
  });

  it('adds neither when only one of targetType and targetId is set', () => {
    expect(build({ range: 'all', targetType: 'access_request' })).toEqual({});
    expect(build({ range: 'all', targetId: REQUEST })).toEqual({});
  });

  it.each([
    ['24h', '2026-10-31T12:00:00.000Z'],
    ['7d', '2026-10-25T12:00:00.000Z'],
    ['30d', '2026-10-02T12:00:00.000Z'],
  ] as const)('range %s: from is %s', (range, from) => {
    expect(build({ range })).toEqual({ from });
  });

  it('does not change the "now" it was given', () => {
    const now = new Date(NOW);
    build({ range: '30d' }, now);
    expect(now).toEqual(NOW);
  });

  it('never adds actorName or range', () => {
    const result = build({
      range: '7d',
      actorId: ACTOR,
      actorName: 'Tom Reyes',
    });
    expect(Object.keys(result).sort()).toEqual(['actorId', 'from']);
  });

  it('adds the cursor when given', () => {
    expect(build({ range: 'all', cursor: 'abc_-' })).toEqual({
      cursor: 'abc_-',
    });
  });

  it('combines every filter', () => {
    expect(
      build({
        range: '24h',
        actorId: ACTOR,
        actorName: 'Tom Reyes',
        action: 'login.',
        targetType: 'email',
        targetId: 'priya+test@acme.test',
        cursor: 'next',
      }),
    ).toEqual({
      actorId: ACTOR,
      action: 'login.',
      targetType: 'email',
      targetId: 'priya+test@acme.test',
      from: '2026-10-31T12:00:00.000Z',
      cursor: 'next',
    });
  });
});
