// NestJS serves the built React app (slice 10). Uses a small fake build in a
// temporary folder, so it doesn't need apps/web to be built.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './helpers/app.js';

const HTML = '<!doctype html><title>fake build</title>';
const NOT_FOUND = { error: { code: 'NOT_FOUND', message: 'Not found.' } };
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

let webDist: string;
let app: INestApplication;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  webDist = mkdtempSync(join(tmpdir(), 'web-dist-'));
  mkdirSync(join(webDist, 'assets'));
  writeFileSync(join(webDist, 'index.html'), HTML);
  writeFileSync(join(webDist, 'robots.txt'), 'User-agent: *');
  writeFileSync(join(webDist, 'assets', 'index-abc123.js'), 'let a = 1;');
  app = await createTestApp({}, { webDist });
});

afterAll(async () => {
  await app.close();
  rmSync(webDist, { recursive: true, force: true });
});

describe('pages', () => {
  it.each([
    '/',
    '/index.html',
    '/login',
    '/admin/audit?range=30d',
    '/approvals/3f2a8c1e-0000-4000-8000-000000000000',
    '/apiary', // starts with "api" but isn't under /api/
  ])('GET %s returns index.html, never cached blindly', async (path) => {
    const res = await http().get(path).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.text).toBe(HTML);
  });

  it('answers HEAD like GET', async () => {
    const res = await http().head('/login').expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
  });

  it('only falls back for reads: POST to a page is a JSON 404', async () => {
    await http().post('/login').expect(404).expect(NOT_FOUND);
  });
});

describe('files', () => {
  it('caches hashed files for a year, immutable', async () => {
    const res = await http().get('/assets/index-abc123.js').expect(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.headers['cache-control']).toBe(
      'public, max-age=31536000, immutable',
    );
  });

  it('revalidates files without a hash in their name', async () => {
    const res = await http().get('/robots.txt').expect(200);
    expect(res.text).toBe('User-agent: *');
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it.each(['/assets/index-old.js', '/assets/', '/assets'])(
    'GET %s is a 404, not index.html',
    async (path) => {
      const res = await http().get(path).expect(404).expect(NOT_FOUND);
      expect(res.headers['cache-control'] ?? '').not.toContain('immutable');
    },
  );

  it('never serves a file outside the folder', async () => {
    const res = await http().get('/..%2f..%2fpackage.json');
    expect(res.text).not.toContain('"dependencies"');
  });
});

describe('the API is untouched', () => {
  it.each(['/api', '/api/', '/api/v1/nope', '/API/v1/nope', '/healthz/nope'])(
    'GET %s is a JSON 404, never index.html',
    async (path) => {
      await http().get(path).expect(404).expect(NOT_FOUND);
    },
  );

  it('still answers /healthz', async () => {
    await http().get('/healthz').expect(200).expect({ status: 'ok' });
  });

  it.each(['/api/v1/auth/me', '/api/v1/admin/audit-events'])(
    'GET %s without a session is still 401',
    async (path) => {
      const res = await http().get(path).expect(401);
      expect(res.body).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    },
  );
});

describe('security headers', () => {
  const check = (headers: Record<string, string>) => {
    const csp = headers['content-security-policy'].split(';');
    expect(csp.map((d) => d.trim()).sort()).toEqual([...CSP].sort());
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['strict-transport-security']).toBeDefined();
    expect(headers['x-powered-by']).toBeUndefined();
  };

  it.each(['/', '/assets/index-abc123.js', '/healthz', '/api/v1/nope'])(
    'are on GET %s',
    async (path) => {
      check((await http().get(path)).headers);
    },
  );

  it('are on a body-parser error', async () => {
    const res = await http()
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400);
    check(res.headers);
  });
});

it('starts without a web build and serves the API only', async () => {
  const apiOnly = await createTestApp(
    {},
    { webDist: join(webDist, 'not-built') },
  );
  try {
    await request(apiOnly.getHttpServer())
      .get('/')
      .expect(404)
      .expect(NOT_FOUND);
    await request(apiOnly.getHttpServer()).get('/healthz').expect(200);
  } finally {
    await apiOnly.close();
  }
});
