import type { ReactNode } from 'react';
import { ACTIONS, RANGES, type AuditFilters, type AuditRange } from './filters';
import { targetLabel } from './format';

const select =
  'mt-2 block w-full rounded-lg border border-line bg-white px-3 py-2.5';

interface Props {
  filters: AuditFilters;
  /** The name to show for filters.actorId. */
  actorName: string;
  onChange: (changes: Partial<AuditFilters>) => void;
}

/** The action and date selects, and a chip for each actor or target filter. */
export function AuditFilterBar({ filters, actorName, onChange }: Props) {
  const { action, actorId, targetType, targetId } = filters;
  // A hand-written URL can hold an action the select doesn't offer.
  const unlisted =
    action !== undefined && !ACTIONS.some((a) => a.value === action);
  const hasTarget = targetType !== undefined && targetId !== undefined;

  return (
    <div className="mt-8 rounded-2xl border border-line bg-white px-4 py-5 md:px-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
        <label className="text-sm font-semibold text-muted">
          Action
          <select
            className={`${select} text-base font-normal text-ink`}
            value={action ?? ''}
            onChange={(e) => onChange({ action: e.target.value || undefined })}
          >
            <option value="">All actions</option>
            {ACTIONS.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
            {unlisted && <option value={action}>{action}</option>}
          </select>
        </label>
        <label className="text-sm font-semibold text-muted">
          Date range
          <select
            className={`${select} text-base font-normal text-ink`}
            value={filters.range}
            onChange={(e) => onChange({ range: e.target.value as AuditRange })}
          >
            {Object.entries(RANGES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {actorId !== undefined || hasTarget ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {actorId !== undefined && (
            <Chip
              onRemove={() =>
                onChange({ actorId: undefined, actorName: undefined })
              }
            >
              {`Actor: ${actorName}`}
            </Chip>
          )}
          {hasTarget && (
            <Chip
              onRemove={() =>
                onChange({ targetType: undefined, targetId: undefined })
              }
            >
              {`Target: ${targetLabel(targetType, targetId)}`}
            </Chip>
          )}
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">
          Select an actor or a target in the table to filter by it.
        </p>
      )}
    </div>
  );
}

function Chip({
  children,
  onRemove,
}: {
  children: ReactNode;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onRemove}
      className="max-w-full break-all rounded-full bg-brand-soft px-3 py-1 text-left text-sm font-semibold text-brand-ink hover:underline"
    >
      <span className="sr-only">Remove filter</span> {children}{' '}
      <span aria-hidden="true">✕</span>
    </button>
  );
}
