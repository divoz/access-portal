import { RequestStatus } from '@prisma/client';
import { canTransition, statusesThatCanMoveTo } from './request-status.js';

const ALL = Object.values(RequestStatus);
const ALLOWED = new Set([
  'pending>approved',
  'pending>rejected',
  'pending>cancelled',
]);

describe('request status transitions', () => {
  it.each(ALL.flatMap((from) => ALL.map((to) => [from, to] as const)))(
    '%s → %s',
    (from, to) => {
      expect(canTransition(from, to)).toBe(ALLOWED.has(`${from}>${to}`));
    },
  );

  it('derives the WHERE statuses from the same rule', () => {
    expect(statusesThatCanMoveTo('cancelled')).toEqual(['pending']);
    expect(statusesThatCanMoveTo('pending')).toEqual([]);
  });
});
