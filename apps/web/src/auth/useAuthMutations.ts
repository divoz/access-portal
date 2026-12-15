import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { api } from '../api';
import { ME_KEY } from '../queryClient';
import type { DemoPersona, LoginResponse } from '../types';

/**
 * After a successful sign-in: drop every cached answer except ['me'] (they may
 * belong to a previous user whose session expired without a logout), then
 * refetch ['me']. The login page redirects once ['me'] has data, so there is
 * one place that decides where to go.
 */
async function signedIn(queryClient: QueryClient) {
  queryClient.removeQueries({
    predicate: (q) => q.queryKey[0] !== ME_KEY[0],
  });
  await queryClient.resetQueries({ queryKey: ME_KEY });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api<LoginResponse>('/auth/login', { method: 'POST', body }),
    onSuccess: () => signedIn(queryClient),
  });
}

export function useDemoLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (persona: DemoPersona) =>
      api<LoginResponse>('/auth/demo-login', {
        method: 'POST',
        body: { persona },
      }),
    onSuccess: () => signedIn(queryClient),
  });
}

/**
 * Sign out, then forget everything cached, so the next person on this browser
 * never sees the previous user's data, then go to /login. Clears and redirects
 * even if the call fails: the user asked to leave.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    meta: { handlesUnauthenticated: true },
    onSettled: async () => {
      await queryClient.cancelQueries();
      queryClient.clear();
      await navigate('/login', { replace: true });
    },
  });
}
