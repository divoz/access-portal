// Slice 5: the approver's queue and decisions. Integration tests against the
// real Postgres from docker-compose (or the CI service).
//
// Writes use this run's own team, users and catalog. The reports of the
// seeded Tom stand in for Priya, so the seeded REQ-481 stays pending for the
// other spec files and the demo. Seeded Nadia (no manager) gets a request on
// this run's catalog, removed afterwards. Seeded REQ-478 (Leo) is only ever
// refused (422), which writes nothing.
//
// assertNotSelfApproval (src/approvals/self-approval.ts) is the maintainer's.
// Until it is written it refuses every decision, so the tests expecting 200,
// 409 or 422 from POST /requests/:id/decision fail; the 403, 404, 400 and
// queue tests pass.
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type UserStatus } from '@prisma/client';
import request from 'supertest';
import { AuditService, type AuditEntry } from '../src/audit/audit.service.js';
import { createTestApp } from './helpers/app.js';
import { testSessions } from './helpers/session.js';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const DAY = 24 * 60 * 60 * 1000;
const sessions = testSessions(prisma);

let app: INestApplication;
let teamId: string;
const seeded = { tom: '', sam: '', priya: '', nadia: '', ravi: '' };
const tokens: Record<string, string> = {};
const users = {
  repA: '',
  repB: '',
  repC: '',
  repD: '',
  repE: '',
  inactiveRep: '',
  ravisRep: '',
};
const levels = { open1: '', open2: '', open3: '', signoff: '' };
// The requests the tests decide, created in beforeAll.
const q = {
  approve: '',
  reject: '',
  race: '',
  cancelled: '',
  signoff: '',
  inactive: '',
  expired: '',
  active: '',
  stale: '',
  rollback: '',
  ravis: '',
  toms: '',
  nadia: '',
};
let leo478 = { id: '', rowVersion: 0 };
let expiredGrantId = '';

const withSession = (req: request.Test, who?: string) =>
  who ? req.set('Cookie', `sid=${tokens[who]}`) : req;
const get = (path: string, who?: string) =>
  withSession(request(app.getHttpServer()).get(path), who);
const decide = (
  id: string,
  who: string,
  body: object,
  target: INestApplication = app,
) =>
  withSession(
    request(target.getHttpServer()).post(`/api/v1/requests/${id}/decision`),
    who,
  ).send(body);
const approve = (id: string, who = 'tom', rowVersion = 1) =>
  decide(id, who, { outcome: 'approved', rowVersion });

const error = (code: string) => ({
  error: expect.objectContaining({ code }) as unknown,
});

async function pending(requesterId: string, accessLevelId: string) {
  const r = await prisma.accessRequest.create({
    data: {
      requesterId,
      accessLevelId,
      justification: 'Integration test: a request waiting for a decision.',
      durationDays: 7,
    },
  });
  return r.id;
}

/** A grant (on an approved request) expiring at `expiresAt`. */
async function grantFor(
  userId: string,
  accessLevelId: string,
  expiresAt: Date,
) {
  const r = await prisma.accessRequest.create({
    data: {
      requesterId: userId,
      accessLevelId,
      justification: 'Integration test: an earlier, approved request.',
      durationDays: 7,
      status: 'approved',
    },
  });
  return (
    await prisma.accessGrant.create({
      data: {
        requestId: r.id,
        userId,
        accessLevelId,
        grantedAt: new Date(expiresAt.getTime() - 7 * DAY),
        expiresAt,
      },
    })
  ).id;
}

const auditFor = (action: string, targetId: string) =>
  prisma.auditEvent.findMany({ where: { action, targetId } });

beforeAll(async () => {
  for (const key of Object.keys(seeded) as (keyof typeof seeded)[]) {
    seeded[key] = (
      await prisma.user.findUniqueOrThrow({
        where: { email: `${key}@acme.test` },
      })
    ).id;
  }
  for (const key of ['tom', 'sam', 'priya'] as const) {
    tokens[key] = await sessions.sessionFor(seeded[key]);
  }
  const leo = await prisma.accessRequest.findUniqueOrThrow({
    where: { number: 478 },
  });
  leo478 = { id: leo.id, rowVersion: leo.rowVersion };

  teamId = (
    await prisma.team.create({ data: { name: `test-approvals-${run}` } })
  ).id;
  const requesterRoleId = (
    await prisma.role.findUniqueOrThrow({ where: { key: 'requester' } })
  ).id;
  const user = async (
    key: keyof typeof users,
    managerId: string,
    status: UserStatus = 'active',
  ) => {
    users[key] = (
      await prisma.user.create({
        data: {
          email: `${key.toLowerCase()}-${run}@test.invalid`,
          name: `Approvals ${key}`,
          jobTitle: 'Tester',
          teamId,
          managerId,
          status,
          employmentType: 'employee',
          startedAt: new Date('2024-01-01'),
          roles: { create: { roleId: requesterRoleId } },
        },
      })
    ).id;
  };
  for (const key of ['repA', 'repB', 'repC', 'repD', 'repE'] as const) {
    await user(key, seeded.tom);
  }
  await user('inactiveRep', seeded.tom, 'disabled');
  await user('ravisRep', seeded.ravi);

  const system = await prisma.system.create({
    data: {
      key: `test-approvals-${run}`,
      name: `Test approvals ${run}`,
      description: 'Test system',
      ownerTeamId: teamId,
    },
  });
  const level = async (key: string, requiresSecuritySignoff = false) =>
    (
      await prisma.accessLevel.create({
        data: {
          systemId: system.id,
          key,
          name: `Level ${key}`,
          description: `Test level ${key}`,
          riskLevel: 'medium',
          maxDurationDays: 14,
          requiresSecuritySignoff,
        },
      })
    ).id;
  levels.open1 = await level('open1');
  levels.open2 = await level('open2');
  levels.open3 = await level('open3');
  levels.signoff = await level('signoff', true);

  q.approve = await pending(users.repA, levels.open1);
  q.reject = await pending(users.repA, levels.open2);
  q.race = await pending(users.repB, levels.open1);
  q.cancelled = await pending(users.repB, levels.open2);
  await prisma.accessRequest.update({
    where: { id: q.cancelled },
    data: { status: 'cancelled', rowVersion: 2 },
  });
  q.signoff = await pending(users.repC, levels.signoff);
  q.stale = await pending(users.repC, levels.open1);
  q.rollback = await pending(users.repC, levels.open2);
  q.inactive = await pending(users.inactiveRep, levels.open1);
  expiredGrantId = await grantFor(
    users.repD,
    levels.open1,
    new Date(Date.now() - DAY),
  );
  q.expired = await pending(users.repD, levels.open1);
  await grantFor(users.repE, levels.open1, new Date(Date.now() + 5 * DAY));
  q.active = await pending(users.repE, levels.open1);
  q.ravis = await pending(users.ravisRep, levels.open1);
  q.toms = await pending(seeded.tom, levels.open1);
  q.nadia = await pending(seeded.nadia, levels.open1);

  app = await createTestApp();
});

afterAll(async () => {
  await app?.close();
  // Audit events are append-only and stay.
  const onThisCatalog = { accessLevel: { system: { ownerTeamId: teamId } } };
  await prisma.accessGrant.deleteMany({ where: onThisCatalog });
  await prisma.decision.deleteMany({ where: { request: onThisCatalog } });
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

type QueueItem = {
  id: string;
  number: number;
  createdAt: string;
  requester: { id: string; name: string; team: string };
  blockers: { code: string; message: string }[];
  rowVersion: number;
};

const queueOf = async (who: string) =>
  (await get('/api/v1/approvals', who).expect(200)).body as {
    requests: QueueItem[];
  };

const isOldestFirst = (items: QueueItem[]) =>
  items.every(
    (item, i) =>
      i === 0 ||
      items[i - 1].createdAt < item.createdAt ||
      (items[i - 1].createdAt === item.createdAt &&
        items[i - 1].number < item.number),
  );

// Runs first: every fixture is still pending here.
describe('GET /api/v1/approvals (request:decide or request:decide_unmanaged)', () => {
  it("shows Tom only his reports' pending requests, oldest first, with blockers", async () => {
    const { requests } = await queueOf('tom');
    const ids = requests.map((r) => r.id);

    expect(ids).toEqual(
      expect.arrayContaining([
        q.approve,
        q.signoff,
        q.inactive,
        q.active,
        leo478.id,
      ]),
    );
    for (const hidden of [q.cancelled, q.ravis, q.toms, q.nadia]) {
      expect(ids).not.toContain(hidden);
    }
    expect(isOldestFirst(requests)).toBe(true);

    // Every requester is Tom's report (other spec files add their own).
    const managers = await prisma.user.findMany({
      where: { id: { in: requests.map((r) => r.requester.id) } },
      select: { managerId: true },
    });
    expect(managers.every((u) => u.managerId === seeded.tom)).toBe(true);

    const blockers = (id: string) =>
      requests.find((r) => r.id === id)!.blockers.map((b) => b.code);
    expect(blockers(q.approve)).toEqual([]);
    expect(blockers(q.expired)).toEqual([]);
    expect(blockers(q.signoff)).toEqual(['SECURITY_SIGNOFF_REQUIRED']);
    expect(blockers(q.inactive)).toEqual(['REQUESTER_INACTIVE']);
    expect(blockers(q.active)).toEqual(['ALREADY_HAS_ACCESS']);
    expect(blockers(leo478.id)).toEqual([
      'NOT_REQUESTABLE_BY_CONTRACTORS',
      'DURATION_TOO_LONG',
      'SECURITY_SIGNOFF_REQUIRED',
    ]);
  });

  it('gives each item what the approver needs to judge it', async () => {
    const { requests } = await queueOf('tom');
    expect(requests.find((r) => r.id === q.approve)).toEqual({
      id: q.approve,
      number: expect.any(Number) as unknown,
      createdAt: expect.any(String) as unknown,
      requester: {
        id: users.repA,
        name: 'Approvals repA',
        jobTitle: 'Tester',
        team: `test-approvals-${run}`,
        employmentType: 'employee',
        startedAt: '2024-01-01T00:00:00.000Z',
      },
      system: {
        id: expect.any(String) as unknown,
        name: `Test approvals ${run}`,
      },
      level: {
        id: levels.open1,
        name: 'Level open1',
        riskLevel: 'medium',
        requiresSecuritySignoff: false,
      },
      durationDays: 7,
      justification: 'Integration test: a request waiting for a decision.',
      reviewStatus: 'queued',
      rowVersion: 1,
      blockers: [],
    });
  });

  it('shows Sam (admin) only requests from people with no manager', async () => {
    const { requests } = await queueOf('sam');
    const ids = requests.map((r) => r.id);
    expect(ids).toContain(q.nadia);
    expect(ids).not.toContain(q.approve);
    expect(ids).not.toContain(leo478.id);
    const managers = await prisma.user.findMany({
      where: { id: { in: requests.map((r) => r.requester.id) } },
      select: { id: true, managerId: true },
    });
    expect(managers.every((u) => u.managerId === null)).toBe(true);
    expect(managers.map((u) => u.id)).not.toContain(seeded.sam);
    expect(isOldestFirst(requests)).toBe(true);
  });

  it('returns 401 without a session and 403 for Priya (no decide permission)', async () => {
    await get('/api/v1/approvals').expect(401);
    const res = await get('/api/v1/approvals', 'priya').expect(403);
    expect(res.body).toEqual(error('FORBIDDEN'));
  });
});

describe('POST /api/v1/requests/:id/decision: the body', () => {
  it.each([
    ['a reject without a comment', { outcome: 'rejected', rowVersion: 1 }],
    [
      'a reject with a blank comment',
      { outcome: 'rejected', comment: '   ', rowVersion: 1 },
    ],
    ['an unknown outcome', { outcome: 'maybe', rowVersion: 1 }],
    ['a missing rowVersion', { outcome: 'approved' }],
    [
      'a rowVersion that is not an integer',
      { outcome: 'approved', rowVersion: '1' },
    ],
    [
      'a comment over 1,000 characters',
      { outcome: 'approved', comment: 'x'.repeat(1001), rowVersion: 1 },
    ],
    [
      'an unknown field',
      { outcome: 'approved', rowVersion: 1, approverId: randomUUID() },
    ],
  ])('rejects %s (400)', async (_name, body) => {
    const res = await decide(q.reject, 'tom', body).expect(400);
    expect(res.body).toEqual(error('VALIDATION_FAILED'));
  });

  it('wrote nothing for those', async () => {
    const r = await prisma.accessRequest.findUniqueOrThrow({
      where: { id: q.reject },
    });
    expect(r).toMatchObject({ status: 'pending', rowVersion: 1 });
  });
});

describe('POST /api/v1/requests/:id/decision: scope and self-approval', () => {
  it("returns 404 when the requester isn't Tom's report", async () => {
    const res = await approve(q.ravis).expect(404);
    expect(res.body).toEqual(error('NOT_FOUND'));
  });

  it('returns 404 for a missing id or one that is not a UUID', async () => {
    await approve(randomUUID()).expect(404);
    await approve('not-a-uuid').expect(404);
  });

  it('refuses Tom deciding his own request (403) and audits the attempt', async () => {
    const res = await approve(q.toms).expect(403);
    expect(res.body).toEqual(error('SELF_APPROVAL'));

    const events = await auditFor('decision.self_approval_blocked', q.toms);
    expect(events).toEqual([
      expect.objectContaining({
        actorType: 'user',
        actorId: seeded.tom,
        targetType: 'access_request',
      }),
    ]);
    const r = await prisma.accessRequest.findUniqueOrThrow({
      where: { id: q.toms },
    });
    expect(r).toMatchObject({ status: 'pending', rowVersion: 1 });
    expect(await prisma.decision.count({ where: { requestId: q.toms } })).toBe(
      0,
    );
  });

  it('returns 403 for Priya, who holds neither decide permission', async () => {
    const res = await approve(q.approve, 'priya').expect(403);
    expect(res.body).toEqual(error('FORBIDDEN'));
  });
});

describe('POST /api/v1/requests/:id/decision: approve and reject', () => {
  it('approves: request, decision, grant and audit events (200)', async () => {
    const before = Date.now();
    const res = await decide(q.approve, 'tom', {
      outcome: 'approved',
      comment: 'Fine for the on-call week.',
      rowVersion: 1,
    }).expect(200);

    expect(res.body.request).toMatchObject({
      id: q.approve,
      status: 'approved',
      rowVersion: 2,
      decision: {
        outcome: 'approved',
        comment: 'Fine for the on-call week.',
        approverName: 'Tom Reyes',
      },
    });
    const grant = await prisma.accessGrant.findUniqueOrThrow({
      where: { requestId: q.approve },
    });
    expect(res.body.grant).toEqual({
      id: grant.id,
      number: grant.number,
      grantedAt: grant.grantedAt.toISOString(),
      expiresAt: grant.expiresAt.toISOString(),
    });
    // The request is in GET /requests/:id's shape, grant included (slice 8).
    expect(res.body.request.grant).toEqual({
      id: grant.id,
      number: grant.number,
      grantedAt: grant.grantedAt.toISOString(),
      expiresAt: grant.expiresAt.toISOString(),
      revokedAt: null,
      revokeReason: null,
    });
    expect(grant).toMatchObject({
      userId: users.repA,
      accessLevelId: levels.open1,
      revokedAt: null,
    });
    // Seven days from the decision.
    expect(grant.expiresAt.getTime() - grant.grantedAt.getTime()).toBe(7 * DAY);
    expect(grant.grantedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);

    const decision = await prisma.decision.findUniqueOrThrow({
      where: { requestId: q.approve },
    });
    expect(decision).toMatchObject({
      approverId: seeded.tom,
      outcome: 'approved',
    });

    const [approved] = await auditFor('decision.approved', q.approve);
    expect(approved).toMatchObject({
      actorType: 'user',
      actorId: seeded.tom,
      metadata: expect.objectContaining({
        comment: 'Fine for the on-call week.',
        route: 'manager',
      }) as unknown,
    });
    const [created] = await auditFor('grant.created', grant.id);
    expect(created).toMatchObject({
      actorType: 'system',
      targetType: 'access_grant',
    });
  });

  it('rejects with a comment: no grant (200)', async () => {
    const res = await decide(q.reject, 'tom', {
      outcome: 'rejected',
      comment: '  Use the read-only replica instead.  ',
      rowVersion: 1,
    }).expect(200);
    expect(res.body.request).toMatchObject({
      status: 'rejected',
      rowVersion: 2,
      decision: {
        outcome: 'rejected',
        comment: 'Use the read-only replica instead.',
      },
    });
    expect(res.body.grant).toBeNull();
    expect(res.body.request.grant).toBeNull();
    expect(
      await prisma.accessGrant.count({ where: { requestId: q.reject } }),
    ).toBe(0);
    const [event] = await auditFor('decision.rejected', q.reject);
    expect(event).toMatchObject({
      actorId: seeded.tom,
      metadata: expect.objectContaining({ route: 'manager' }) as unknown,
    });
  });

  it('returns 409 ALREADY_DECIDED for a decided request', async () => {
    const res = await approve(q.approve, 'tom', 2).expect(409);
    expect(res.body).toEqual(error('ALREADY_DECIDED'));
  });

  it('returns 409 REQUEST_NOT_PENDING for a cancelled request', async () => {
    const res = await approve(q.cancelled, 'tom', 2).expect(409);
    expect(res.body).toEqual(error('REQUEST_NOT_PENDING'));
  });

  it('returns 409 STALE_VERSION when the rowVersion has moved on', async () => {
    const res = await approve(q.stale, 'tom', 7).expect(409);
    expect(res.body).toEqual(error('STALE_VERSION'));
  });

  it('lets exactly one of two simultaneous approvals through', async () => {
    const results = await Promise.all([approve(q.race), approve(q.race)]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    expect(results.find((r) => r.status === 409)!.body).toEqual(
      error('ALREADY_DECIDED'),
    );
    expect(await prisma.decision.count({ where: { requestId: q.race } })).toBe(
      1,
    );
    expect(
      await prisma.accessGrant.count({ where: { requestId: q.race } }),
    ).toBe(1);
  });

  it('writes nothing when a step fails mid-transaction (500)', async () => {
    // Same app, but the grant.created audit write fails: the status change,
    // decision and grant written before it must roll back with it.
    class FailingAudit extends AuditService {
      override async record(
        entry: AuditEntry,
        tx?: Parameters<AuditService['record']>[1],
      ) {
        if (entry.action === 'grant.created') throw new Error('audit down');
        return super.record(entry, tx);
      }
    }
    const failing = await createTestApp(
      {},
      {
        customize: (b) =>
          b.overrideProvider(AuditService).useClass(FailingAudit),
      },
    );
    try {
      const res = await decide(
        q.rollback,
        'tom',
        { outcome: 'approved', rowVersion: 1 },
        failing,
      );
      expect(res.status).toBe(500);
    } finally {
      await failing.close();
    }
    const r = await prisma.accessRequest.findUniqueOrThrow({
      where: { id: q.rollback },
    });
    expect(r).toMatchObject({ status: 'pending', rowVersion: 1 });
    expect(
      await prisma.decision.count({ where: { requestId: q.rollback } }),
    ).toBe(0);
    expect(
      await prisma.accessGrant.count({ where: { requestId: q.rollback } }),
    ).toBe(0);
    expect(await auditFor('decision.approved', q.rollback)).toEqual([]);
  });
});

describe('POST /api/v1/requests/:id/decision: hard checks', () => {
  it('refuses to approve a level that needs security sign-off (422), writing nothing', async () => {
    const res = await approve(q.signoff).expect(422);
    expect(res.body).toEqual({
      error: {
        code: 'SECURITY_SIGNOFF_REQUIRED',
        message: expect.any(String) as unknown,
        details: {
          blockers: [
            {
              code: 'SECURITY_SIGNOFF_REQUIRED',
              message: expect.any(String) as unknown,
            },
          ],
        },
      },
    });
    const r = await prisma.accessRequest.findUniqueOrThrow({
      where: { id: q.signoff },
    });
    expect(r).toMatchObject({ status: 'pending', rowVersion: 1 });
  });

  it('lets the same request be rejected (200)', async () => {
    await decide(q.signoff, 'tom', {
      outcome: 'rejected',
      comment: 'Needs Security sign-off, which we cannot record yet.',
      rowVersion: 1,
    }).expect(200);
  });

  it("refuses Leo's REQ-478 (contractor on a restricted level) with every reason (422)", async () => {
    const res = await approve(leo478.id, 'tom', leo478.rowVersion).expect(422);
    expect(res.body.error.code).toBe('NOT_REQUESTABLE_BY_CONTRACTORS');
    expect(
      (res.body.error.details.blockers as { code: string }[]).map(
        (b) => b.code,
      ),
    ).toEqual([
      'NOT_REQUESTABLE_BY_CONTRACTORS',
      'DURATION_TOO_LONG',
      'SECURITY_SIGNOFF_REQUIRED',
    ]);
    const r = await prisma.accessRequest.findUniqueOrThrow({
      where: { id: leo478.id },
    });
    expect(r).toMatchObject({
      status: 'pending',
      rowVersion: leo478.rowVersion,
    });
  });

  it("refuses a requester whose account isn't active (422)", async () => {
    const res = await approve(q.inactive).expect(422);
    expect(res.body).toEqual(error('REQUESTER_INACTIVE'));
  });

  it('refuses while the requester has an active grant for the level (422)', async () => {
    const res = await approve(q.active).expect(422);
    expect(res.body).toEqual(error('ALREADY_HAS_ACCESS'));
    expect(res.body.error.details.blockers).toHaveLength(1);
  });

  it('closes an expired, unrevoked grant and approves (200)', async () => {
    const res = await approve(q.expired).expect(200);
    const old = await prisma.accessGrant.findUniqueOrThrow({
      where: { id: expiredGrantId },
    });
    expect(old.revokedAt).not.toBeNull();
    expect(old.revokeReason).toBe('expired');
    expect(await auditFor('grant.expired', expiredGrantId)).toEqual([
      expect.objectContaining({ actorType: 'system', actorId: null }),
    ]);
    const fresh = await prisma.accessGrant.findUniqueOrThrow({
      where: { id: (res.body.grant as { id: string }).id },
    });
    expect(fresh).toMatchObject({ userId: users.repD, revokedAt: null });
  });
});

describe('POST /api/v1/requests/:id/decision: requesters with no manager', () => {
  it("returns 404 for Tom on Nadia's request (she has no manager)", async () => {
    await approve(q.nadia, 'tom').expect(404);
  });

  it('returns 404 for Sam (admin) on a request from someone with a manager', async () => {
    await approve(q.stale, 'sam').expect(404);
  });

  it("lets Sam approve Nadia's request, audited with route unmanaged (200)", async () => {
    const res = await approve(q.nadia, 'sam').expect(200);
    expect(res.body.request).toMatchObject({ status: 'approved' });
    const [event] = await auditFor('decision.approved', q.nadia);
    expect(event).toMatchObject({
      actorId: seeded.sam,
      metadata: expect.objectContaining({ route: 'unmanaged' }) as unknown,
    });
  });
});
