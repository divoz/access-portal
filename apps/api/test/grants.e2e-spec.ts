// Slice 5: GET /grants/mine and POST /grants/:id/revoke. Integration tests
// against the real Postgres from docker-compose (or the CI service).
//
// Uses this run's own user and catalog: the seeded grants' dates are relative
// to when the seed ran, so they drift from "active" to "expired" over time.
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from './helpers/app.js';
import { testSessions } from './helpers/session.js';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const DAY = 24 * 60 * 60 * 1000;
const sessions = testSessions(prisma);

let app: INestApplication;
let teamId: string;
let holderId: string;
const seeded = { sam: '', priya: '' };
const tokens: Record<string, string> = {};
// Grants of the run's user, one per level.
const g = { later: '', sooner: '', expired: '', revoked: '' };
const numbers = { later: 0, sooner: 0 };

const withSession = (req: request.Test, who?: string) =>
  who ? req.set('Cookie', `sid=${tokens[who]}`) : req;
const get = (path: string, who?: string) =>
  withSession(request(app.getHttpServer()).get(path), who);
const revoke = (
  id: string,
  who?: string,
  body: object = { reason: 'Left the project.' },
) =>
  withSession(
    request(app.getHttpServer()).post(`/api/v1/grants/${id}/revoke`),
    who,
  ).send(body);

const error = (code: string) => ({
  error: expect.objectContaining({ code }) as unknown,
});

beforeAll(async () => {
  for (const key of ['sam', 'priya'] as const) {
    seeded[key] = (
      await prisma.user.findUniqueOrThrow({
        where: { email: `${key}@acme.test` },
      })
    ).id;
    tokens[key] = await sessions.sessionFor(seeded[key]);
  }
  teamId = (await prisma.team.create({ data: { name: `test-grants-${run}` } }))
    .id;
  const requesterRoleId = (
    await prisma.role.findUniqueOrThrow({ where: { key: 'requester' } })
  ).id;
  holderId = (
    await prisma.user.create({
      data: {
        email: `holder-${run}@test.invalid`,
        name: 'Grants holder',
        jobTitle: 'Tester',
        teamId,
        employmentType: 'employee',
        startedAt: new Date('2024-01-01'),
        roles: { create: { roleId: requesterRoleId } },
      },
    })
  ).id;
  tokens.holder = await sessions.sessionFor(holderId);

  const system = await prisma.system.create({
    data: {
      key: `test-grants-${run}`,
      name: `Test grants ${run}`,
      description: 'Test system',
      ownerTeamId: teamId,
    },
  });
  const grant = async (
    key: keyof typeof g,
    expiresInDays: number,
    revoked = false,
  ) => {
    const level = await prisma.accessLevel.create({
      data: {
        systemId: system.id,
        key,
        name: `Level ${key}`,
        description: `Test level ${key}`,
        riskLevel: 'low',
        maxDurationDays: 30,
      },
    });
    const r = await prisma.accessRequest.create({
      data: {
        requesterId: holderId,
        accessLevelId: level.id,
        justification: 'Integration test: an approved request.',
        durationDays: 30,
        status: 'approved',
      },
    });
    const created = await prisma.accessGrant.create({
      data: {
        requestId: r.id,
        userId: holderId,
        accessLevelId: level.id,
        grantedAt: new Date(Date.now() - 10 * DAY),
        expiresAt: new Date(Date.now() + expiresInDays * DAY),
        ...(revoked && { revokedAt: new Date(), revokeReason: 'test' }),
      },
    });
    g[key] = created.id;
    return created.number;
  };
  numbers.later = await grant('later', 20);
  numbers.sooner = await grant('sooner', 2);
  await grant('expired', -1);
  await grant('revoked', 10, true);

  app = await createTestApp();
});

afterAll(async () => {
  await app?.close();
  // Audit events are append-only and stay.
  const onThisCatalog = { accessLevel: { system: { ownerTeamId: teamId } } };
  await prisma.accessGrant.deleteMany({ where: onThisCatalog });
  await prisma.accessRequest.deleteMany({ where: onThisCatalog });
  await sessions.deleteAll();
  await prisma.accessLevel.deleteMany({
    where: { system: { ownerTeamId: teamId } },
  });
  await prisma.system.deleteMany({ where: { ownerTeamId: teamId } });
  await prisma.user.deleteMany({ where: { teamId } });
  await prisma.team.delete({ where: { id: teamId } });
  await prisma.$disconnect();
});

describe('GET /api/v1/grants/mine (grant:read_own)', () => {
  it('returns only active grants, soonest expiry first', async () => {
    const res = await get('/api/v1/grants/mine', 'holder').expect(200);
    expect(res.body.grants).toEqual([
      {
        id: g.sooner,
        number: numbers.sooner,
        system: {
          id: expect.any(String) as unknown,
          name: `Test grants ${run}`,
        },
        level: {
          id: expect.any(String) as unknown,
          name: 'Level sooner',
          riskLevel: 'low',
        },
        grantedAt: expect.any(String) as unknown,
        expiresAt: expect.any(String) as unknown,
      },
      expect.objectContaining({ id: g.later, number: numbers.later }),
    ]);
  });

  it('returns 401 without a session', async () => {
    await get('/api/v1/grants/mine').expect(401);
  });
});

describe('POST /api/v1/grants/:id/revoke (grant:revoke)', () => {
  it.each([
    ['a missing reason', {}],
    ['a blank reason', { reason: '   ' }],
    ['the reserved reason "expired"', { reason: ' Expired ' }],
    ['an unknown field', { reason: 'Left.', userId: randomUUID() }],
  ])('rejects %s (400)', async (_name, body) => {
    const res = await revoke(g.later, 'sam', body).expect(400);
    expect(res.body).toEqual(error('VALIDATION_FAILED'));
  });

  it('returns 403 for Priya, who lacks grant:revoke', async () => {
    const res = await revoke(g.later, 'priya').expect(403);
    expect(res.body).toEqual(error('FORBIDDEN'));
    const grant = await prisma.accessGrant.findUniqueOrThrow({
      where: { id: g.later },
    });
    expect(grant.revokedAt).toBeNull();
  });

  it('lets Sam revoke a grant, and audits it (200)', async () => {
    const res = await revoke(g.later, 'sam', {
      reason: '  Left the project.  ',
    }).expect(200);
    expect(res.body.grant).toMatchObject({
      id: g.later,
      revokeReason: 'Left the project.',
      revokedAt: expect.any(String) as unknown,
    });
    const events = await prisma.auditEvent.findMany({
      where: { action: 'grant.revoked', targetId: g.later },
    });
    expect(events).toEqual([
      expect.objectContaining({
        actorType: 'user',
        actorId: seeded.sam,
        targetType: 'access_grant',
        metadata: expect.objectContaining({
          grant: `GRANT-${numbers.later}`,
          reason: 'Left the project.',
        }) as unknown,
      }),
    ]);
    const mine = await get('/api/v1/grants/mine', 'holder').expect(200);
    expect((mine.body.grants as { id: string }[]).map((x) => x.id)).toEqual([
      g.sooner,
    ]);
  });

  it('returns 409 for a grant already revoked', async () => {
    const res = await revoke(g.later, 'sam').expect(409);
    expect(res.body).toEqual(error('GRANT_ALREADY_REVOKED'));
    await revoke(g.revoked, 'sam').expect(409);
  });

  it('returns 404 for a missing id or one that is not a UUID', async () => {
    await revoke(randomUUID(), 'sam').expect(404);
    await revoke('not-a-uuid', 'sam').expect(404);
  });

  it('returns 401 without a session', async () => {
    await revoke(g.sooner).expect(401);
  });
});
