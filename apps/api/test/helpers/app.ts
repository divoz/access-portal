import 'dotenv/config';
import type { Type } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { loadEnv } from '../../src/config/env.js';

export interface TestAppOptions {
  /** Let Nest log (off by default to keep test output readable). */
  logs?: boolean;
  /** Test-only controllers, e.g. TestRoutesController. Never in the real app. */
  extraControllers?: Type[];
  /**
   * Folder served as the web app. Off by default, so results don't depend on
   * whether apps/web has been built on this machine.
   */
  webDist?: string;
  /** Change providers before the app is built, e.g. to make a service fail. */
  customize?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
}

/**
 * Starts the app the way main.ts does. Tests run behind one trusted proxy
 * (TRUST_PROXY=1), so each test can choose its client IP with X-Forwarded-For
 * and lockout counters don't build up across runs from 127.0.0.1.
 */
export async function createTestApp(
  overrides: Record<string, string | undefined> = {},
  {
    logs = false,
    extraControllers = [],
    webDist,
    customize,
  }: TestAppOptions = {},
) {
  const env = loadEnv({
    ...process.env,
    DEMO_MODE: undefined,
    TRUST_PROXY: '1',
    // Tests call ExpiryJob.runOnce themselves, scoped to their own grants.
    EXPIRY_JOB_ENABLED: 'false',
    ...overrides,
  });
  let builder = Test.createTestingModule({
    imports: [AppModule.forRoot(env)],
    controllers: extraControllers,
  });
  if (customize) builder = customize(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    ...(logs ? {} : { logger: false }),
  });
  configureApp(app, env, { webDist });
  await app.init();
  return app;
}
