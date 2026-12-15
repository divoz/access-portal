import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { ME_KEY } from '../queryClient';
import type { Me } from '../types';

/**
 * Who is signed in. The only source of truth: the browser stores nothing about
 * the session. 200 = signed in; 401 = signed out.
 */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: ({ signal }) => api<Me>('/auth/me', { signal }),
  });
}
