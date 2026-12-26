import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '../api';
import type {
  Catalog,
  MyGrants,
  MyRequestsPage,
  RequestResponse,
  SubmitRequestBody,
} from '../types';

export const MY_REQUESTS_KEY = ['requests', 'mine'] as const;
export const MY_GRANTS_KEY = ['grants', 'mine'] as const;
export const CATALOG_KEY = ['catalog'] as const;

/** After a submit or a cancel, both lists may have changed. */
function refreshRequestsAndGrants(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ['requests'] }),
    client.invalidateQueries({ queryKey: ['grants'] }),
  ]);
}

/** GET /requests/mine, newest first, one page at a time ("Load more"). */
export function useMyRequests() {
  return useInfiniteQuery({
    queryKey: MY_REQUESTS_KEY,
    queryFn: ({ pageParam, signal }) =>
      api<MyRequestsPage>(
        pageParam === null
          ? '/requests/mine'
          : `/requests/mine?cursor=${encodeURIComponent(pageParam)}`,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** GET /grants/mine: every grant in force (not paginated). */
export function useMyGrants() {
  return useQuery({
    queryKey: MY_GRANTS_KEY,
    queryFn: ({ signal }) => api<MyGrants>('/grants/mine', { signal }),
  });
}

/** GET /catalog/systems */
export function useCatalog() {
  return useQuery({
    queryKey: CATALOG_KEY,
    queryFn: ({ signal }) => api<Catalog>('/catalog/systems', { signal }),
  });
}

/**
 * POST /requests/:id/cancel. Refetches on success and on failure too: a 409
 * means the request changed under us, so the row should show its new status.
 */
export function useCancelRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<RequestResponse>(`/requests/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
    onSettled: () => refreshRequestsAndGrants(client),
  });
}

/** POST /requests */
export function useSubmitRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SubmitRequestBody) =>
      api<RequestResponse>('/requests', { method: 'POST', body }),
    onSuccess: () => refreshRequestsAndGrants(client),
  });
}
