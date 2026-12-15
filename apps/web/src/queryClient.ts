import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

export const ME_KEY = ['me'] as const;

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {
      /**
       * The mutation handles a 401 itself (logout), so the global handler
       * leaves ['me'] alone.
       */
      handlesUnauthenticated?: boolean;
    };
  }
}

/** A 401 UNAUTHENTICATED: the session is gone (expired, revoked or deleted). */
export function isSessionGone(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 401 &&
    error.code === 'UNAUTHENTICATED'
  );
}

/** 4xx answers won't change on retry; 5xx and network failures might. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500)
    return false;
  return failureCount < 2;
}

/**
 * One owner for the redirect to /login: RequireAuth, which watches ['me'].
 * When any OTHER query or mutation finds the session gone, this handler never
 * navigates. It only resets ['me'], which refetches it; that 401 reaches
 * RequireAuth, which redirects once, with ?next set to the page the user was
 * on. A 401 on ['me'] itself is left to RequireAuth directly.
 */
export function createQueryClient(): QueryClient {
  // Assigned below; the caches' callbacks only run once it exists.
  let client: QueryClient;
  const sessionGone = () => {
    void client.resetQueries({ queryKey: ME_KEY });
  };

  client = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        const isMe = query.queryKey[0] === ME_KEY[0];
        if (!isMe && isSessionGone(error)) sessionGone();
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _vars, _ctx, mutation) => {
        if (mutation.meta?.handlesUnauthenticated) return;
        if (isSessionGone(error)) sessionGone();
      },
    }),
    defaultOptions: {
      queries: { retry: shouldRetry },
      mutations: { retry: false },
    },
  });
  return client;
}
