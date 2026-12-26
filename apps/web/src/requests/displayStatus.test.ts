// Written before displayStatus (slice 8, decision 4): these fail until the
// maintainer replaces the stub in displayStatus.ts.
import { describe, expect, it } from 'vitest';
import type { MyRequest, RequestGrant } from '../types';
import { displayStatus } from './displayStatus';

const NOW = new Date('2026-11-01T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs).toISOString();

const grant = (overrides: Partial<RequestGrant> = {}): RequestGrant => ({
  id: 'g1',
  number: 212,
  grantedAt: at(-23 * DAY),
  expiresAt: at(7 * DAY),
  revokedAt: null,
  revokeReason: null,
  ...overrides,
});

const req = (
  status: MyRequest['status'],
  g: RequestGrant | null = null,
): Pick<MyRequest, 'status' | 'grant'> => ({ status, grant: g });

describe('displayStatus', () => {
  it.each(['pending', 'rejected', 'cancelled'] as const)(
    'a %s request shows as that same status',
    (status) => {
      expect(displayStatus(req(status), NOW)).toBe(status);
    },
  );

  it('approved with a grant in force: active', () => {
    expect(displayStatus(req('approved', grant()), NOW)).toBe('active');
  });

  it('active until the very last moment before expiresAt', () => {
    expect(displayStatus(req('approved', grant({ expiresAt: at(1) })), NOW)).toBe('active');
  });

  it('expired exactly at expiresAt', () => {
    expect(displayStatus(req('approved', grant({ expiresAt: at(0) })), NOW)).toBe('expired');
  });

  it("past expiresAt but the job hasn't closed it yet (revokedAt null): expired", () => {
    const open = grant({ expiresAt: at(-HOUR), revokedAt: null, revokeReason: null });
    expect(displayStatus(req('approved', open), NOW)).toBe('expired');
  });

  it("closed by the expiry job (revokeReason 'expired'): expired", () => {
    const closed = grant({
      expiresAt: at(-DAY),
      revokedAt: at(-DAY + 5 * 60 * 1000),
      revokeReason: 'expired',
    });
    expect(displayStatus(req('approved', closed), NOW)).toBe('expired');
  });

  it('revoked by an admin before it expired: revoked', () => {
    const revoked = grant({
      expiresAt: at(10 * DAY),
      revokedAt: at(-DAY),
      revokeReason: 'Contractor engagement ended.',
    });
    expect(displayStatus(req('approved', revoked), NOW)).toBe('revoked');
  });

  it('revoked by an admin, and now also past expiresAt: still revoked', () => {
    const revoked = grant({
      expiresAt: at(-HOUR),
      revokedAt: at(-DAY),
      revokeReason: 'Left the project.',
    });
    expect(displayStatus(req('approved', revoked), NOW)).toBe('revoked');
  });

  it('approved without a grant: approved', () => {
    expect(displayStatus(req('approved', null), NOW)).toBe('approved');
  });
});
