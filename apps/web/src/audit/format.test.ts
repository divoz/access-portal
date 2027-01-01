import { describe, expect, it } from 'vitest';
import { actorLabel, detailsText, formatTime, targetLabel } from './format';

const ID = '3f2a8c1e-0000-4000-8000-000000000000';

describe('audit format', () => {
  it('formatTime: local time, two digits', () => {
    // Built from local parts, so the test passes in any time zone.
    const at = (h: number, m: number) =>
      new Date(2026, 9, 31, h, m).toISOString();
    expect(formatTime(at(18, 20))).toBe('31 Oct, 18:20');
    expect(formatTime(at(0, 5))).toBe('31 Oct, 00:05');
  });

  it('actorLabel: a name, or a word for the actor type', () => {
    const actor = { id: 'u1', name: 'Tom Reyes' };
    expect(actorLabel({ actorType: 'user', actor })).toBe('Tom Reyes');
    expect(actorLabel({ actorType: 'system', actor: null })).toBe('System');
    expect(actorLabel({ actorType: 'agent', actor: null })).toBe('AI agent');
    expect(actorLabel({ actorType: 'anonymous', actor: null })).toBe('Unknown');
    // The user's row is gone.
    const gone = { id: 'u1', name: null };
    expect(actorLabel({ actorType: 'user', actor: gone })).toBe('Unknown');
  });

  it('targetLabel: a short UUID, anything else in full', () => {
    expect(targetLabel('access_request', ID)).toBe('request 3f2a8c1e…');
    expect(targetLabel('access_grant', ID)).toBe('grant 3f2a8c1e…');
    expect(targetLabel('email', 'priya@acme.test')).toBe(
      'email priya@acme.test',
    );
    expect(targetLabel('session', null)).toBe('session');
  });

  it('detailsText: key: value pairs, nested values as JSON', () => {
    expect(
      detailsText({
        level: 'Read-only',
        durationDays: 7,
        aiAgreed: true,
        comment: null,
        required: ['audit:read'],
        nested: { a: 1 },
      }),
    ).toBe(
      'level: Read-only, durationDays: 7, aiAgreed: true, comment: null, required: ["audit:read"], nested: {"a":1}',
    );
    expect(detailsText({})).toBe('');
    expect(detailsText(null)).toBe('');
  });
});
