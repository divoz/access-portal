import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type {
  ApprovalsResponse,
  DecisionBody,
  DecisionResponse,
} from '../types';

export const APPROVALS_KEY = ['approvals'] as const;

/**
 * GET /approvals: requests waiting for this user, oldest first. Shared by the
 * page and the nav badge, which turns it off for users without the link.
 */
export function useApprovals({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: APPROVALS_KEY,
    queryFn: ({ signal }) => api<ApprovalsResponse>('/approvals', { signal }),
    enabled,
  });
}

/**
 * POST /requests/:id/decision. Never retried automatically: after a
 * STALE_VERSION the approver must look at the request again before deciding.
 */
export function useDecide() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: DecisionBody }) =>
      api<DecisionResponse>(`/requests/${encodeURIComponent(id)}/decision`, {
        method: 'POST',
        body,
      }),
    onSuccess: (_data, { id }) => {
      // Gone from the list at once, so the page can't select it again while
      // the refetch is still running.
      client.setQueryData<ApprovalsResponse>(
        APPROVALS_KEY,
        (old) => old && { requests: old.requests.filter((r) => r.id !== id) },
      );
      void client.invalidateQueries({ queryKey: ['requests'] });
      void client.invalidateQueries({ queryKey: ['grants'] });
    },
    // After any failure too: a 409 or 404 means the request changed, a 422
    // that its blockers did, and a network error may hide a saved decision.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: APPROVALS_KEY });
    },
  });
}
