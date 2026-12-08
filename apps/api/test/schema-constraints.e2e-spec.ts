// Integration tests for database constraints, against the real Postgres from
// docker-compose (or the CI service). Each run creates its own team, user and
// access level, so it doesn't depend on (or disturb) the seed data.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);

let teamId: string;
let requesterId: string;
let approverId: string;
let systemId: string;
let levelId: string;

function expectUniqueViolation(promise: Promise<unknown>) {
  return expect(promise).rejects.toSatisfy(
    (e) =>
      e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002',
  );
}

function newRequest(status: 'pending' | 'approved' | 'cancelled' = 'pending') {
  return prisma.accessRequest.create({
    data: {
      requesterId,
      accessLevelId: levelId,
      justification: 'Integration test: constraint check request.',
      durationDays: 7,
      status,
    },
  });
}

beforeAll(async () => {
  teamId = (await prisma.team.create({ data: { name: `test-team-${run}` } }))
    .id;
  const user = (key: string) =>
    prisma.user.create({
      data: {
        email: `${key}-${run}@test.invalid`,
        name: key,
        jobTitle: 'Tester',
        teamId,
        employmentType: 'employee',
        startedAt: new Date('2024-01-01'),
      },
    });
  approverId = (await user('approver')).id;
  requesterId = (await user('requester')).id;
  systemId = (
    await prisma.system.create({
      data: {
        key: `test-system-${run}`,
        name: 'Test system',
        description: 'Test',
        ownerTeamId: teamId,
      },
    })
  ).id;
  levelId = (
    await prisma.accessLevel.create({
      data: {
        systemId,
        key: 'read',
        name: 'Read-only',
        description: 'Test',
        riskLevel: 'low',
        maxDurationDays: 14,
      },
    })
  ).id;
});

afterAll(async () => {
  const requests = { requesterId };
  await prisma.accessGrant.deleteMany({ where: { userId: requesterId } });
  await prisma.decision.deleteMany({ where: { request: requests } });
  await prisma.accessRequest.deleteMany({ where: requests });
  await prisma.accessLevel.deleteMany({ where: { systemId } });
  await prisma.system.deleteMany({ where: { id: systemId } });
  await prisma.user.deleteMany({ where: { teamId } });
  await prisma.team.deleteMany({ where: { id: teamId } });
  await prisma.$disconnect();
});

afterEach(async () => {
  await prisma.accessGrant.deleteMany({ where: { userId: requesterId } });
  await prisma.decision.deleteMany({ where: { request: { requesterId } } });
  await prisma.accessRequest.deleteMany({ where: { requesterId } });
});

describe('access_requests: one pending request per user + level', () => {
  it('rejects a second pending request for the same user and level', async () => {
    await newRequest();
    await expectUniqueViolation(newRequest());
  });

  it('allows a new pending request once the earlier one is no longer pending', async () => {
    const first = await newRequest();
    await prisma.accessRequest.update({
      where: { id: first.id },
      data: { status: 'cancelled' },
    });
    await expect(newRequest()).resolves.toMatchObject({ status: 'pending' });
  });
});

describe('decisions: one decision per request', () => {
  it('rejects a second decision for the same request', async () => {
    const request = await newRequest();
    const decide = (outcome: 'approved' | 'rejected') =>
      prisma.decision.create({
        data: { requestId: request.id, approverId, outcome },
      });

    await decide('approved');
    await expectUniqueViolation(decide('rejected'));
  });
});

describe('decisions: no self-approval (trigger decisions_no_self_approval)', () => {
  it('rejects a decision whose approver is the requester', async () => {
    const request = await newRequest();
    await expect(
      prisma.decision.create({
        data: {
          requestId: request.id,
          approverId: requesterId,
          outcome: 'approved',
        },
      }),
    ).rejects.toThrow(/self-approval blocked/);
    expect(
      await prisma.decision.count({ where: { requestId: request.id } }),
    ).toBe(0);
  });

  it('rejects moving an existing decision onto the requester', async () => {
    const request = await newRequest();
    const decision = await prisma.decision.create({
      data: { requestId: request.id, approverId, outcome: 'approved' },
    });
    await expect(
      prisma.decision.update({
        where: { id: decision.id },
        data: { approverId: requesterId },
      }),
    ).rejects.toThrow(/self-approval blocked/);
  });
});

describe('access_grants: one active grant per user + level', () => {
  it('rejects a second active grant but allows one after the first is revoked', async () => {
    const grant = async () => {
      const request = await newRequest('approved');
      return prisma.accessGrant.create({
        data: {
          requestId: request.id,
          userId: requesterId,
          accessLevelId: levelId,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });
    };

    const first = await grant();
    await expectUniqueViolation(grant());

    await prisma.accessGrant.update({
      where: { id: first.id },
      data: { revokedAt: new Date(), revokeReason: 'test' },
    });
    await expect(grant()).resolves.toMatchObject({ revokedAt: null });
  });
});
