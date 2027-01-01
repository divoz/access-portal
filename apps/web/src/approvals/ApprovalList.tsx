import { Link } from 'react-router';
import { AmberBadge, GreyBadge } from '../requests/Badges';
import { aiLabel, days } from '../requests/format';
import type { ApprovalRequest } from '../types';

export function ApprovalList({
  requests,
  selectedId,
  onSelect,
}: {
  requests: ApprovalRequest[];
  selectedId: string | undefined;
  onSelect: () => void;
}) {
  if (requests.length === 0) {
    return (
      <p className="rounded-2xl border border-line bg-white px-6 py-8 text-muted">
        Nothing is waiting for your decision.
      </p>
    );
  }
  return (
    <ul
      aria-label="Requests waiting for your decision"
      className="overflow-hidden rounded-2xl border border-line bg-white"
    >
      {requests.map((r) => (
        <li key={r.id} className="border-b border-line last:border-b-0">
          <Link
            to={`/approvals/${r.id}`}
            onClick={onSelect}
            aria-current={r.id === selectedId ? 'page' : undefined}
            className={`block px-5 py-4 ${
              r.id === selectedId ? 'bg-brand-soft' : 'hover:bg-page'
            }`}
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{r.requester.name}</span>
              <span className="flex gap-1">
                {r.blockers.length > 0 && <AmberBadge>Blocked</AmberBadge>}
                <GreyBadge>{aiLabel(r.reviewStatus)}</GreyBadge>
              </span>
            </span>
            <span className="mt-1 block text-muted">
              {r.system.name} · {r.level.name} · {days(r.durationDays)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
