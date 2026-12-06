// Slice 3: deny-by-default access control. Integration tests against the real
// Postgres from docker-compose (or the CI service).
//
// Sessions are created directly in the database for the seeded Priya
// (requester), Tom (approver) and Sam (admin), so these tests don't depend on
// login or SEED_PASSWORD. Each run also creates its own team, user and catalog
// rows, and removes them afterwards.
//
// Many of these need the maintainer's PermissionGuard (and SessionGuard's
// @Public() skip) and fail until those are written.
import { randomUUID } from 'node:crypto';
import { Logger, type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AuditService } from '../src/audit/audit.service.js';
import { hashPassword } from '../src/auth/argon2.js';
import { hashSessionToken } from '../src/auth/session.js';
import { createTestApp } from './helpers/app.js';
import { TestRoutesController } from './helpers/test-routes.controller.js';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const PASSWORD = `access test ${run}`;

const FORBIDDEN = {
  error: {
    code: 'FORBIDDEN',
    message: 'You do not have permission to do this.',
  },
};
const UNAUTHENTICATED = {
  error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
};

let app: INestApplication;
let teamId: string;
const ids = { priya: '', tom: '', sam: '', tester: '' };
const tokens = { priya: '', tom: '', sam: '' };
let testerEmail: string;
let requesterRoleId: string;
// Only the sessions this file created: other test files run in parallel and
// hold their own sessions for the same seeded users.
const sessionIds: string[] = [];

async function sessionFor(userId: string): Promise<string> {
  const token = `test-${randomUUID()}-${randomUUID()}`;
  const session = await prisma.session.create({
    data: {
      userId,
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });
  sessionIds.push(session.id);
  return token;
}

function get(path: string, token?: string, target = app) {
  const req = request(target.getHttpServer()).get(path);
  return token ? req.set('Cookie', `sid=${token}`) : req;
}

beforeAll(async () => {
  for (const key of ['priya', 'tom', 'sam'] as const) {
    ids[key] = (
      await prisma.user.findUniqueOrThrow({
        where: { email: `${key}@acme.test` },
      })
    ).id;
    tokens[key] = await sessionFor(ids[key]);
  }

  teamId = (await prisma.team.create({ data: { name: `test-access-${run}` } }))
    .id;
  requesterRoleId = (
    await prisma.role.findUniqueOrThrow({ where: { key: 'requester' } })
  ).id;
  const tester = await prisma.user.create({
    data: {
      email: `tester-${run}@test.invalid`,
      name: 'Access tester',
      jobTitle: 'Tester',
      teamId,
      employmentType: 'employee',
      startedAt: new Date('2024-01-01'),
      passwordHash: await hashPassword(PASSWORD),
      roles: { create: { roleId: requesterRoleId } },
    },
  });
  ids.tester = tester.id;
  testerEmail = tester.email;

  // Catalog rows: one active system with two active levels and one inactive
  // level, one inactive system, and one active system whose only level is inactive.
  const system = (suffix: string, active: boolean) =>
    prisma.system.create({
      data: {
        key: `test-${suffix}-${run}`,
        name: `Test ${suffix} ${run}`,
        description: `Test system (${suffix})`,
        ownerTeamId: teamId,
        active,
      },
    });
  const level = (
    systemId: string,
    key: string,
    riskLevel: 'low' | 'medium' | 'high',
    active: boolean,
  ) =>
    prisma.accessLevel.create({
      data: {
        systemId,
        key,
        name: `Level ${key}`,
        description: `Test level ${key}`,
        riskLevel,
        maxDurationDays: 14,
        requiresSecuritySignoff: riskLevel === 'high',
        requestableByContractors: riskLevel !== 'high',
        active,
      },
    });
  const live = await system('live', true);
  await level(live.id, 'write', 'medium', true);
  await level(live.id, 'read', 'low', true);
  await level(live.id, 'admin', 'high', false);
  const retired = await system('retired', false);
  await level(retired.id, 'read', 'low', true);
  const empty = await system('empty', true);
  await level(empty.id, 'read', 'low', false);

  app = await createTestApp({}, { extraControllers: [TestRoutesController] });
});

afterAll(async () => {
  await app.close();
  // Audit events are append-only and stay.
  await prisma.session.deleteMany({
    where: { id: { in: sessionIds } },
  });
  await prisma.accessLevel.deleteMany({
    where: { system: { ownerTeamId: teamId } },
  });
  await prisma.system.deleteMany({ where: { ownerTeamId: teamId } });
  await prisma.user.deleteMany({ where: { teamId } });
  await prisma.team.delete({ where: { id: teamId } });
  await prisma.loginAttempt.deleteMany({ where: { email: testerEmail } });
  await prisma.$disconnect();
});

describe('GET /api/v1/catalog/systems (catalog:read)', () => {
  it('returns 401 without a session, and audits nothing', async () => {
    const anonymousDenials = () =>
      prisma.auditEvent.count({
        where: { action: 'permission.denied', actorId: null },
      });
    const before = await anonymousDenials();
    const res = await get('/api/v1/catalog/systems').expect(401);
    expect(res.body).toEqual(UNAUTHENTICATED);
    expect(await anonymousDenials()).toBe(before);
  });

  it('lets Priya (requester) see active systems with their active levels', async () => {
    const res = await get('/api/v1/catalog/systems', tokens.priya).expect(200);
    const systems = res.body.systems as {
      key: string;
      levels: Record<string, unknown>[];
    }[];

    const live = systems.find((s) => s.key === `test-live-${run}`);
    expect(live).toEqual({
      id: expect.any(String),
      key: `test-live-${run}`,
      name: `Test live ${run}`,
      description: 'Test system (live)',
      levels: [
        {
          id: expect.any(String),
          key: 'read',
          name: 'Level read',
          description: 'Test level read',
          riskLevel: 'low',
          maxDurationDays: 14,
          requiresSecuritySignoff: false,
          requestableByContractors: true,
        },
        {
          id: expect.any(String),
          key: 'write',
          name: 'Level write',
          description: 'Test level write',
          riskLevel: 'medium',
          maxDurationDays: 14,
          requiresSecuritySignoff: false,
          requestableByContractors: true,
        },
      ],
    });
    const keys = systems.map((s) => s.key);
    expect(keys).not.toContain(`test-retired-${run}`);
    expect(keys).not.toContain(`test-empty-${run}`);
    expect(systems.every((s) => s.levels.length > 0)).toBe(true);
    expect(keys).toContain('payments-db'); // seeded
  });
});

describe('@RequirePermission', () => {
  it('denies Priya on an audit:read route with 403, and allows Sam (admin)', async () => {
    const res = await get(
      '/api/v1/test-access/admin-only',
      tokens.priya,
    ).expect(403);
    expect(res.body).toEqual(FORBIDDEN);
    await get('/api/v1/test-access/admin-only', tokens.sam).expect(200);
  });

  it('means "any of": Tom (request:decide) and Sam (audit:read) pass, Priya does not', async () => {
    await get('/api/v1/test-access/any-of', tokens.tom).expect(200);
    await get('/api/v1/test-access/any-of', tokens.sam).expect(200);
    const res = await get('/api/v1/test-access/any-of', tokens.priya).expect(
      403,
    );
    expect(res.body).toEqual(FORBIDDEN);
  });

  it('returns 401, not 403, without a session (SessionGuard runs first)', async () => {
    const res = await get('/api/v1/test-access/admin-only').expect(401);
    expect(res.body).toEqual(UNAUTHENTICATED);
  });

  it('writes a permission.denied audit event for a 403, without the token', async () => {
    const since = new Date();
    await get('/api/v1/test-access/admin-only', tokens.priya).expect(403);
    const event = await prisma.auditEvent.findFirstOrThrow({
      where: {
        action: 'permission.denied',
        actorId: ids.priya,
        occurredAt: { gte: since },
      },
      orderBy: { occurredAt: 'desc' },
    });
    expect(event).toMatchObject({
      actorType: 'user',
      targetType: 'route',
      targetId: 'GET /api/v1/test-access/admin-only',
      metadata: {
        method: 'GET',
        path: '/api/v1/test-access/admin-only',
        required: ['audit:read'],
      },
    });
    const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_events a
      WHERE a.id = ${event.id}::uuid AND strpos(a::text, ${tokens.priya}) > 0`;
    expect(n).toBe(0);
  });

  it('applies a role change on the next request (no cache)', async () => {
    const token = await sessionFor(ids.tester);
    await get('/api/v1/catalog/systems', token).expect(200);

    await prisma.userRole.delete({
      where: { userId_roleId: { userId: ids.tester, roleId: requesterRoleId } },
    });
    try {
      await get('/api/v1/catalog/systems', token).expect(403);
      const me = await get('/api/v1/auth/me', token).expect(200);
      expect(me.body).toMatchObject({ roles: [], permissions: [] });
    } finally {
      await prisma.userRole.create({
        data: { userId: ids.tester, roleId: requesterRoleId },
      });
    }
  });
});

describe('a route with no label', () => {
  it('is 403 for every signed-in user, even Sam (admin)', async () => {
    for (const token of [tokens.sam, tokens.tom, tokens.priya]) {
      const res = await get('/api/v1/test-access/unlabelled', token).expect(
        403,
      );
      expect(res.body).toEqual(FORBIDDEN);
    }
  });

  it('is 401 without a session', async () => {
    await get('/api/v1/test-access/unlabelled').expect(401);
  });
});

describe('@Public() and @Authenticated()', () => {
  it('serves /healthz without a session', async () => {
    await get('/healthz').expect(200).expect({ status: 'ok' });
  });

  it('still lets people log in', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', `10.250.${Math.floor(Math.random() * 256)}.1`)
      .send({ email: testerEmail, password: PASSWORD })
      .expect(200);
  });

  it('lets any signed-in user read /auth/me', async () => {
    const res = await get('/api/v1/auth/me', tokens.priya).expect(200);
    expect(res.body).toMatchObject({
      email: 'priya@acme.test',
      roles: ['requester'],
    });
  });
});

describe('when the audit write fails', () => {
  it('still denies with 403 and logs the error', async () => {
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const failing = await createTestApp(
      {},
      {
        extraControllers: [TestRoutesController],
        customize: (b) =>
          b.overrideProvider(AuditService).useValue({
            record: () => Promise.reject(new Error('audit store down')),
          }),
      },
    );
    try {
      const res = await get(
        '/api/v1/test-access/admin-only',
        tokens.priya,
        failing,
      ).expect(403);
      expect(res.body).toEqual(FORBIDDEN);
      await get('/api/v1/test-access/unlabelled', tokens.sam, failing).expect(
        403,
      );
      // The app still works for people who are allowed.
      await get('/api/v1/test-access/admin-only', tokens.sam, failing).expect(
        200,
      );
      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining('Could not record permission.denied'),
      );
    } finally {
      logged.mockRestore();
      await failing.close();
    }
  });
});
