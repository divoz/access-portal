import type { ActorType, AuditEvent } from '../types';
import type { AuditFilters } from './filters';
import {
  ACTOR_PILL,
  actorLabel,
  detailsText,
  formatTime,
  targetLabel,
} from './format';

const PILL_COLOURS: Record<ActorType, string> = {
  user: 'bg-brand-soft text-brand-ink',
  agent: 'bg-violet-100 text-violet-800',
  system: 'bg-stone-100 text-stone-600',
  anonymous: 'bg-stone-100 text-stone-600',
};

interface Props {
  events: AuditEvent[];
  onFilter: (changes: Partial<AuditFilters>) => void;
}

/** docs/screens/admin-audit-log.png. Everything is rendered as plain text. */
export function AuditTable({ events, onFilter }: Props) {
  // relative: keeps the sr-only labels, which are absolutely positioned, inside
  // the scroll box. Without it they widen the whole page on a phone.
  return (
    <div className="relative mt-8 overflow-x-auto rounded-2xl border border-line bg-white">
      <table className="w-full text-left">
        <caption className="sr-only">Audit events, newest first</caption>
        <thead className="border-b border-line text-sm font-semibold text-muted">
          <tr>
            <th scope="col" className="px-4 py-4 md:px-6">
              Time
            </th>
            <th scope="col" className="px-4 py-4">
              Actor
            </th>
            <th scope="col" className="px-4 py-4">
              Action
            </th>
            <th scope="col" className="px-4 py-4">
              Target
            </th>
            <th scope="col" className="px-4 py-4">
              Details
            </th>
          </tr>
        </thead>
        <tbody>
          {events.map((event) => (
            <AuditRow key={event.id} event={event} onFilter={onFilter} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AuditRow({
  event: e,
  onFilter,
}: { event: AuditEvent } & Pick<Props, 'onFilter'>) {
  const { actor, targetType, targetId } = e;
  const who = actorLabel(e);
  const target = targetType === null ? '—' : targetLabel(targetType, targetId);

  return (
    <tr className="border-b border-line align-top last:border-b-0">
      <td className="whitespace-nowrap px-4 py-4 text-muted md:px-6">
        {/* The year isn't shown, so the full time is in the tooltip. */}
        <time dateTime={e.occurredAt} title={e.occurredAt}>
          {formatTime(e.occurredAt)}
        </time>
      </td>
      <td className="px-4 py-4">
        {actor ? (
          <button
            type="button"
            onClick={() =>
              onFilter({
                actorId: actor.id,
                actorName: actor.name ?? undefined,
              })
            }
            className="block whitespace-nowrap font-semibold hover:underline"
          >
            <span className="sr-only">Filter by actor</span> {who}
          </button>
        ) : (
          <span className="block whitespace-nowrap font-semibold">{who}</span>
        )}
        <span
          className={`mt-1 inline-block rounded-full px-3 py-0.5 text-sm font-semibold ${PILL_COLOURS[e.actorType]}`}
        >
          {ACTOR_PILL[e.actorType]}
        </span>
      </td>
      <td className="whitespace-nowrap px-4 py-4 font-mono text-sm">
        {e.action}
      </td>
      <td className="px-4 py-4 font-mono text-sm">
        {targetType !== null && targetId !== null ? (
          <button
            type="button"
            title={targetId}
            onClick={() => onFilter({ targetType, targetId })}
            className="text-left text-brand underline"
          >
            <span className="sr-only">Filter by target</span> {target}
          </button>
        ) : (
          target
        )}
      </td>
      <td className="min-w-64 px-4 py-4 text-muted wrap-anywhere">
        {detailsText(e.metadata)}
      </td>
    </tr>
  );
}
