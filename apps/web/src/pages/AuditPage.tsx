import { useSearchParams } from 'react-router';
import { ApiError } from '../api';
import { AuditFilterBar } from '../audit/AuditFilters';
import { AuditTable } from '../audit/AuditTable';
import { readFilters, writeFilters, type AuditFilters } from '../audit/filters';
import { actorLabel, shortId } from '../audit/format';
import { useAuditEvents } from '../audit/queries';
import { ErrorState, errorMessage } from '../components/ErrorState';
import { Loading } from '../components/Loading';
import type { AuditEvent } from '../types';

const isStatus = (error: unknown, status: number) =>
  error instanceof ApiError && error.status === status;

/** /admin/audit: docs/screens/admin-audit-log.png (slice 10). */
export function AuditPage() {
  // The URL is the only place the filters live: a refresh or a shared link
  // keeps the view, and Back undoes a filter.
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readFilters(searchParams);
  const query = useAuditEvents(filters);
  const events = query.data?.pages.flatMap((p) => p.events);

  const change = (changes: Partial<AuditFilters>) => {
    setSearchParams(writeFilters({ ...filters, ...changes }));
  };

  // No access: the filters would be no use either.
  if (isStatus(query.error, 403)) return <ErrorState error={query.error} />;

  return (
    <section>
      <h1 className="text-3xl font-bold md:text-4xl">Audit log</h1>
      <p className="mt-3 text-lg text-muted">
        Every important action, by people, the AI agent and the system.
      </p>

      <AuditFilterBar
        filters={filters}
        actorName={chipName(filters, events)}
        onChange={change}
      />

      {query.isError && isStatus(query.error, 400) && (
        <p
          role="alert"
          className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-danger"
        >
          {query.error.message}
        </p>
      )}

      {content()}

      <p className="mt-6 text-muted">
        Entries can't be edited or deleted: the database refuses it.
      </p>
    </section>
  );

  function content() {
    if (!events) {
      if (!query.isError) return <Loading />;
      return isStatus(query.error, 400) ? null : (
        <ErrorState error={query.error} />
      );
    }
    if (events.length === 0) {
      return (
        <div className="mt-8 rounded-2xl border border-line bg-white px-6 py-10 text-center">
          <p className="text-lg font-semibold">
            No events match these filters.
          </p>
        </div>
      );
    }
    return (
      <>
        <AuditTable events={events} onFilter={change} />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <p className="text-muted">
            Showing {events.length} {events.length === 1 ? 'event' : 'events'}.
            Newest first.
          </p>
          {query.hasNextPage && (
            <button
              type="button"
              onClick={() => void query.fetchNextPage()}
              disabled={query.isFetchingNextPage}
              className="rounded-lg border border-line bg-white px-5 py-2 font-medium hover:bg-page disabled:opacity-60"
            >
              {query.isFetchingNextPage ? 'Loading…' : 'Load older events'}
            </button>
          )}
        </div>
        {/* A 400 is already shown above the table. */}
        {query.isFetchNextPageError && !isStatus(query.error, 400) && (
          <p role="alert" className="mt-2 text-danger">
            {errorMessage(query.error)}
          </p>
        )}
      </>
    );
  }
}

/**
 * The name on the actor chip. The loaded rows are all by that actor, so their
 * name wins: actorName comes from the URL, and an edited link must not show
 * one person's name above another person's events.
 */
function chipName(
  { actorId, actorName }: AuditFilters,
  events: AuditEvent[] | undefined,
): string {
  const loaded = events?.find((e) => e.actor?.id === actorId);
  if (loaded) return actorLabel(loaded);
  return actorName ?? (actorId ? shortId(actorId) : '');
}
