import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { ApiErrorFilter } from './common/api-error.filter.js';
import type { Env } from './config/env.js';
import { securityHeaders } from './security-headers.js';
import { serveWeb } from './static/serve-web.js';

export interface AppSetupOptions {
  /** Folder of the built React app. Left out, only the API is served. */
  webDist?: string;
}

/** Everything Nest answers itself: the prefixed API and the health check. */
const NEST_PATHS = /^\/(api\/v1(\/|$)|healthz\/?$)/i;

/**
 * Settings shared by main.ts and the tests, so tests run the real setup.
 * The app must be created with `{ bodyParser: false }`: the JSON parser is
 * registered here, followed by its own error handler (see below).
 */
export function configureApp(
  app: NestExpressApplication,
  env: Env,
  { webDist }: AppSetupOptions = {},
): void {
  // First, so files, body-parser errors and 404s carry the headers too.
  app.use(securityHeaders());
  // Hop count, never `true` (see config/env.ts).
  app.set('trust proxy', env.TRUST_PROXY);
  app.setGlobalPrefix('api/v1', { exclude: ['healthz'] });

  // Before the body parser and cookies: static files need neither.
  if (webDist !== undefined) serveWeb(app, webDist);
  // Nest's JSON 404 only covers the global prefix; without this, Express would
  // answer /api/nope or a missing asset with its own HTML page.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (NEST_PATHS.test(req.path)) return next();
    res
      .status(404)
      .json({ error: { code: 'NOT_FOUND', message: 'Not found.' } });
  });

  app.useBodyParser('json', { limit: '100kb' });
  // Body-parser errors happen before Nest's exception filters run. Without this
  // handler Express answers them itself and logs the error, and a JSON syntax
  // error message quotes part of the body: a typed password would end up in
  // logs and in the response. Answer with a fixed message instead.
  app.use(
    (
      err: { status?: number; type?: string },
      _req: Request,
      res: Response,
      next: NextFunction,
    ) => {
      if (typeof err?.type !== 'string' || typeof err.status !== 'number')
        return next(err);
      const tooLarge = err.status === 413;
      res.status(tooLarge ? 413 : 400).json({
        error: tooLarge
          ? {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'The request body is too large.',
            }
          : {
              code: 'INVALID_JSON',
              message: 'The request body is not valid JSON.',
            },
      });
    },
  );

  app.use(cookieParser());
  app.useGlobalFilters(new ApiErrorFilter());
}
