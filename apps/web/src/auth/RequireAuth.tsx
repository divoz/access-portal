// STUB. The maintainer writes this file by hand (CLAUDE.md, slice 7 decision 8).
// Contract (tests in RequireAuth.test.tsx):
// - reads the signed-in user with useMe() (query key ['me']), nothing else
// - while ['me'] has no data yet: <Loading />
// - ['me'] is 200: renders children
// - ['me'] fails with 401: <Navigate replace to={`/login?next=${encodeURIComponent(pathname + search)}`} />
//   This is the ONLY place that redirects to /login on a lost session
//   (see queryClient.ts).
// - any other error: <ErrorState error={error} />
import type { ReactNode } from 'react';

export function RequireAuth({ children }: { children: ReactNode }): ReactNode {
  void children;
  throw new Error('TODO: maintainer writes this');
}
