import type { ReactNode } from 'react';
import { days } from '../requests/format';
import type { ApprovalRequest, RiskLevel } from '../types';

const RISK: Record<RiskLevel, { label: string; className: string }> = {
  low: { label: 'Low', className: 'text-green-700' },
  medium: { label: 'Medium', className: 'text-amber-800' },
  high: { label: 'High', className: 'text-red-700' },
};

/** "Employee since 2024", or "Contractor". */
function employment({
  employmentType,
  startedAt,
}: ApprovalRequest['requester']): string {
  if (employmentType === 'contractor') return 'Contractor';
  // UTC: startedAt is a date sent as midnight UTC. West of Greenwich, the
  // local year of 1 January would be the year before.
  return `Employee since ${new Date(startedAt).getUTCFullYear()}`;
}

/** The facts about one request (docs/screens/approver-queue-with-AI-review.png). */
export function RequestDetail({ request: r }: { request: ApprovalRequest }) {
  const risk = RISK[r.level.riskLevel];
  const firstName = r.requester.name.trim().split(/\s+/)[0];

  return (
    <>
      <article className="rounded-2xl border border-line bg-white p-5 md:p-6">
        <h2 className="text-xl font-bold md:text-2xl">
          {r.requester.name} wants {r.level.name.toLowerCase()} access to{' '}
          {r.system.name}
        </h2>
        <p className="mt-1 text-muted">
          {r.requester.jobTitle} · {r.requester.team} team ·{' '}
          {employment(r.requester)}
        </p>

        <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Fact label="System">{r.system.name}</Fact>
          <Fact label="Access level">{r.level.name}</Fact>
          <Fact label="Duration">{days(r.durationDays)}</Fact>
          <Fact label="Risk">
            <span className={risk.className}>{risk.label}</span>
          </Fact>
        </dl>

        <h3 className="mt-6 text-sm text-muted">
          Justification, written by {firstName}
        </h3>
        {/* Untrusted input: a text node, so React escapes it. */}
        <p
          data-testid="justification"
          className="mt-2 rounded-xl bg-page px-4 py-3 wrap-anywhere whitespace-pre-wrap"
        >
          {r.justification}
        </p>
      </article>

      <p className="rounded-2xl border border-line bg-stone-100 px-5 py-4 text-stone-600">
        AI review: not available yet. You decide on the facts above.
      </p>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}
