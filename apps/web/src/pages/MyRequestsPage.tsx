import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useMe } from "../auth/useMe";
import { ErrorState, errorMessage } from "../components/ErrorState";
import { Loading } from "../components/Loading";
import { GreyBadge, StatusBadge } from "../requests/Badges";
import { displayStatus } from "../requests/displayStatus";
import { aiLabel, days, formatDay, isExpiringSoon } from "../requests/format";
import {
  useCancelRequest,
  useMyGrants,
  useMyRequests,
} from "../requests/queries";
import type { MyRequest } from "../types";

/** The number NewRequestPage puts in the router state after a 201. */
function submittedNumber(state: unknown): number | null {
  if (typeof state !== "object" || state === null || !("submitted" in state))
    return null;
  return typeof state.submitted === "number" ? state.submitted : null;
}

const primaryButton =
  "inline-block rounded-lg bg-brand px-5 py-3 font-semibold text-white hover:bg-brand-dark";

/** /requests: docs/screens/requester-your-requests.png (slice 8). */
export function MyRequestsPage() {
  const { data: me } = useMe();
  const location = useLocation();
  const navigate = useNavigate();
  // Shown once: read on arrival, then removed from history, so a reload or
  // Back doesn't show it again.
  const [submitted] = useState(() => submittedNumber(location.state));
  useEffect(() => {
    if (submittedNumber(location.state) !== null) {
      void navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  // One "now" per visit, so statuses and highlights don't shift between renders.
  const [now] = useState(() => new Date());
  const canCreate = me?.permissions.includes("request:create") ?? false;

  return (
    <section>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between md:gap-6">
        <div>
          <h1 className="text-3xl font-bold md:text-4xl">Your requests</h1>
          <p className="mt-3 text-lg text-muted">
            Ask for access to company systems. Your manager makes the decision.
          </p>
        </div>
        {canCreate && (
          <Link to="/requests/new" className={primaryButton}>
            New request
          </Link>
        )}
      </div>

      {submitted !== null && (
        <output className="mt-6 block rounded-lg border border-green-200 bg-green-50 px-4 py-3 font-medium text-green-800">
          REQ-{submitted} submitted
        </output>
      )}

      <GrantCards now={now} />
      <RequestsTable now={now} canCreate={canCreate} />

      <p className="mt-6 text-muted">
        The AI review is advice for your manager. It never approves or rejects
        on its own.
      </p>
    </section>
  );
}

/**
 * Counted from GET /grants/mine, which is complete. No "Waiting" card: the
 * requests list is paginated, so counting from it would be wrong.
 */
function GrantCards({ now }: { now: Date }) {
  const grants = useMyGrants();
  const list = grants.data?.grants;
  const value = (n: number | undefined) => (grants.isError ? "—" : (n ?? "…"));
  const expiring = list?.filter((g) => isExpiringSoon(g.expiresAt, now)).length;

  return (
    <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
      <Card label="Active access" value={value(list?.length)} />
      <Card
        label="Expiring in 7 days"
        value={value(expiring)}
        warn={(expiring ?? 0) > 0}
      />
    </div>
  );
}

function Card({
  label,
  value,
  warn = false,
}: {
  label: string;
  value: number | string;
  warn?: boolean;
}) {
  return (
    <section
      aria-label={label}
      className="rounded-2xl border border-line bg-white px-6 py-5"
    >
      <h2 className="text-muted">{label}</h2>
      <p className={`mt-1 text-5xl font-bold ${warn ? "text-amber-800" : ""}`}>
        {value}
      </p>
    </section>
  );
}

function RequestsTable({ now, canCreate }: { now: Date; canCreate: boolean }) {
  const query = useMyRequests();

  // A failed "Load more" or background refetch keeps the rows already shown.
  if (!query.data)
    return query.isError ? <ErrorState error={query.error} /> : <Loading />;

  const requests = query.data.pages.flatMap((p) => p.requests);
  if (requests.length === 0) {
    return (
      <div className="mt-8 rounded-2xl border border-line bg-white px-6 py-10 text-center">
        <p className="text-lg font-semibold">You have no requests yet.</p>
        {canCreate && (
          <Link
            to="/requests/new"
            className="mt-3 inline-block font-semibold text-brand hover:underline"
          >
            New request
          </Link>
        )}
      </div>
    );
  }

  return (
    <>
      {/* relative: keeps the sr-only header inside the scroll box, or it widens
          the whole page on a phone. */}
      <div className="relative mt-8 overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-left">
          <caption className="sr-only">Your requests</caption>
          <thead className="border-b border-line text-sm font-semibold text-muted">
            <tr>
              <th scope="col" className="px-6 py-4">
                System
              </th>
              <th scope="col" className="px-4 py-4">
                Access
              </th>
              <th scope="col" className="px-4 py-4">
                Status
              </th>
              <th scope="col" className="px-4 py-4">
                AI review
              </th>
              <th scope="col" className="px-4 py-4">
                Submitted
              </th>
              <th scope="col" className="px-4 py-4">
                Expires
              </th>
              <th scope="col" className="px-4 py-4">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <RequestRow key={r.id} request={r} now={now} />
            ))}
          </tbody>
        </table>
      </div>
      {query.hasNextPage && (
        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={() => void query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
            className="rounded-lg border border-line bg-white px-5 py-2 font-medium hover:bg-page disabled:opacity-60"
          >
            {query.isFetchingNextPage ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
      {query.isFetchNextPageError && (
        <p role="alert" className="mt-2 text-center text-danger">
          {errorMessage(query.error)}
        </p>
      )}
    </>
  );
}

function RequestRow({ request: r, now }: { request: MyRequest; now: Date }) {
  // Owned by the row, not the Cancel control: after a 409 the refetched row is
  // no longer pending, and the server's message must stay visible.
  const cancel = useCancelRequest();
  const status = displayStatus(r, now);
  const expires = r.grant?.expiresAt;
  const soon =
    status === "active" &&
    expires !== undefined &&
    isExpiringSoon(expires, now);

  return (
    <tr className="border-b border-line last:border-b-0">
      <th scope="row" className="px-6 py-4 font-semibold">
        {r.system.name}
      </th>
      <td className="px-4 py-4">
        {r.level.name} · {days(r.durationDays)}
      </td>
      <td className="px-4 py-4">
        <StatusBadge status={status} />
      </td>
      <td className="px-4 py-4">
        <GreyBadge>{aiLabel(r.reviewStatus)}</GreyBadge>
      </td>
      <td className="px-4 py-4">{formatDay(r.createdAt)}</td>
      <td className="px-4 py-4">
        {expires === undefined ? (
          "—"
        ) : (
          <span
            data-expiring={soon || undefined}
            className={
              soon
                ? "font-semibold text-amber-800"
                : status === "active"
                  ? ""
                  : "text-muted"
            }
          >
            {formatDay(expires)}
          </span>
        )}
      </td>
      <td className="px-4 py-4 text-right">
        {cancel.isError ? (
          <p role="alert" className="text-sm text-danger">
            {errorMessage(cancel.error)}
          </p>
        ) : (
          r.status === "pending" && (
            <CancelControl request={r} cancel={cancel} />
          )
        )}
      </td>
    </tr>
  );
}

/** Cancel with an inline confirmation step (no window.confirm). */
function CancelControl({
  request,
  cancel,
}: {
  request: MyRequest;
  cancel: ReturnType<typeof useCancelRequest>;
}) {
  const [confirming, setConfirming] = useState(false);
  const label = `REQ-${request.number}`;

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-label={`Cancel ${label}`}
        className="rounded-lg border border-line px-3 py-1 text-sm font-medium hover:bg-page"
      >
        Cancel
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm">
      Cancel this request?
      <button
        type="button"
        onClick={() => cancel.mutate(request.id)}
        disabled={cancel.isPending}
        className="rounded-lg bg-danger px-3 py-1 font-semibold text-white disabled:opacity-60"
      >
        Yes
      </button>
      <button
        type="button"
        onClick={() => setConfirming(false)}
        disabled={cancel.isPending}
        className="rounded-lg border border-line px-3 py-1 font-medium disabled:opacity-60"
      >
        No
      </button>
    </span>
  );
}
