import { Prisma } from '@prisma/client';
import { isPendingDuplicate } from './requests.service.js';

const uniqueViolation = (meta: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: Prisma.prismaVersion.client,
    meta,
  });

describe('isPendingDuplicate', () => {
  it('matches the pending-request partial index', () => {
    expect(
      isPendingDuplicate(
        uniqueViolation({
          modelName: 'AccessRequest',
          target: ['requester_id', 'access_level_id'],
        }),
      ),
    ).toBe(true);
  });

  it.each([
    [
      'another unique index on access_requests',
      { modelName: 'AccessRequest', target: ['number'] },
    ],
    [
      'the same columns on another table',
      { modelName: 'AccessGrant', target: ['requester_id', 'access_level_id'] },
    ],
    ['an unknown target', { modelName: 'AccessRequest' }],
  ])('ignores %s', (_name, meta) => {
    expect(isPendingDuplicate(uniqueViolation(meta))).toBe(false);
  });

  it('ignores other errors', () => {
    expect(isPendingDuplicate(new Error('boom'))).toBe(false);
    expect(
      isPendingDuplicate(
        new Prisma.PrismaClientKnownRequestError('Not found', {
          code: 'P2025',
          clientVersion: Prisma.prismaVersion.client,
        }),
      ),
    ).toBe(false);
  });
});
