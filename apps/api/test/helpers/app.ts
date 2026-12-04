import 'dotenv/config';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { loadEnv } from '../../src/config/env.js';

/**
 * Starts the app the way main.ts does. Tests run behind one trusted proxy
 * (TRUST_PROXY=1), so each test can choose its client IP with X-Forwarded-For
 * and lockout counters don't build up across runs from 127.0.0.1.
 */
export async function createTestApp(
  overrides: Record<string, string | undefined> = {},
  { logs = false }: { logs?: boolean } = {},
) {
  const env = loadEnv({
    ...process.env,
    DEMO_MODE: undefined,
    TRUST_PROXY: '1',
    ...overrides,
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(env)],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    ...(logs ? {} : { logger: false }),
  });
  configureApp(app, env);
  await app.init();
  return app;
}
