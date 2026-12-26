// Contract for api.ts, which the maintainer writes (slice 7, decision 3).
// These tests fail until the stub is replaced.
import { describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** The URL and init of the one fetch call. */
function call(fetchMock: ReturnType<typeof stubFetch>) {
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit | undefined];
  return { url, init: init ?? {} };
}

async function caught(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('expected the call to throw');
}

describe('api', () => {
  it('prefixes /api/v1 and keeps the URL relative (one origin)', async () => {
    const fetchMock = stubFetch(json(200, { id: 'u1' }));
    await api('/auth/me');
    const { url, init } = call(fetchMock);
    expect(url).toBe('/api/v1/auth/me');
    expect(init.method ?? 'GET').toBe('GET');
    // Never sends cookies to another origin.
    expect(init.credentials ?? 'same-origin').toBe('same-origin');
  });

  it('parses a JSON 200', async () => {
    stubFetch(json(200, { id: 'u1', name: 'Priya Shah' }));
    await expect(api('/auth/me')).resolves.toEqual({ id: 'u1', name: 'Priya Shah' });
  });

  it('sends the body as JSON with a JSON content type', async () => {
    const fetchMock = stubFetch(json(200, { user: { id: 'u1' } }));
    await api('/auth/login', { method: 'POST', body: { email: 'a@b.test', password: 'pw' } });
    const { url, init } = call(fetchMock);
    expect(url).toBe('/api/v1/auth/login');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('Content-Type')).toMatch(/^application\/json/);
    expect(JSON.parse(init.body as string)).toEqual({ email: 'a@b.test', password: 'pw' });
  });

  it('passes the abort signal through', async () => {
    const fetchMock = stubFetch(json(200, {}));
    const controller = new AbortController();
    await api('/auth/me', { signal: controller.signal });
    expect(call(fetchMock).init.signal).toBe(controller.signal);
  });

  it('204: resolves to undefined without reading a body', async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(api('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('non-2xx: throws ApiError with status, code and message from { error }', async () => {
    stubFetch(json(401, { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } }));
    const error = await caught(api('/auth/login', { method: 'POST', body: {} }));
    expect(error).toBeInstanceOf(Error);
    expect(error.status).toBe(401);
    expect(error.code).toBe('INVALID_CREDENTIALS');
    expect(error.message).toBe('Email or password is incorrect.');
  });

  // Slice 8: the duplicate-request 409 carries the existing request in details.
  // Read with toHaveProperty / Reflect.get so this compiles before ApiError has
  // the field; it fails until the maintainer adds details to api.ts.
  it('non-2xx: keeps error.details when the server sends it', async () => {
    stubFetch(
      json(409, {
        error: {
          code: 'DUPLICATE_PENDING_REQUEST',
          message: 'You already have a pending request for this access level.',
          details: { requestId: 'r1', number: 481 },
        },
      }),
    );
    const error = await caught(api('/requests', { method: 'POST', body: {} }));
    expect(error.code).toBe('DUPLICATE_PENDING_REQUEST');
    expect(error).toHaveProperty('details', { requestId: 'r1', number: 481 });
  });

  it('non-2xx: details is undefined when the server sends none', async () => {
    stubFetch(json(409, { error: { code: 'REQUEST_NOT_PENDING', message: 'Only a pending request can be cancelled.' } }));
    const error = await caught(api('/requests/r1/cancel', { method: 'POST' }));
    expect(Reflect.get(error, 'details')).toBeUndefined();
  });

  it('non-2xx with a non-JSON body (a proxy page): ApiError with the status and code UNKNOWN', async () => {
    stubFetch(new Response('<html>Bad Gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }));
    const error = await caught(api('/auth/me'));
    expect(error.status).toBe(502);
    expect(error.code).toBe('UNKNOWN');
  });

  it('non-2xx with JSON of the wrong shape: code UNKNOWN', async () => {
    stubFetch(json(500, { message: 'oops' }));
    const error = await caught(api('/auth/me'));
    expect(error.status).toBe(500);
    expect(error.code).toBe('UNKNOWN');
  });

  it('network failure: ApiError with status 0 and code NETWORK_ERROR', async () => {
    stubFetch(new TypeError('Failed to fetch'));
    const error = await caught(api('/auth/me'));
    expect(error.status).toBe(0);
    expect(error.code).toBe('NETWORK_ERROR');
  });
});
