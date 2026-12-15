export const DEFAULT_AFTER_LOGIN = '/requests';

/**
 * The path to go to after signing in: `next` if it is a path inside this app,
 * otherwise /requests. `next` comes from the URL, so anyone can craft it
 * (/login?next=https://evil.example): without these checks the login page
 * would be an open redirect.
 */
export function safeNext(next: string | null | undefined): string {
  // Missing or empty: nowhere to return to.
  if (!next) return DEFAULT_AFTER_LOGIN;

  // Blocks absolute URLs (https://evil.example) and script URLs
  // (javascript:alert(1)): an internal path always starts with "/".
  if (!next.startsWith('/')) return DEFAULT_AFTER_LOGIN;

  // Blocks protocol-relative URLs: "//evil.example" means "evil.example over
  // the current scheme".
  if (next.startsWith('//')) return DEFAULT_AFTER_LOGIN;

  // Blocks "/\evil.example" and any other backslash: browsers treat "\" as "/"
  // in URLs, so "/\evil.example" becomes "//evil.example".
  if (next.includes('\\')) return DEFAULT_AFTER_LOGIN;

  // Blocks control characters and whitespace (tab, newline, NUL, DEL…):
  // browsers strip tabs and newlines from URLs, so "/\t/evil.example" becomes
  // "//evil.example" after the checks above have passed.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000- \u007f]/.test(next)) return DEFAULT_AFTER_LOGIN;

  // Blocks redirect loops and nested ?next chains (/login?next=/login?next=…).
  if (next === '/login' || /^\/login[/?#]/.test(next)) return DEFAULT_AFTER_LOGIN;

  // Final check with the browser's own parser: whatever survived must still
  // resolve to this origin.
  const base = 'http://app.invalid';
  try {
    if (new URL(next, base).origin !== base) return DEFAULT_AFTER_LOGIN;
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }

  return next;
}
