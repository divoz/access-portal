import { describe, expect, it } from 'vitest';
import { aiLabel, days, durationOptions, formatDay, isExpiringSoon } from './format';

const NOW = new Date('2026-11-01T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

describe('format', () => {
  it('formatDay: "31 Oct", and "Sep" (never "Sept")', () => {
    expect(formatDay('2026-10-31T12:00:00.000Z')).toBe('31 Oct');
    expect(formatDay('2026-09-20T12:00:00.000Z')).toBe('20 Sep');
  });

  it('days: singular and plural', () => {
    expect(days(1)).toBe('1 day');
    expect(days(14)).toBe('14 days');
  });

  it('aiLabel: one label per review status', () => {
    expect(aiLabel('queued')).toBe('AI: queued');
    expect(aiLabel('running')).toBe('AI: running');
    expect(aiLabel('failed')).toBe('AI: failed');
    expect(aiLabel('completed')).toBe('AI: done');
  });

  it('isExpiringSoon: future and at most 7 days away', () => {
    expect(isExpiringSoon(at(2 * DAY), NOW)).toBe(true);
    expect(isExpiringSoon(at(7 * DAY), NOW)).toBe(true);
    expect(isExpiringSoon(at(7 * DAY + 1), NOW)).toBe(false);
    expect(isExpiringSoon(at(0), NOW)).toBe(false);
    expect(isExpiringSoon(at(-DAY), NOW)).toBe(false);
  });

  it.each([
    [1, [1]],
    [7, [1, 3, 7]],
    [10, [1, 3, 7, 10]],
    [14, [1, 3, 7, 14]],
    [30, [1, 3, 7, 14, 30]],
    [90, [1, 3, 7, 14, 30, 90]],
    [180, [1, 3, 7, 14, 30, 90, 180]],
  ])('durationOptions(%i) = %j', (max, expected) => {
    expect(durationOptions(max)).toEqual(expected);
  });
});
