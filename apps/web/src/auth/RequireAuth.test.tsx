// Contract for RequireAuth.tsx, which the maintainer writes (slice 7,
// decisions 2 and 4). Uses the real api.ts with a mocked fetch, so these tests
// fail until both stubs are replaced.
import { useQuery } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createQueryClient, ME_KEY } from '../queryClient';
import { LocationProbe, renderRoutes } from '../test/render';
import { RequireAuth } from './RequireAuth';

const ME = { id: 'u1', name: 'Priya Shah', email: 'priya@acme.test', roles: ['requester'], permissions: ['request:read_own'] };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const unauthenticated = () => json(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });

/** Answers fetch by URL path, one answer per call, the last one repeating. */
function stubFetch(answers: Record<string, (() => Response | Promise<Response>)[]>) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      calls.push(url);
      const list = answers[url];
      if (!list) return Promise.reject(new Error(`unexpected fetch ${url}`));
      const next = list.length > 1 ? list.shift()! : list[0];
      return Promise.resolve(next());
    }),
  );
  return calls;
}

function open(at: string, page = <p>secret page</p>) {
  const client = createQueryClient();
  client.setQueryDefaults(ME_KEY, { retry: false });
  return renderRoutes(
    [
      { path: '/login', element: <LocationProbe /> },
      { path: '*', element: <RequireAuth>{page}</RequireAuth> },
    ],
    { at, client },
  );
}

describe('RequireAuth', () => {
  it('shows loading while ["me"] is on its way, never the page', () => {
    stubFetch({ '/api/v1/auth/me': [() => new Promise<Response>(() => {})] });
    open('/requests');
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByText('secret page')).not.toBeInTheDocument();
  });

  it('signed in (200): renders the page', async () => {
    stubFetch({ '/api/v1/auth/me': [() => json(200, ME)] });
    open('/requests');
    expect(await screen.findByText('secret page')).toBeInTheDocument();
  });

  it('signed out (401): goes to /login with ?next = the page, path and query', async () => {
    stubFetch({ '/api/v1/auth/me': [unauthenticated] });
    open('/approvals?tab=mine');
    expect(await screen.findByTestId('location')).toHaveTextContent(
      /^\/login\?next=%2Fapprovals%3Ftab%3Dmine$/,
    );
    expect(screen.queryByText('secret page')).not.toBeInTheDocument();
  });

  it('server error (500): "Something went wrong", not the login page', async () => {
    stubFetch({ '/api/v1/auth/me': [() => json(500, { error: { code: 'INTERNAL_ERROR', message: 'x' } })] });
    open('/requests');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.queryByTestId('location')).not.toBeInTheDocument();
  });

  it('network failure: "Something went wrong"', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    open('/requests');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('session lost mid-page: one redirect, with one ?next', async () => {
    // ['me'] succeeds, then the page's own query finds the session gone
    // (deleted or expired). The global handler resets ['me'], whose 401 makes
    // RequireAuth redirect.
    function RequestsPage() {
      const q = useQuery({ queryKey: ['requests'], queryFn: () => api('/requests') });
      return <p>{q.isError ? 'page failed' : 'secret page'}</p>;
    }
    const calls = stubFetch({
      '/api/v1/auth/me': [() => json(200, ME), unauthenticated],
      '/api/v1/requests': [unauthenticated],
    });
    const { router } = open('/requests', <RequestsPage />);
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/login\?next=%2Frequests$/);
    expect(router.state.location.search).toBe('?next=%2Frequests');
    expect(calls.filter((u) => u === '/api/v1/auth/me')).toHaveLength(2);
  });
});
