// Slice 6: GET /admin/audit-events. Integration tests against the real
// Postgres from docker-compose (or the CI service).
//
// audit_events is append-only, so fixtures can't be deleted and pile up
// across runs. Each run therefore dates its events inside its own window, a
// random day between 2001 and 2015, and every assertion looks only at this
// run's event ids. Actions use the "audit_test." namespace, which only this
// file writes.
//
// The filter tests need auditFilterToWhere (src/audit/audit-filter.ts), which
// the maintainer writes. Until then it matches nothing and they fail.
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from './helpers/app.js';
import { testSessions } from './helpers/session.js';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const sessions = testSessions(prisma);

// This run's window: a whole-second start somewhere in 2001–2015.
const base = new Date(
  Date.UTC(2001, 0, 1) +
    Math.floor((Math.random() * 15 * 365 * DAY) / 1000) * 1000,
);
const at = (minutes: number) => new Date(base.getTime() + minutes * MINUTE);

const TARGET_TYPE = 'audit_test_target';
const t = { t1: `t1-${run}`, t2: `t2-${run}`, t3: `t3-${run}` };
// An actor id with no user row behind it (a deleted user).
const ghostId = randomUUID();

let app: INestApplication;
let teamId: string;
let actorId: string;
const tokens: Record<string, string> = {};
// Fixture event ids by name.
const e: Record<string, string> = {};

type Item = {
  id: string;
  occurredAt: string;
  actorType: string;
  actor: { id: string; name: string | null } | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: unknown;
};
type Page = { events: Item[]; nextCursor: string | null };

const list = (query: Record<string, string | number>, who = 'sam') => {
  const req = request(app.getHttpServer())
    .get('/api/v1/admin/audit-events')
    .query(query);
  return who ? req.set('Cookie', `sid=${tokens[who]}`) : req;
};

/**
 * Walks the pages newest first until it passes the start of this run's
 * window, and returns the ids of this run's fixtures it saw, in order.
 */
async function ours(query: Record<string, string | number>) {
  const fixtureIds = new Set(Object.values(e));
  const seen: string[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 200; i++) {
    const res = await list({ ...query, limit: 100, ...(cursor && { cursor }) });
    expect(res.status).toBe(200);
    const page = res.body as Page;
    seen.push(
      ...page.events.map((ev) => ev.id).filter((id) => fixtureIds.has(id)),
    );
    const last = page.events.at(-1);
    cursor = page.nextCursor;
    if (!cursor || !last || new Date(last.occurredAt) < base) break;
  }
  return seen;
}

/** The named fixtures' ids, as a sorted list, for order-free comparison. */
const ids = (...names: string[]) => names.map((n) => e[n]).sort();

beforeAll(async () => {
  for (const key of ['sam', 'priya'] as const) {
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: `${key}@acme.test` },
    });
    tokens[key] = await sessions.sessionFor(user.id);
  }
  teamId = (await prisma.team.create({ data: { name: `test-audit-${run}` } }))
    .id;
  actorId = (
    await prisma.user.create({
      data: {
        email: `audit-actor-${run}@test.invalid`,
        name: `Audit actor ${run}`,
        jobTitle: 'Tester',
        teamId,
        employmentType: 'employee',
        startedAt: new Date('2024-01-01'),
      },
    })
  ).id;

  const fixtures: [string, Omit<Prisma.AuditEventCreateManyInput, 'id'>][] = [
    [
      'e1',
      {
        occurredAt: at(0),
        actorType: 'user',
        actorId,
        action: 'audit_test.created',
        targetType: TARGET_TYPE,
        targetId: t.t1,
      },
    ],
    [
      'e2',
      {
        occurredAt: at(1),
        actorType: 'user',
        actorId,
        action: 'audit_test.deleted',
        targetType: TARGET_TYPE,
        targetId: t.t2,
      },
    ],
    [
      'e3',
      {
        occurredAt: at(2),
        actorType: 'system',
        action: 'audit_test.created',
        targetType: TARGET_TYPE,
        targetId: t.t1,
      },
    ],
    // "x" where the prefix has "_": a LIKE wildcard would match it.
    [
      'e4',
      {
        occurredAt: at(3),
        actorType: 'user',
        actorId: ghostId,
        action: 'auditxtest.created',
        targetType: TARGET_TYPE,
        targetId: t.t1,
      },
    ],
    // No dot: an exact action, never matched by the prefix "audit_test.".
    [
      'e5',
      {
        occurredAt: at(4),
        actorType: 'user',
        actorId,
        action: 'audit_test',
        targetType: TARGET_TYPE,
        targetId: t.t1,
      },
    ],
    // Three events of one transaction: the same occurred_at.
    [
      'e6',
      {
        occurredAt: at(5),
        actorType: 'user',
        actorId,
        action: 'audit_test.created',
        targetType: TARGET_TYPE,
        targetId: t.t3,
      },
    ],
    [
      'e7',
      {
        occurredAt: at(5),
        actorType: 'user',
        actorId,
        action: 'audit_test.created',
        targetType: TARGET_TYPE,
        targetId: t.t3,
      },
    ],
    [
      'e8',
      {
        occurredAt: at(5),
        actorType: 'user',
        actorId,
        action: 'audit_test.created',
        targetType: TARGET_TYPE,
        targetId: t.t3,
      },
    ],
  ];
  for (const [name] of fixtures) e[name] = randomUUID();
  await prisma.auditEvent.createMany({
    data: fixtures.map(([name, data]) => ({
      id: e[name],
      metadata: { fixture: name, run },
      ...data,
    })),
  });

  app = await createTestApp();
});

afterAll(async () => {
  await app?.close();
  await sessions.deleteAll();
  // The fixture events stay: audit_events is append-only.
  await prisma.user.deleteMany({ where: { teamId } });
  await prisma.team.deleteMany({ where: { id: teamId } });
  await prisma.$disconnect();
});

describe('access', () => {
  it('needs a session: 401', async () => {
    const res = await list({}, '');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: expect.objectContaining({ code: 'UNAUTHENTICATED' }) as unknown,
    });
  });

  it('needs audit:read: Priya gets 403', async () => {
    const res = await list({}, 'priya');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: expect.objectContaining({ code: 'FORBIDDEN' }) as unknown,
    });
  });
});

describe('query validation: 400 VALIDATION_FAILED', () => {
  const garbled = [
    'not-a-cursor!',
    Buffer.from('{"o":"2020-01-01T00:00:00.000Z"}').toString('base64url'),
    Buffer.from('{"o":"yesterday","i":"x"}').toString('base64url'),
    Buffer.from('[1,2]').toString('base64url'),
  ];
  it.each<[string, Record<string, string | number>]>([
    ...garbled.map((cursor): [string, Record<string, string>] => [
      `a garbled cursor (${cursor})`,
      { cursor },
    ]),
    ['limit 0', { limit: 0 }],
    ['limit over 100', { limit: 101 }],
    ['an actorId that is not a uuid', { actorId: 'sam' }],
    ['an action with capitals', { action: 'Decision.Approved' }],
    ['an action with a wildcard', { action: 'decision.%' }],
    ['targetId without targetType', { targetId: t.t1 }],
    ['a date that is not a date', { from: 'last week' }],
    ['from after to', { from: '2020-02-01', to: '2020-01-01' }],
    ['an unknown field', { actor: 'sam' }],
  ])('%s', async (_name, query) => {
    const res = await list(query);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: expect.objectContaining({ code: 'VALIDATION_FAILED' }) as unknown,
    });
  });

  it('accepts plain dates and datetimes with an offset', async () => {
    const res = await list({
      from: '2020-01-01',
      to: '2020-01-02T10:00:00+01:00',
    });
    expect(res.status).toBe(200);
  });
});

describe('the list', () => {
  const window = () => ({
    from: base.toISOString(),
    to: new Date(base.getTime() + DAY).toISOString(),
  });

  it('returns events newest first, with the default page size of 50', async () => {
    const res = await list({});
    expect(res.status).toBe(200);
    const { events } = res.body as Page;
    expect(events.length).toBeGreaterThan(0);
    expect(events.length).toBeLessThanOrEqual(50);
    for (let i = 1; i < events.length; i++) {
      const [prev, cur] = [events[i - 1], events[i]];
      const newerOrTie =
        prev.occurredAt > cur.occurredAt ||
        (prev.occurredAt === cur.occurredAt && prev.id > cur.id);
      expect(newerOrTie).toBe(true);
    }
  });

  it('gives each item its fields, with the actor name looked up', async () => {
    const res = await list({
      ...window(),
      targetType: TARGET_TYPE,
      targetId: t.t1,
    });
    expect(res.status).toBe(200);
    const byId = new Map((res.body as Page).events.map((ev) => [ev.id, ev]));
    expect(byId.get(e.e1)).toEqual({
      id: e.e1,
      occurredAt: at(0).toISOString(),
      actorType: 'user',
      actor: { id: actorId, name: `Audit actor ${run}` },
      action: 'audit_test.created',
      targetType: TARGET_TYPE,
      targetId: t.t1,
      metadata: { fixture: 'e1', run },
    });
    // System event: no actor.
    expect(byId.get(e.e3)?.actor).toBeNull();
    // Actor id with no user row (deleted user): id kept, name null.
    expect(byId.get(e.e4)?.actor).toEqual({ id: ghostId, name: null });
  });

  it('pages through events with the same timestamp without gaps or repeats', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await list({
        ...window(),
        limit: 2,
        ...(cursor && { cursor }),
      });
      expect(res.status).toBe(200);
      const page = res.body as Page;
      expect(page.events.length).toBeLessThanOrEqual(2);
      seen.push(...page.events.map((ev) => ev.id));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);

    expect(cursor).toBeNull();
    expect(pages).toBe(4); // 8 events, 2 per page
    expect(new Set(seen).size).toBe(seen.length);
    // e6–e8 share a timestamp; between them the higher id comes first.
    const ties = [e.e6, e.e7, e.e8].sort().reverse();
    expect(seen).toEqual([...ties, e.e5, e.e4, e.e3, e.e2, e.e1]);
  });
});

describe('filters', () => {
  it('actorId', async () => {
    expect((await ours({ actorId })).sort()).toEqual(
      ids('e1', 'e2', 'e5', 'e6', 'e7', 'e8'),
    );
  });

  it('exact action', async () => {
    expect((await ours({ action: 'audit_test.created' })).sort()).toEqual(
      ids('e1', 'e3', 'e6', 'e7', 'e8'),
    );
  });

  it('an action without a dot is exact, not a prefix', async () => {
    expect(await ours({ action: 'audit_test' })).toEqual([e.e5]);
  });

  it('action prefix ending in a dot', async () => {
    expect((await ours({ action: 'audit_test.' })).sort()).toEqual(
      ids('e1', 'e2', 'e3', 'e6', 'e7', 'e8'),
    );
  });

  it('action prefix containing _ does not treat it as a wildcard', async () => {
    // "audit_test." must not match "auditxtest.created" (e4).
    expect(await ours({ action: 'audit_test.' })).not.toContain(e.e4);
    expect(await ours({ action: 'auditxtest.' })).toEqual([e.e4]);
  });

  it('targetType and targetId', async () => {
    expect(
      (await ours({ targetType: TARGET_TYPE, targetId: t.t1 })).sort(),
    ).toEqual(ids('e1', 'e3', 'e4', 'e5'));
  });

  it('targetType alone', async () => {
    expect((await ours({ targetType: TARGET_TYPE })).sort()).toEqual(
      ids('e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8'),
    );
  });

  it('date range: from inclusive, to exclusive', async () => {
    expect(
      (
        await ours({ from: at(1).toISOString(), to: at(4).toISOString() })
      ).sort(),
    ).toEqual(ids('e2', 'e3', 'e4'));
  });

  it('all filters combined', async () => {
    expect(
      await ours({
        actorId,
        action: 'audit_test.',
        targetType: TARGET_TYPE,
        targetId: t.t1,
        from: at(0).toISOString(),
        to: at(10).toISOString(),
      }),
    ).toEqual([e.e1]);
  });
});
