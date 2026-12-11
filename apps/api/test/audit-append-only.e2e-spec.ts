// Slice 6: audit_events is append-only. The triggers from
// prisma/migrations/*_slice6_audit_append_only refuse UPDATE, DELETE and
// TRUNCATE. Integration tests against the real Postgres from docker-compose
// (or the CI service).
//
// Every attempt runs in a transaction that is always rolled back, so even if
// the triggers were missing, this file could never change or wipe the log.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
let eventId: string;

class Rollback extends Error {}

/** Runs `attempt` in a transaction that never commits; returns the database's error. */
async function refused(
  attempt: (
    tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0],
  ) => Promise<unknown>,
) {
  try {
    await prisma.$transaction(async (tx) => {
      await attempt(tx);
      throw new Rollback('the change went through');
    });
  } catch (error) {
    return error as Error;
  }
  throw new Error('unreachable');
}

beforeAll(async () => {
  eventId = randomUUID();
  await prisma.auditEvent.create({
    data: {
      id: eventId,
      actorType: 'system',
      action: 'audit_test.append_only_checked',
      metadata: { original: true },
    },
  });
});

afterAll(() => prisma.$disconnect());

describe('audit_events is append-only', () => {
  it('refuses UPDATE', async () => {
    const error = await refused(
      (tx) =>
        tx.$executeRaw`UPDATE audit_events SET action = 'tampered' WHERE id = ${eventId}::uuid`,
    );
    expect(error).not.toBeInstanceOf(Rollback);
    expect(error.message).toMatch(/append-only/);
  });

  it('refuses an UPDATE through Prisma too', async () => {
    const error = await refused((tx) =>
      tx.auditEvent.update({
        where: { id: eventId },
        data: { metadata: { original: false } },
      }),
    );
    expect(error).not.toBeInstanceOf(Rollback);
    expect(error.message).toMatch(/append-only/);
  });

  it('refuses DELETE', async () => {
    const error = await refused(
      (tx) =>
        tx.$executeRaw`DELETE FROM audit_events WHERE id = ${eventId}::uuid`,
    );
    expect(error).not.toBeInstanceOf(Rollback);
    expect(error.message).toMatch(/append-only/);
  });

  it('refuses TRUNCATE', async () => {
    const error = await refused((tx) => tx.$executeRaw`TRUNCATE audit_events`);
    expect(error).not.toBeInstanceOf(Rollback);
    expect(error.message).toMatch(/append-only/);
  });

  it('still allows inserts, and ON CONFLICT DO NOTHING (the seed) is not an update', async () => {
    const { count } = await prisma.auditEvent.createMany({
      data: [{ id: eventId, actorType: 'system', action: 'tampered' }],
      skipDuplicates: true,
    });
    expect(count).toBe(0);
    const event = await prisma.auditEvent.findUniqueOrThrow({
      where: { id: eventId },
    });
    expect(event.action).toBe('audit_test.append_only_checked');
    expect(event.metadata).toEqual({ original: true });
  });
});
