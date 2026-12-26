import type { ReviewStatus } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;

// Spelled out, not Intl: en-GB writes September as "Sept" in some ICU versions.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "31 Oct", in the browser's time zone, as in docs/screens. */
export function formatDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "1 day", "7 days". */
export function days(n: number): string {
  return n === 1 ? '1 day' : `${n} days`;
}

/** The AI review column. The agent arrives in milestone 4, so this is grey for now. */
export function aiLabel(status: ReviewStatus): string {
  return status === 'completed' ? 'AI: done' : `AI: ${status}`;
}

/** Still in the future, and at most 7 days away. */
export function isExpiringSoon(expiresAt: string, now: Date): boolean {
  const left = new Date(expiresAt).getTime() - now.getTime();
  return left > 0 && left <= 7 * DAY_MS;
}

const DURATION_CHIPS = [1, 3, 7, 14, 30, 90];

/**
 * The duration chips for a level: the standard ones below its maximum, then the
 * maximum itself (shown as "(maximum)").
 */
export function durationOptions(maxDurationDays: number): number[] {
  return [...DURATION_CHIPS.filter((d) => d < maxDurationDays), maxDurationDays];
}

export const JUSTIFICATION_MIN = 20;
export const JUSTIFICATION_MAX = 1000;
