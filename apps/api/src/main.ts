import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { loadEnv, type Env } from './config/env.js';

// Local development reads apps/api/.env. Real environment variables win, and
// there is no .env file in a deployed container.
try {
  process.loadEnvFile();
} catch {
  // no .env file
}

let env: Env;
try {
  env = loadEnv();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const app = await NestFactory.create<NestExpressApplication>(
  AppModule.forRoot(env),
  { bodyParser: false },
);
// Relative to this file (apps/api/dist/main.js), not the working directory.
configureApp(app, env, {
  webDist: join(import.meta.dirname, '../../web/dist'),
});
await app.listen(process.env.PORT ?? 4000);
