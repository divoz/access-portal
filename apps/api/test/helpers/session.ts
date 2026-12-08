import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { hashSessionToken } from '../../src/auth/session.js';

/**
 * Sessions inserted directly in the database, so tests don't depend on login
 * or SEED_PASSWORD. Each spec file keeps its own list and deletes only those:
 * other files run in parallel with sessions for the same seeded users.
 */
export function testSessions(prisma: PrismaClient) {
  const ids: string[] = [];
  return {
    /** A new session for the user; returns the cookie token. */
    sessionFor: async (userId: string): Promise<string> => {
      const token = `test-${randomUUID()}-${randomUUID()}`;
      const session = await prisma.session.create({
        data: {
          userId,
          tokenHash: hashSessionToken(token),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      ids.push(session.id);
      return token;
    },
    /** Deletes the sessions this helper created. */
    deleteAll: () => prisma.session.deleteMany({ where: { id: { in: ids } } }),
  };
}
