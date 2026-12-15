import { MutationObserver, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { createQueryClient, ME_KEY, shouldRetry } from './queryClient';

vi.mock('./api', () => import('./test/fakeApi'));

const unauthenticated = () => new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');

describe('shouldRetry', () => {
  it.each([400, 401, 403, 404, 409, 422, 429])('never retries %i', (status) => {
    expect(shouldRetry(0, new ApiError(status, 'X', 'x'))).toBe(false);
  });

  it.each([500, 502, 503])('retries %i up to twice', (status) => {
    const error = new ApiError(status, 'X', 'x');
    expect(shouldRetry(0, error)).toBe(true);
    expect(shouldRetry(1, error)).toBe(true);
    expect(shouldRetry(2, error)).toBe(false);
  });

  it('retries network failures', () => {
    expect(shouldRetry(0, new ApiError(0, 'NETWORK_ERROR', 'x'))).toBe(true);
  });
});

/** A client with ['me'] signed in and watched, as RequireAuth watches it. */
function signedInClient() {
  const client = createQueryClient();
  const me = vi.fn().mockResolvedValue({ id: 'u1' });
  client.setQueryData(ME_KEY, { id: 'u1' });
  const observer = new QueryObserver(client, { queryKey: ME_KEY, queryFn: me, staleTime: Infinity });
  const unsubscribe = observer.subscribe(() => {});
  return { client, me, unsubscribe };
}

describe('session gone (401 UNAUTHENTICATED)', () => {
  it('a query 401 resets and refetches ["me"]', async () => {
    const { client, me, unsubscribe } = signedInClient();
    await client
      .fetchQuery({ queryKey: ['requests'], queryFn: () => Promise.reject(unauthenticated()) })
      .catch(() => {});
    await vi.waitFor(() => expect(me).toHaveBeenCalledTimes(1));
    unsubscribe();
  });

  it('a mutation 401 resets ["me"]', async () => {
    const { client, me, unsubscribe } = signedInClient();
    const m = new MutationObserver(client, {
      mutationFn: () => Promise.reject(unauthenticated()),
    });
    await m.mutate().catch(() => {});
    await vi.waitFor(() => expect(me).toHaveBeenCalledTimes(1));
    unsubscribe();
  });

  it('a mutation that handles 401 itself (logout) leaves ["me"] alone', async () => {
    const { client, me, unsubscribe } = signedInClient();
    const m = new MutationObserver(client, {
      mutationFn: () => Promise.reject(unauthenticated()),
      meta: { handlesUnauthenticated: true },
    });
    await m.mutate().catch(() => {});
    await new Promise((r) => setTimeout(r, 20));
    expect(me).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('a wrong password (401 INVALID_CREDENTIALS) is not a lost session', async () => {
    const { client, me, unsubscribe } = signedInClient();
    const m = new MutationObserver(client, {
      mutationFn: () =>
        Promise.reject(new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')),
    });
    await m.mutate().catch(() => {});
    await new Promise((r) => setTimeout(r, 20));
    expect(me).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('a 403 is not a lost session', async () => {
    const { client, me, unsubscribe } = signedInClient();
    await client
      .fetchQuery({
        queryKey: ['audit'],
        queryFn: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'x')),
      })
      .catch(() => {});
    await new Promise((r) => setTimeout(r, 20));
    expect(me).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('a 401 on ["me"] itself does not refetch it (no loop)', async () => {
    const client = createQueryClient();
    const me = vi.fn().mockRejectedValue(unauthenticated());
    const observer = new QueryObserver(client, { queryKey: ME_KEY, queryFn: me });
    const unsubscribe = observer.subscribe(() => {});
    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(me).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
