import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

/**
 * Paths that never fall back to index.html. Case-insensitive, like Express
 * routes: /API/v1/nope must be a JSON 404 too. /assets is here because a
 * missing script must be a 404: HTML with a 200 would hide the real problem
 * from a tab that is still running the previous build.
 */
const NO_FALLBACK = /^\/(api|healthz|assets)(\/|$)/i;

/**
 * Serves the built React app (apps/web/dist) from the API's own origin.
 * These files are public on purpose: they hold no data and no secrets. They
 * are middleware, not routes, so the guards never see them; every /api route
 * is still guarded.
 */
export function serveWeb(app: NestExpressApplication, webDist: string): void {
  const logger = new Logger('ServeWeb');
  if (!existsSync(join(webDist, 'index.html'))) {
    logger.log(`No web build in ${webDist}: serving the API only`);
    return;
  }

  // Vite puts a content hash in these names, so a URL never changes content.
  app.useStaticAssets(join(webDist, 'assets'), {
    prefix: '/assets',
    index: false,
    redirect: false,
    immutable: true,
    maxAge: '1y',
  });
  // Everything else keeps its name between builds: always revalidate.
  app.useStaticAssets(webDist, {
    index: false,
    redirect: false,
    setHeaders: (res: Response) => {
      res.setHeader('Cache-Control', 'no-cache');
    },
  });
  // SPA fallback: /approvals/<id> is a page React Router knows, not a file.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (!isRead || NO_FALLBACK.test(req.path)) return next();
    res.sendFile('index.html', {
      root: webDist,
      headers: { 'Cache-Control': 'no-cache' },
    });
  });
  logger.log(`Serving the web app from ${webDist}`);
}
