import helmet from 'helmet';

/**
 * Security headers on every response: pages, files, API answers and errors.
 *
 * The CSP is spelled out in full (useDefaults: false). Helmet's defaults would
 * allow inline styles and add upgrade-insecure-requests, which can break
 * plain http on localhost. The built app needs no inline script or style; the
 * Vite dev server sends its own HTML, so this policy doesn't apply there.
 */
export function securityHeaders() {
  return helmet({
    // For old browsers; the same rule as frame-ancestors below.
    xFrameOptions: { action: 'deny' },
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        // default-src doesn't cover these three.
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  });
}
