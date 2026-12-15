import { describe, expect, it } from 'vitest';
import { safeNext } from './safeNext';

describe('safeNext', () => {
  it.each(['/requests', '/approvals', '/requests/new', '/a?b=1#c', '/admin/audit?x=%2F%2Fevil'])(
    'keeps the internal path %s',
    (next) => expect(safeNext(next)).toBe(next),
  );

  it.each([
    ['missing', null],
    ['undefined', undefined],
    ['empty', ''],
    ['protocol-relative', '//evil.com'],
    ['protocol-relative with path', '//evil.com/requests'],
    ['backslash after slash', '/\\evil.com'],
    ['backslash later', '/requests\\..\\\\evil.com'],
    ['tab between slashes', '/\t/evil.com'],
    ['newline between slashes', '/\n/evil.com'],
    ['carriage return', '/\r/evil.com'],
    ['NUL', '/\u0000/evil.com'],
    ['leading space', ' /requests'],
    ['absolute https', 'https://evil.com'],
    ['absolute http', 'http://evil.com/requests'],
    ['javascript URL', 'javascript:alert(1)'],
    ['data URL', 'data:text/html,hi'],
    ['relative path', 'requests'],
    ['the login page', '/login'],
    ['the login page with next', '/login?next=//evil.com'],
    ['the login page with a hash', '/login#x'],
  ])('falls back to /requests for %s', (_name, next) => {
    expect(safeNext(next)).toBe('/requests');
  });

  it('allows paths that only start with "login"', () => {
    expect(safeNext('/loginhelp')).toBe('/loginhelp');
  });
});
