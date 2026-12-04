// Slice 2: login, logout, demo login. Integration tests against the real
// Postgres from docker-compose (or the CI service).
//
// Each run creates its own team and users with a random password, and every
// test signs in from its own fake client IP (X-Forwarded-For behind
// TRUST_PROXY=1), so runs don't depend on SEED_PASSWORD or on each other's
// lockout counters. Demo login uses the seeded priya account.
//
// The "SessionGuard" tests fail until the maintainer writes SessionGuard.
import { randomInt, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { hashPassword } from '../src/auth/argon2.js';
import { hashSessionToken, SESSION_TTL_MS } from '../src/auth/session.js';
import { createTestApp } from './helpers/app.js';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const PASSWORD = `correct horse ${run}`;

const ipPrefix = `10.${randomInt(256)}.${randomInt(256)}`;
let ipCount = 0;
const nextIp = () => `${ipPrefix}.${++ipCount}`;

const emailFor = (key: string) => `${key}-${run}@test.invalid`;
const ghostEmail = (key: string) => `ghost-${key}-${run}@test.invalid`;

let app: INestApplication;
let teamId: string;
let userId: string;
let userEmail: string;
let disabledEmail: string;

function login(body: object, ip: string) {
  return request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', ip)
    .send(body);
}

/** The raw session token from a Set-Cookie header. */
function sessionToken(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith('sid='));
  if (!sid) throw new Error('no sid cookie');
  return decodeURIComponent(sid.slice('sid='.length).split(';')[0]);
}

async function failTimes(n: number, email: string, ip: string) {
  for (let i = 0; i < n; i++) {
    await login({ email, password: 'wrong password' }, ip).expect(401);
  }
}

beforeAll(async () => {
  teamId = (await prisma.team.create({ data: { name: `test-auth-${run}` } }))
    .id;
  const requesterRole = await prisma.role.findUniqueOrThrow({
    where: { key: 'requester' },
  });
  const passwordHash = await hashPassword(PASSWORD);
  const user = (key: string, status: 'active' | 'disabled') =>
    prisma.user.create({
      data: {
        email: emailFor(key),
        name: `Test ${key}`,
        jobTitle: 'Tester',
        teamId,
        employmentType: 'employee',
        startedAt: new Date('2024-01-01'),
        status,
        passwordHash,
        roles: { create: { roleId: requesterRole.id } },
      },
    });
  const active = await user('active', 'active');
  userId = active.id;
  userEmail = active.email;
  disabledEmail = (await user('disabled', 'disabled')).email;

  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
  // Sessions and user_roles cascade. Audit events are append-only and stay.
  await prisma.user.deleteMany({ where: { teamId } });
  await prisma.team.delete({ where: { id: teamId } });
  await prisma.loginAttempt.deleteMany({
    where: { email: { endsWith: `-${run}@test.invalid` } },
  });
  await prisma.$disconnect();
});

describe('POST /api/v1/auth/login', () => {
  it('sets a secure session cookie and stores only the token hash', async () => {
    const res = await login(
      { email: userEmail, password: PASSWORD },
      nextIp(),
    ).expect(200);

    expect(res.body).toEqual({
      user: { id: userId, name: 'Test active', email: userEmail },
    });
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'])
      .find((c) => c.startsWith('sid='))!;
    expect(cookie).toMatch(/; HttpOnly/);
    expect(cookie).toMatch(/; Secure/);
    expect(cookie).toMatch(/; SameSite=Lax/);
    expect(cookie).toMatch(/; Path=\//);
    expect(cookie).toMatch(new RegExp(`; Max-Age=${SESSION_TTL_MS / 1000}`));

    const token = sessionToken(res);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32); // 256 bits

    const session = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(token) },
    });
    expect(session.userId).toBe(userId);
    expect(session.tokenHash).not.toBe(token);
    expect(session.revokedAt).toBeNull();
    const ttl = session.expiresAt.getTime() - session.createdAt.getTime();
    expect(Math.abs(ttl - SESSION_TTL_MS)).toBeLessThan(5_000);
  });

  it('creates a new session on every login', async () => {
    const ip = nextIp();
    const a = sessionToken(
      await login({ email: userEmail, password: PASSWORD }, ip).expect(200),
    );
    const b = sessionToken(
      await login({ email: userEmail, password: PASSWORD }, ip).expect(200),
    );
    expect(a).not.toBe(b);
  });

  it('never stores the raw token or the password in sessions, audit_events or login_attempts', async () => {
    const res = await login(
      { email: userEmail, password: PASSWORD },
      nextIp(),
    ).expect(200);
    await login(
      { email: userEmail, password: `${PASSWORD} typo` },
      nextIp(),
    ).expect(401);
    const token = sessionToken(res);

    for (const secret of [token, PASSWORD]) {
      // Each row is turned into text and searched, so no column is missed.
      const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`
        SELECT (
          (SELECT count(*) FROM sessions s WHERE strpos(s::text, ${secret}) > 0) +
          (SELECT count(*) FROM audit_events a WHERE strpos(a::text, ${secret}) > 0) +
          (SELECT count(*) FROM login_attempts l WHERE strpos(l::text, ${secret}) > 0)
        )::int AS n`;
      expect(n).toBe(0);
    }
  });

  it('trims and lowercases the email', async () => {
    await login(
      { email: `  ${userEmail.toUpperCase()} `, password: PASSWORD },
      nextIp(),
    ).expect(200);
  });

  it('returns the same 401 for unknown email, wrong password and disabled account', async () => {
    const unknown = await login(
      { email: ghostEmail('401'), password: PASSWORD },
      nextIp(),
    );
    const wrong = await login(
      { email: userEmail, password: 'wrong password' },
      nextIp(),
    );
    const disabled = await login(
      { email: disabledEmail, password: PASSWORD },
      nextIp(),
    );

    const expected = {
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect.',
      },
    };
    for (const res of [unknown, wrong, disabled]) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual(expected);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('writes login.failed (anonymous, target the typed email) and login.succeeded audit events', async () => {
    const typed = ghostEmail('audit');
    await login({ email: typed, password: 'nope' }, nextIp()).expect(401);
    const failed = await prisma.auditEvent.findFirstOrThrow({
      where: { action: 'login.failed', targetType: 'email', targetId: typed },
    });
    expect(failed.actorType).toBe('anonymous');
    expect(failed.actorId).toBeNull();

    const res = await login(
      { email: userEmail, password: PASSWORD },
      nextIp(),
    ).expect(200);
    const session = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(sessionToken(res)) },
    });
    const succeeded = await prisma.auditEvent.findFirstOrThrow({
      where: {
        action: 'login.succeeded',
        actorId: userId,
        metadata: { path: ['sessionId'], equals: session.id },
      },
    });
    expect(succeeded).toMatchObject({
      actorType: 'user',
      targetType: 'user',
      targetId: userId,
    });
    expect(succeeded.metadata).toMatchObject({ method: 'password' });
  });

  describe('validation', () => {
    it.each([
      [
        'an unknown field',
        { email: 'a@b.test', password: 'x', remember: true },
        /remember/,
      ],
      ['an empty password', { email: 'a@b.test', password: '' }, /password/],
      [
        'a password over 200 characters',
        { email: 'a@b.test', password: 'x'.repeat(201) },
        /password/,
      ],
      ['a missing email', { password: 'x' }, /email/],
      [
        'an email that is not an email',
        { email: 'not-an-email', password: 'x' },
        /email/,
      ],
    ])('rejects %s with 400', async (_name, body, field) => {
      const res = await login(body, nextIp()).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.message).toMatch(field);
    });

    it('accepts a 200-character password (and rejects it as wrong)', async () => {
      await login(
        { email: userEmail, password: 'x'.repeat(200) },
        nextIp(),
      ).expect(401);
    });

    it('never echoes the password in a validation error', async () => {
      const secret = `leak-check-${run}`;
      const res = await login(
        { email: 'not-an-email', password: secret, extra: 1 },
        nextIp(),
      ).expect(400);
      expect(JSON.stringify(res.body)).not.toContain(secret);
    });
  });

  describe('lockout', () => {
    const tooMany = {
      error: {
        code: 'TOO_MANY_ATTEMPTS',
        message: 'Too many failed sign-in attempts. Try again in 15 minutes.',
      },
    };

    it('blocks the 6th attempt for the same email and IP, even with the right password', async () => {
      const ip = nextIp();
      await failTimes(5, userEmail, ip);
      const res = await login(
        { email: userEmail, password: PASSWORD },
        ip,
      ).expect(429);
      expect(res.body).toEqual(tooMany);
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('blocks an email that has no account the same way', async () => {
      const ip = nextIp();
      const email = ghostEmail('lockout');
      await failTimes(5, email, ip);
      const res = await login({ email, password: 'anything' }, ip).expect(429);
      expect(res.body).toEqual(tooMany);
    });

    it('does not record blocked attempts, so they cannot extend the lockout', async () => {
      const ip = nextIp();
      const email = ghostEmail('extend');
      await failTimes(5, email, ip);
      await login({ email, password: 'x' }, ip).expect(429);
      await login({ email, password: 'x' }, ip).expect(429);
      expect(await prisma.loginAttempt.count({ where: { email, ip } })).toBe(5);
      const blocked = await prisma.auditEvent.count({
        where: {
          action: 'login.failed',
          targetId: email,
          metadata: { path: ['reason'], equals: 'rate_limited' },
        },
      });
      expect(blocked).toBe(2);
    });

    it('counts per IP: the same email from another IP is not blocked', async () => {
      await failTimes(5, userEmail, nextIp());
      await login({ email: userEmail, password: PASSWORD }, nextIp()).expect(
        200,
      );
    });

    it('resets the email + IP count after a successful login', async () => {
      const ip = nextIp();
      await failTimes(4, userEmail, ip);
      await login({ email: userEmail, password: PASSWORD }, ip).expect(200);
      await failTimes(4, userEmail, ip);
      await login({ email: userEmail, password: PASSWORD }, ip).expect(200);
    });

    it(
      'blocks an IP after 50 failures across different emails',
      { timeout: 60_000 },
      async () => {
        const ip = nextIp();
        for (let i = 0; i < 50; i++) {
          await login(
            { email: ghostEmail(`spray${i}`), password: 'x' },
            ip,
          ).expect(401);
        }
        await login({ email: userEmail, password: PASSWORD }, ip).expect(429);
      },
    );

    it('uses the proxy-added address, so a client cannot dodge it by faking X-Forwarded-For', async () => {
      const realIp = nextIp();
      const email = ghostEmail('spoof');
      for (let i = 0; i < 5; i++) {
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `203.0.113.${i}, ${realIp}`) // client-supplied entry, then the proxy's
          .send({ email, password: 'x' })
          .expect(401);
      }
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `198.51.100.7, ${realIp}`)
        .send({ email, password: 'x' })
        .expect(429);
    });
  });
});

describe('secrets in logs', () => {
  it('does not log or echo a password sent in malformed JSON or a failed login', async () => {
    const loud = await createTestApp({}, { logs: true });
    const secret = `log-leak-${run}`;
    const output: string[] = [];
    const capture = (stream: NodeJS.WriteStream) =>
      vi
        .spyOn(stream, 'write')
        .mockImplementation((chunk: string | Uint8Array) => {
          output.push(chunk.toString());
          return true;
        });
    const spies = [capture(process.stdout), capture(process.stderr)];
    try {
      const bad = await request(loud.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .set('X-Forwarded-For', nextIp())
        .send(`{"email":"${userEmail}","password":"${secret}"`) // missing closing brace
        .expect(400);
      expect(bad.body).toEqual({
        error: {
          code: 'INVALID_JSON',
          message: 'The request body is not valid JSON.',
        },
      });
      expect(JSON.stringify(bad.body)).not.toContain(secret);

      await request(loud.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', nextIp())
        .send({ email: userEmail, password: secret })
        .expect(401);
    } finally {
      spies.forEach((s) => s.mockRestore());
      await loud.close();
    }
    expect(output.join('')).not.toContain(secret);
  });
});

describe('POST /api/v1/auth/demo-login', () => {
  it.each([
    ['unset', undefined],
    ['false', 'false'],
    ['anything but "true"', 'TRUE'],
  ])('returns 404 when DEMO_MODE is %s', async (_name, value) => {
    const demoApp = await createTestApp({ DEMO_MODE: value });
    try {
      const res = await request(demoApp.getHttpServer())
        .post('/api/v1/auth/demo-login')
        .send({ persona: 'priya' })
        .expect(404);
      expect(res.body).toEqual({
        error: { code: 'NOT_FOUND', message: 'Not found.' },
      });
      expect(res.headers['set-cookie']).toBeUndefined();
    } finally {
      await demoApp.close();
    }
  });

  describe('with DEMO_MODE=true', () => {
    let demoApp: INestApplication;
    beforeAll(async () => {
      demoApp = await createTestApp({ DEMO_MODE: 'true' });
    });
    afterAll(async () => {
      await demoApp.close();
    });

    it('signs in as the persona and audits it as a demo login', async () => {
      const res = await request(demoApp.getHttpServer())
        .post('/api/v1/auth/demo-login')
        .send({ persona: 'priya' })
        .expect(200);
      expect(res.body.user.email).toBe('priya@acme.test');

      const session = await prisma.session.findUniqueOrThrow({
        where: { tokenHash: hashSessionToken(sessionToken(res)) },
        include: { user: true },
      });
      expect(session.user.email).toBe('priya@acme.test');
      const event = await prisma.auditEvent.findFirstOrThrow({
        where: {
          action: 'login.succeeded',
          metadata: { path: ['sessionId'], equals: session.id },
        },
      });
      expect(event.metadata).toMatchObject({
        method: 'demo',
        persona: 'priya',
      });
      await prisma.session.delete({ where: { id: session.id } });
    });

    it('rejects an unknown persona with 400', async () => {
      await request(demoApp.getHttpServer())
        .post('/api/v1/auth/demo-login')
        .send({ persona: 'mallory' })
        .expect(400);
    });
  });
});

describe('without a session', () => {
  it('GET /auth/me returns 401', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .expect(401);
    expect(res.body).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
    });
  });

  it('POST /auth/logout returns 401', async () => {
    await request(app.getHttpServer()).post('/api/v1/auth/logout').expect(401);
  });
});

// These need the maintainer's SessionGuard and fail until it is written.
describe('SessionGuard (written by the maintainer)', () => {
  async function signIn() {
    const res = await login(
      { email: userEmail, password: PASSWORD },
      nextIp(),
    ).expect(200);
    return sessionToken(res);
  }
  const me = (token: string) =>
    request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `sid=${token}`);

  it('GET /auth/me returns the user, roles and permissions', async () => {
    const res = await me(await signIn()).expect(200);
    expect(res.body).toEqual({
      id: userId,
      name: 'Test active',
      email: userEmail,
      roles: ['requester'],
      permissions: [
        'catalog:read',
        'grant:read_own',
        'request:create',
        'request:read_own',
      ],
    });
  });

  it('after logout, the old cookie no longer works', async () => {
    const token = await signIn();
    await me(token).expect(200);

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', `sid=${token}`)
      .expect(204);
    const cleared = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .find((c) => c.startsWith('sid=;'));
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);

    const session = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(token) },
    });
    expect(session.revokedAt).not.toBeNull();
    await prisma.auditEvent.findFirstOrThrow({
      where: {
        action: 'session.revoked',
        actorId: userId,
        targetType: 'session',
        targetId: session.id,
      },
    });

    await me(token).expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', `sid=${token}`)
      .expect(401);
  });

  it('rejects an expired session', async () => {
    const token = `expired-${randomUUID()}`;
    await prisma.session.create({
      data: {
        userId,
        tokenHash: hashSessionToken(token),
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    await me(token).expect(401);
  });

  it('rejects a session of a disabled user', async () => {
    const token = await signIn();
    await prisma.user.update({
      where: { id: userId },
      data: { status: 'disabled' },
    });
    try {
      await me(token).expect(401);
    } finally {
      await prisma.user.update({
        where: { id: userId },
        data: { status: 'active' },
      });
    }
  });

  it('rejects an unknown token', async () => {
    await me(`unknown-${randomUUID()}`).expect(401);
  });
});
