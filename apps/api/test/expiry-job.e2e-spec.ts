// Slice 6: the expiry and clean-up job (src/expiry/expiry.job.ts).
// Integration tests against the real Postgres from docker-compose (or the CI
// service). The schedule is off in tests (EXPIRY_JOB_ENABLED=false in
// createTestApp); each test calls runOnce itself.
//
// Grant closing is scoped to this run's user (grantWhere), because other spec
// files keep deliberately expired, still-open grants of their own. Clean-up
// runs over the whole database, which is safe: other files only create recent
// login attempts and live sessions.
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createTestApp } from './helpers/app.js';
import { ExpiryJob } from '../src/expiry/expiry.job.js';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);
const fromNow = (ms: number) => new Date(Date.now() + ms);

let app: INestApplication;
let job: ExpiryJob;
let teamId: string;
let systemId: string;
let userId: string;
const email = `expiry-${run}@test.invalid`;
let levelCount = 0;

/** A grant on a new level of this run's system (one active grant per level). */
async function grant(expiresAt: Date, revoked?: string) {
  levelCount += 1;
  const level = await prisma.accessLevel.create({
    data: {
      systemId,
      key: `level-${levelCount}`,
      name: `Level ${levelCount}`,
      description: 'Test level',
      riskLevel: 'low',
      maxDurationDays: 30,
    },
  });
  const r = await prisma.accessRequest.create({
    data: {
      requesterId: userId,
      accessLevelId: level.id,
      justification: 'Integration test: an approved request.',
      durationDays: 30,
      status: 'approved',
    },
  });
  return prisma.accessGrant.create({
    data: {
      requestId: r.id,
      userId,
      accessLevelId: level.id,
      grantedAt: ago(30 * DAY),
      expiresAt,
      ...(revoked && { revokedAt: ago(HOUR), revokeReason: revoked }),
    },
  });
}

const runJob = () => job.runOnce({ grantWhere: { userId } });
const expiredEvents = (grantId: string) =>
  prisma.auditEvent.findMany({
    where: { action: 'grant.expired', targetId: grantId },
  });

beforeAll(async () => {
  teamId = (await prisma.team.create({ data: { name: `test-expiry-${run}` } }))
    .id;
  userId = (
    await prisma.user.create({
      data: {
        email,
        name: `Expiry holder ${run}`,
        jobTitle: 'Tester',
        teamId,
        employmentType: 'employee',
        startedAt: new Date('2024-01-01'),
      },
    })
  ).id;
  systemId = (
    await prisma.system.create({
      data: {
        key: `test-expiry-${run}`,
        name: `Test expiry ${run}`,
        description: 'Test system',
        ownerTeamId: teamId,
      },
    })
  ).id;
  app = await createTestApp();
  job = app.get(ExpiryJob);
});

afterAll(async () => {
  await app?.close();
  const onThisSystem = { accessLevel: { systemId } };
  await prisma.accessGrant.deleteMany({ where: onThisSystem });
  await prisma.accessRequest.deleteMany({ where: onThisSystem });
  await prisma.accessLevel.deleteMany({ where: { systemId } });
  await prisma.system.deleteMany({ where: { id: systemId } });
  await prisma.user.deleteMany({ where: { teamId } }); // sessions cascade
  await prisma.team.deleteMany({ where: { id: teamId } });
  await prisma.loginAttempt.deleteMany({ where: { email } });
  await prisma.$disconnect();
});

describe('closing expired grants', () => {
  it('closes an expired grant with one grant.expired event, and leaves the rest alone', async () => {
    const expired = await grant(ago(HOUR));
    const active = await grant(fromNow(DAY));
    const revokedByHand = await grant(ago(HOUR), 'Left the project.');

    const result = await runJob();
    expect(result.expiredGrants).toBe(1);

    const closed = await prisma.accessGrant.findUniqueOrThrow({
      where: { id: expired.id },
    });
    expect(closed.revokedAt).not.toBeNull();
    expect(closed.revokeReason).toBe('expired');

    const events = await expiredEvents(expired.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actorType: 'system',
      actorId: null,
      targetType: 'access_grant',
      metadata: expect.objectContaining({
        grant: `GRANT-${expired.number}`,
        reason: 'expired',
      }) as unknown,
    });

    const untouchedActive = await prisma.accessGrant.findUniqueOrThrow({
      where: { id: active.id },
    });
    expect(untouchedActive.revokedAt).toBeNull();
    const untouchedRevoked = await prisma.accessGrant.findUniqueOrThrow({
      where: { id: revokedByHand.id },
    });
    expect(untouchedRevoked.revokeReason).toBe('Left the project.');
    expect(await expiredEvents(revokedByHand.id)).toHaveLength(0);

    // A second run finds nothing left to do.
    expect((await runJob()).expiredGrants).toBe(0);
    expect(await expiredEvents(expired.id)).toHaveLength(1);
    const again = await prisma.accessGrant.findUniqueOrThrow({
      where: { id: expired.id },
    });
    expect(again.revokedAt).toEqual(closed.revokedAt);
  });

  it('two runs at once close each grant once and write one event each', async () => {
    const grants = await Promise.all(
      [1, 2, 3, 4, 5].map((h) => grant(ago(h * HOUR))),
    );

    const [a, b] = await Promise.all([runJob(), runJob()]);
    expect(a.expiredGrants + b.expiredGrants).toBe(grants.length);

    for (const g of grants) {
      expect(await expiredEvents(g.id)).toHaveLength(1);
      const row = await prisma.accessGrant.findUniqueOrThrow({
        where: { id: g.id },
      });
      expect(row.revokeReason).toBe('expired');
    }
  });
});

describe('clean-up', () => {
  it('deletes login attempts older than 7 days and keeps recent ones', async () => {
    const [old, recent] = await Promise.all(
      [8 * DAY, 6 * DAY].map((age) =>
        prisma.loginAttempt.create({
          data: {
            email,
            ip: '203.0.113.9',
            succeeded: false,
            attemptedAt: ago(age),
          },
        }),
      ),
    );

    const result = await runJob();
    expect(result.deletedLoginAttempts).toBeGreaterThanOrEqual(1);

    const left = await prisma.loginAttempt.findMany({
      where: { id: { in: [old.id, recent.id] } },
      select: { id: true },
    });
    expect(left.map((r) => r.id)).toEqual([recent.id]);
  });

  it('deletes sessions that expired or were revoked over 30 days ago and keeps the rest', async () => {
    const session = (expiresAt: Date, revokedAt: Date | null = null) =>
      prisma.session.create({
        data: {
          userId,
          tokenHash: `test-expiry-${randomUUID()}`,
          createdAt: ago(40 * DAY),
          expiresAt,
          revokedAt,
        },
      });
    const gone = await Promise.all([
      session(ago(31 * DAY)), // expired 31 days ago
      session(fromNow(HOUR), ago(31 * DAY)), // revoked 31 days ago
    ]);
    const kept = await Promise.all([
      session(ago(29 * DAY)), // expired 29 days ago
      session(fromNow(HOUR), ago(29 * DAY)), // revoked 29 days ago
      session(fromNow(HOUR)), // live
    ]);

    const result = await runJob();
    expect(result.deletedSessions).toBeGreaterThanOrEqual(2);

    const left = await prisma.session.findMany({
      where: { id: { in: [...gone, ...kept].map((s) => s.id) } },
      select: { id: true },
    });
    expect(left.map((s) => s.id).sort()).toEqual(kept.map((s) => s.id).sort());
  });
});
