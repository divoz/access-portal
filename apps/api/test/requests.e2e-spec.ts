// Slice 4: submit, list, view and cancel access requests. Integration tests
// against the real Postgres from docker-compose (or the CI service).
//
// Writes use this run's own team, users and catalog, never seeded rows, so
// they can't collide with the seeded pending requests. GET /requests/:id reads
// the seeded REQ-481 (Priya, Tom's report) and REQ-478 (Leo) without changing
// them. Sessions are inserted directly, so nothing depends on SEED_PASSWORD.
//
// The GET /requests/:id tests that expect 200 fail until the maintainer writes
// requestVisibleTo (src/requests/request-scope.ts).
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type EmploymentType } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from './helpers/app.js';
import { testSessions } from './helpers/session.js';
import { ExpiryJob } from '../src/expiry/expiry.job.js';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const JUSTIFICATION =
  'Need this to investigate a failing job for ticket PAY-1234.';

let app: INestApplication;
let teamId: string;
const seeded = { priya: '', leo: '', tom: '', sam: '' };
const seededRequests = { priya481: '', leo478: '' };
const users = {
  emp: '',
  contractor: '',
  stranger: '',
  lister: '',
  racer: '',
  holder: '',
  noRoles: '',
};
let liveSystemId = '';
const tokens: Record<string, string> = {};
const levels = {
  open: '',
  open2: '',
  open3: '',
  restricted: '',
  signoff: '',
  inactive: '',
  onRetiredSystem: '',
};
const sessions = testSessions(prisma);
const { sessionFor } = sessions;

const withSession = (req: request.Test, who?: string) =>
  who ? req.set('Cookie', `sid=${tokens[who]}`) : req;
const get = (path: string, who?: string) =>
  withSession(request(app.getHttpServer()).get(path), who);
const post = (path: string, who?: string, body?: object) => {
  const req = withSession(request(app.getHttpServer()).post(path), who);
  return body ? req.send(body) : req;
};
const submit = (who: string, body: object) =>
  post('/api/v1/requests', who, body);
const valid = (accessLevelId: string, durationDays = 7) => ({
  accessLevelId,
  durationDays,
  justification: JUSTIFICATION,
});

const error = (code: string) => ({
  error: expect.objectContaining({ code }) as unknown,
});

beforeAll(async () => {
  for (const key of ['priya', 'leo', 'tom', 'sam'] as const) {
    seeded[key] = (
      await prisma.user.findUniqueOrThrow({
        where: { email: `${key}@acme.test` },
      })
    ).id;
  }
  for (const key of ['priya', 'tom', 'sam'] as const) {
    tokens[key] = await sessionFor(seeded[key]);
  }
  seededRequests.priya481 = (
    await prisma.accessRequest.findUniqueOrThrow({ where: { number: 481 } })
  ).id;
  seededRequests.leo478 = (
    await prisma.accessRequest.findUniqueOrThrow({ where: { number: 478 } })
  ).id;

  teamId = (
    await prisma.team.create({ data: { name: `test-requests-${run}` } })
  ).id;
  const requesterRoleId = (
    await prisma.role.findUniqueOrThrow({ where: { key: 'requester' } })
  ).id;
  const user = async (
    key: keyof typeof users,
    employmentType: EmploymentType,
    { roles = true, managerId = null as string | null } = {},
  ) => {
    const u = await prisma.user.create({
      data: {
        email: `${key.toLowerCase()}-${run}@test.invalid`,
        name: `Requests ${key}`,
        jobTitle: 'Tester',
        teamId,
        managerId,
        employmentType,
        startedAt: new Date('2024-01-01'),
        ...(roles && { roles: { create: { roleId: requesterRoleId } } }),
      },
    });
    users[key] = u.id;
    tokens[key] = await sessionFor(u.id);
  };
  await user('emp', 'employee', { managerId: seeded.tom });
  await user('contractor', 'contractor');
  await user('stranger', 'employee');
  await user('lister', 'employee');
  await user('racer', 'employee');
  await user('holder', 'employee');
  await user('noRoles', 'employee', { roles: false });

  const system = (suffix: string, active: boolean) =>
    prisma.system.create({
      data: {
        key: `test-req-${suffix}-${run}`,
        name: `Test requests ${suffix} ${run}`,
        description: 'Test system',
        ownerTeamId: teamId,
        active,
      },
    });
  const level = async (
    systemId: string,
    key: string,
    extra: {
      active?: boolean;
      requestableByContractors?: boolean;
      requiresSecuritySignoff?: boolean;
    } = {},
  ) =>
    (
      await prisma.accessLevel.create({
        data: {
          systemId,
          key,
          name: `Level ${key}`,
          description: `Test level ${key}`,
          riskLevel: 'medium',
          maxDurationDays: 14,
          ...extra,
        },
      })
    ).id;
  const live = await system('live', true);
  liveSystemId = live.id;
  levels.open = await level(live.id, 'open');
  levels.open2 = await level(live.id, 'open2');
  levels.open3 = await level(live.id, 'open3');
  levels.restricted = await level(live.id, 'restricted', {
    requestableByContractors: false,
  });
  levels.signoff = await level(live.id, 'signoff', {
    requiresSecuritySignoff: true,
  });
  levels.inactive = await level(live.id, 'inactive', { active: false });
  const retired = await system('retired', false);
  levels.onRetiredSystem = await level(retired.id, 'read');

  app = await createTestApp();
});

afterAll(async () => {
  await app?.close();
  // Audit events are append-only and stay. Outbox rows of this run's requests go.
  const ids = (
    await prisma.accessRequest.findMany({
      where: { requester: { teamId } },
      select: { id: true },
    })
  ).map((r) => r.id);
  if (ids.length > 0) {
    await prisma.$executeRaw`DELETE FROM outbox WHERE payload->>'requestId' = ANY(${ids}::text[])`;
  }
  await prisma.accessGrant.deleteMany({ where: { user: { teamId } } });
  await prisma.accessRequest.deleteMany({ where: { requester: { teamId } } });
  await sessions.deleteAll();
  await prisma.accessLevel.deleteMany({
    where: { system: { ownerTeamId: teamId } },
  });
  await prisma.system.deleteMany({ where: { ownerTeamId: teamId } });
  await prisma.user.deleteMany({ where: { teamId } });
  await prisma.team.delete({ where: { id: teamId } });
  await prisma.$disconnect();
});

describe('POST /api/v1/requests (request:create)', () => {
  let firstId: string;
  let firstNumber: number;

  it('creates the request, its outbox row and its audit event (201)', async () => {
    const res = await submit('emp', {
      ...valid(levels.open),
      justification: `  ${JUSTIFICATION}  `,
    }).expect(201);
    const r = (res.body as { request: Record<string, unknown> }).request;
    expect(r).toEqual({
      id: expect.any(String) as unknown,
      number: expect.any(Number) as unknown,
      status: 'pending',
      reviewStatus: 'queued',
      durationDays: 7,
      createdAt: expect.any(String) as unknown,
      system: {
        id: expect.any(String) as unknown,
        name: `Test requests live ${run}`,
      },
      level: { id: levels.open, name: 'Level open', riskLevel: 'medium' },
      decision: null,
    });
    firstId = r.id as string;
    firstNumber = r.number as number;

    const row = await prisma.accessRequest.findUniqueOrThrow({
      where: { id: firstId },
    });
    expect(row).toMatchObject({
      requesterId: users.emp,
      accessLevelId: levels.open,
      justification: JUSTIFICATION, // trimmed
      status: 'pending',
      reviewStatus: 'queued',
      rowVersion: 1,
    });

    const outbox = await prisma.outbox.findMany({
      where: { payload: { path: ['requestId'], equals: firstId } },
    });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({
      type: 'request.created',
      payload: { requestId: firstId, number: firstNumber },
      publishedAt: null,
    });

    const audit = await prisma.auditEvent.findMany({
      where: { targetType: 'access_request', targetId: firstId },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorType: 'user',
      actorId: users.emp,
      action: 'request.created',
      metadata: {
        request: `REQ-${firstNumber}`,
        level: `test-req-live-${run}/open`,
        durationDays: 7,
      },
    });
    // Free text stays out of the queue and the audit log.
    expect(JSON.stringify([outbox, audit])).not.toContain('PAY-1234');
  });

  it('rejects a duplicate pending request with 409 and the existing id, writing nothing', async () => {
    const created = () =>
      prisma.auditEvent.count({
        where: { actorId: users.emp, action: 'request.created' },
      });
    const before = await created();
    const res = await submit('emp', valid(levels.open, 3)).expect(409);
    expect(res.body).toEqual({
      error: {
        code: 'DUPLICATE_PENDING_REQUEST',
        message: 'You already have a pending request for this access level.',
        details: { requestId: firstId, number: firstNumber },
      },
    });
    expect(
      await prisma.accessRequest.count({
        where: { requesterId: users.emp, accessLevelId: levels.open },
      }),
    ).toBe(1);
    expect(await created()).toBe(before);
  });

  it('lets exactly one of two simultaneous submits through', async () => {
    const results = await Promise.all([
      submit('racer', valid(levels.open2)),
      submit('racer', valid(levels.open2)),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const winner = results.find((r) => r.status === 201)!;
    const loser = results.find((r) => r.status === 409)!;
    expect(
      (loser.body as { error: { details: unknown } }).error.details,
    ).toEqual({
      requestId: (winner.body as { request: { id: string } }).request.id,
      number: (winner.body as { request: { number: number } }).request.number,
    });
  });

  it('accepts a level that needs security sign-off (201)', async () => {
    await submit('emp', valid(levels.signoff)).expect(201);
  });

  it.each([
    ['a 10-character justification', { justification: 'Too short.' }],
    [
      'a justification short once trimmed',
      { justification: `   ${'x'.repeat(10)}            ` },
    ],
    ['a 1,001-character justification', { justification: 'x'.repeat(1001) }],
    ['a duration of 0', { durationDays: 0 }],
    ['a fractional duration', { durationDays: 1.5 }],
    ['a duration sent as a string', { durationDays: '7' }],
    ['an access level id that is not a UUID', { accessLevelId: 'github/read' }],
    ['an unknown field', { status: 'approved' }],
  ])('rejects %s (400)', async (_name, change) => {
    const res = await submit('stranger', {
      ...valid(levels.open3),
      ...change,
    }).expect(400);
    expect(res.body).toEqual(error('VALIDATION_FAILED'));
  });

  it('rejects a duration over the level maximum (422)', async () => {
    const res = await submit('stranger', valid(levels.open3, 15)).expect(422);
    expect(res.body).toEqual({
      error: {
        code: 'DURATION_TOO_LONG',
        message: 'This access level can be granted for at most 14 days.',
      },
    });
  });

  it('rejects a contractor on a level contractors cannot request (422)', async () => {
    const res = await submit('contractor', valid(levels.restricted)).expect(
      422,
    );
    expect(res.body).toEqual(error('NOT_REQUESTABLE_BY_CONTRACTORS'));
  });

  it.each([
    ['an inactive level', 'inactive'],
    ['a level of an inactive system', 'onRetiredSystem'],
  ] as const)('rejects %s (422)', async (_name, key) => {
    const res = await submit('stranger', valid(levels[key])).expect(422);
    expect(res.body).toEqual(error('ACCESS_LEVEL_UNAVAILABLE'));
  });

  it('rejects an access level that does not exist (422)', async () => {
    const res = await submit('stranger', valid(randomUUID())).expect(422);
    expect(res.body).toEqual(error('ACCESS_LEVEL_UNAVAILABLE'));
  });

  it('writes nothing when a business rule fails', async () => {
    expect(
      await prisma.accessRequest.count({
        where: { requesterId: { in: [users.stranger, users.contractor] } },
      }),
    ).toBe(0);
  });

  it('returns 401 without a session and 403 without request:create', async () => {
    await submit('', valid(levels.open3)).expect(401);
    const res = await submit('noRoles', valid(levels.open3)).expect(403);
    expect(res.body).toEqual(error('FORBIDDEN'));
  });
});

describe('POST /api/v1/requests/:id/cancel (request:read_own)', () => {
  let id: string;

  beforeAll(async () => {
    const res = await submit('emp', valid(levels.open3)).expect(201);
    id = (res.body as { request: { id: string } }).request.id;
  });

  it("returns 404 for someone else's request, and leaves it pending", async () => {
    const res = await post(`/api/v1/requests/${id}/cancel`, 'stranger').expect(
      404,
    );
    expect(res.body).toEqual(error('NOT_FOUND'));
    await post(
      `/api/v1/requests/${seededRequests.leo478}/cancel`,
      'priya',
    ).expect(404);
    expect(
      (await prisma.accessRequest.findUniqueOrThrow({ where: { id } })).status,
    ).toBe('pending');
    expect(
      (
        await prisma.accessRequest.findUniqueOrThrow({
          where: { id: seededRequests.leo478 },
        })
      ).status,
    ).toBe('pending');
  });

  it('cancels my own pending request, bumps row_version and audits it (200)', async () => {
    const res = await post(`/api/v1/requests/${id}/cancel`, 'emp').expect(200);
    expect(res.body).toMatchObject({
      request: { id, status: 'cancelled', reviewStatus: 'queued' },
    });
    expect(
      await prisma.accessRequest.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ status: 'cancelled', rowVersion: 2 });
    const audit = await prisma.auditEvent.findMany({
      where: { targetId: id, action: 'request.cancelled' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorType: 'user', actorId: users.emp });
  });

  it('returns 409 for my own request once it is no longer pending', async () => {
    const res = await post(`/api/v1/requests/${id}/cancel`, 'emp').expect(409);
    expect(res.body).toEqual(error('REQUEST_NOT_PENDING'));
    expect(
      await prisma.auditEvent.count({
        where: { targetId: id, action: 'request.cancelled' },
      }),
    ).toBe(1);
  });

  it('lets me submit again for the same level after cancelling', async () => {
    await submit('emp', valid(levels.open3)).expect(201);
  });

  it('returns 404 for a missing id or one that is not a UUID', async () => {
    await post(`/api/v1/requests/${randomUUID()}/cancel`, 'emp').expect(404);
    await post('/api/v1/requests/REQ-1/cancel', 'emp').expect(404);
  });

  it('returns 401 without a session', async () => {
    await post(`/api/v1/requests/${id}/cancel`).expect(401);
  });
});

describe('GET /api/v1/requests/mine (request:read_own)', () => {
  type Page = {
    requests: { id: string; number: number }[];
    nextCursor: string | null;
  };
  const created: string[] = [];

  beforeAll(async () => {
    for (const level of [levels.open, levels.open2, levels.open3]) {
      const res = await submit('lister', valid(level)).expect(201);
      created.push((res.body as { request: { id: string } }).request.id);
    }
  });

  it('returns only my requests, newest first', async () => {
    const res = await get('/api/v1/requests/mine', 'lister').expect(200);
    const body = res.body as Page;
    expect(body.requests.map((r) => r.id)).toEqual([...created].reverse());
    expect(body.nextCursor).toBeNull();
  });

  it('pages with a cursor', async () => {
    const first = (
      await get('/api/v1/requests/mine?limit=2', 'lister').expect(200)
    ).body as Page;
    expect(first.requests.map((r) => r.id)).toEqual([created[2], created[1]]);
    expect(first.nextCursor).toEqual(expect.any(String));

    const second = (
      await get(
        `/api/v1/requests/mine?limit=2&cursor=${first.nextCursor}`,
        'lister',
      ).expect(200)
    ).body as Page;
    expect(second.requests.map((r) => r.id)).toEqual([created[0]]);
    expect(second.nextCursor).toBeNull();
  });

  it("includes the decision, and never anyone else's request", async () => {
    const body = (await get('/api/v1/requests/mine', 'priya').expect(200))
      .body as {
      requests: {
        number: number;
        decision: { outcome: string; comment: string | null } | null;
      }[];
    };
    const numbers = body.requests.map((r) => r.number);
    expect(numbers).toEqual(expect.arrayContaining([455, 458, 463, 466, 481]));
    expect(numbers).not.toContain(478); // Leo's
    expect(body.requests.find((r) => r.number === 458)?.decision).toEqual({
      outcome: 'rejected',
      comment: 'Ask Sales ops for an export of the affected merchants instead.',
    });
    expect(body.requests.find((r) => r.number === 481)?.decision).toBeNull();
    const priyaIds = await prisma.accessRequest.count({
      where: { requesterId: seeded.priya },
    });
    expect(body.requests).toHaveLength(Math.min(priyaIds, 20));
  });

  it.each([
    ['limit=0', 'limit=0'],
    ['limit=51', 'limit=51'],
    ['limit=abc', 'limit=abc'],
    ['a garbled cursor', 'cursor=not-a-cursor'],
    ['an unknown parameter', 'userId=someone'],
  ])('rejects %s (400)', async (_name, query) => {
    const res = await get(`/api/v1/requests/mine?${query}`, 'lister').expect(
      400,
    );
    expect(res.body).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: expect.stringMatching(/^Invalid query: /) as unknown,
      },
    });
  });

  it('returns 401 without a session', async () => {
    await get('/api/v1/requests/mine').expect(401);
  });
});

describe('GET /api/v1/requests/:id (scope inside the query)', () => {
  it('shows Priya her own request (200)', async () => {
    const res = await get(
      `/api/v1/requests/${seededRequests.priya481}`,
      'priya',
    ).expect(200);
    expect(res.body).toMatchObject({
      request: {
        id: seededRequests.priya481,
        number: 481,
        status: 'pending',
        justification: expect.stringContaining('INC-2291') as unknown,
        rowVersion: expect.any(Number) as unknown,
        requester: { id: seeded.priya, name: 'Priya Shah' },
        system: { name: 'payments-db' },
        level: {
          name: 'Read-only',
          riskLevel: 'medium',
          requiresSecuritySignoff: false,
        },
        decision: null,
      },
    });
  });

  it("hides Leo's request from Priya (404, not 403)", async () => {
    const res = await get(
      `/api/v1/requests/${seededRequests.leo478}`,
      'priya',
    ).expect(404);
    expect(res.body).toEqual(error('NOT_FOUND'));
  });

  it("shows Tom his report Priya's request (200)", async () => {
    await get(`/api/v1/requests/${seededRequests.priya481}`, 'tom').expect(200);
  });

  it('shows Sam (admin, request:read_all) any request (200)', async () => {
    await get(`/api/v1/requests/${seededRequests.leo478}`, 'sam').expect(200);
    await get(`/api/v1/requests/${seededRequests.priya481}`, 'sam').expect(200);
  });

  it('hides requests from a user with no relation to them (404)', async () => {
    await get(`/api/v1/requests/${seededRequests.priya481}`, 'stranger').expect(
      404,
    );
  });

  it('returns 404 for a missing id or one that is not a UUID', async () => {
    await get(`/api/v1/requests/${randomUUID()}`, 'sam').expect(404);
    await get('/api/v1/requests/481', 'sam').expect(404);
  });

  it('returns 401 without a session and 403 without any of the permissions', async () => {
    await get(`/api/v1/requests/${seededRequests.priya481}`).expect(401);
    await get(`/api/v1/requests/${seededRequests.priya481}`, 'noRoles').expect(
      403,
    );
  });
});

// Slice 8: /mine and /:id carry the request's grant, so the UI can show
// Active, Expired or Revoked. The holder's grants are written directly (one
// per level), except the admin revoke and the expiry job, which go through the
// real code.
describe('the grant on GET /requests/mine and GET /requests/:id', () => {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  type GrantBody = {
    id: string;
    number: number;
    grantedAt: string;
    expiresAt: string;
    revokedAt: string | null;
    revokeReason: string | null;
  } | null;
  type MineBody = {
    requests: { id: string; status: string; grant: GrantBody }[];
  };
  const r = { pending: '', active: '', due: '', revoked: '', byJob: '' };
  const grants = { active: '', due: '', revoked: '', byJob: '' };

  /** An approved request of the holder's on a new level, with its grant. */
  async function approvedWithGrant(key: string, expiresAt: Date) {
    const level = await prisma.accessLevel.create({
      data: {
        systemId: liveSystemId,
        key: `holder-${key}`,
        name: `Level holder-${key}`,
        description: 'Test level',
        riskLevel: 'low',
        maxDurationDays: 30,
      },
    });
    const req = await prisma.accessRequest.create({
      data: {
        requesterId: users.holder,
        accessLevelId: level.id,
        justification: JUSTIFICATION,
        durationDays: 30,
        status: 'approved',
      },
    });
    const grant = await prisma.accessGrant.create({
      data: {
        requestId: req.id,
        userId: users.holder,
        accessLevelId: level.id,
        grantedAt: new Date(Date.now() - 30 * DAY),
        expiresAt,
      },
    });
    return { requestId: req.id, grantId: grant.id };
  }

  const mine = async () =>
    (await get('/api/v1/requests/mine', 'holder').expect(200)).body as MineBody;
  const grantOf = (body: MineBody, id: string) =>
    body.requests.find((x) => x.id === id)?.grant;

  beforeAll(async () => {
    const res = await submit('holder', valid(levels.open)).expect(201);
    r.pending = (res.body as { request: { id: string } }).request.id;

    let made = await approvedWithGrant(
      'active',
      new Date(Date.now() + 5 * DAY),
    );
    [r.active, grants.active] = [made.requestId, made.grantId];
    // Past expires_at, but the job hasn't run: still open.
    made = await approvedWithGrant('due', new Date(Date.now() - HOUR));
    [r.due, grants.due] = [made.requestId, made.grantId];
    made = await approvedWithGrant('revoked', new Date(Date.now() + 5 * DAY));
    [r.revoked, grants.revoked] = [made.requestId, made.grantId];
    made = await approvedWithGrant('byjob', new Date(Date.now() - HOUR));
    [r.byJob, grants.byJob] = [made.requestId, made.grantId];

    await post(`/api/v1/grants/${grants.revoked}/revoke`, 'sam', {
      reason: 'Left the project.',
    }).expect(200);
    await app.get(ExpiryJob).runOnce({ grantWhere: { id: grants.byJob } });
  });

  it('is null for a request that was never approved', async () => {
    expect(grantOf(await mine(), r.pending)).toBeNull();
  });

  it('carries the six grant fields for an approved request', async () => {
    const row = await prisma.accessGrant.findUniqueOrThrow({
      where: { id: grants.active },
    });
    expect(grantOf(await mine(), r.active)).toEqual({
      id: row.id,
      number: row.number,
      grantedAt: row.grantedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: null,
      revokeReason: null,
    });
  });

  it('shows a grant past expires_at that the job has not closed yet as still open', async () => {
    expect(grantOf(await mine(), r.due)).toMatchObject({
      id: grants.due,
      revokedAt: null,
      revokeReason: null,
    });
  });

  it('shows an admin revoke with its time and reason', async () => {
    expect(grantOf(await mine(), r.revoked)).toMatchObject({
      id: grants.revoked,
      revokedAt: expect.any(String) as unknown,
      revokeReason: 'Left the project.',
    });
  });

  it("shows a grant closed by the expiry job with reason 'expired'", async () => {
    expect(grantOf(await mine(), r.byJob)).toMatchObject({
      id: grants.byJob,
      revokedAt: expect.any(String) as unknown,
      revokeReason: 'expired',
    });
  });

  it('is on GET /requests/:id too', async () => {
    const one = async (id: string) =>
      (
        (await get(`/api/v1/requests/${id}`, 'holder').expect(200)).body as {
          request: { grant: GrantBody };
        }
      ).request.grant;
    expect(await one(r.pending)).toBeNull();
    expect(await one(r.byJob)).toMatchObject({
      id: grants.byJob,
      revokeReason: 'expired',
    });
  });
});
