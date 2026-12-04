import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './helpers/app.js';

describe('Health (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /healthz returns ok, outside the /api/v1 prefix', async () => {
    await request(app.getHttpServer())
      .get('/healthz')
      .expect(200)
      .expect({ status: 'ok' });
    await request(app.getHttpServer()).get('/api/v1/healthz').expect(404);
  });

  it('unknown routes return 404 in the API error shape', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/nope')
      .expect(404)
      .expect({ error: { code: 'NOT_FOUND', message: 'Not found.' } });
  });
});
