import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { ApiErrorFilter } from './common/api-error.filter.js';
import type { Env } from './config/env.js';

/**
 * Settings shared by main.ts and the tests, so tests run the real setup.
 * The app must be created with `{ bodyParser: false }`: the JSON parser is
 * registered here, followed by its own error handler (see below).
 */
export function configureApp(app: NestExpressApplication, env: Env): void {
  // Hop count, never `true` (see config/env.ts).
  app.set('trust proxy', env.TRUST_PROXY);
  app.setGlobalPrefix('api/v1', { exclude: ['healthz'] });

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
