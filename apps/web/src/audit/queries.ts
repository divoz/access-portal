import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../api';
import type { AuditEventsPage } from '../types';
import { auditSearchParams } from './auditSearchParams';
import type { AuditFilters } from './filters';

/** GET /admin/audit-events, newest first, one page at a time. */
export function useAuditEvents(urlFilters: AuditFilters) {
  // Display only: another name for the same actor isn't another query.
  const filters = { ...urlFilters, actorName: undefined };
  return useInfiniteQuery({
    // The filters, not the query string: its `from` moves with the clock, so
    // every render would be a new key.
    queryKey: ['audit', filters],
    queryFn: ({ pageParam, signal }) => {
      const params = auditSearchParams(
        { ...filters, cursor: pageParam ?? undefined },
        new Date(),
      );
      return api<AuditEventsPage>(`/admin/audit-events?${params}`, { signal });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}
