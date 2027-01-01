import { formatDay } from '../requests/format';
import type { ActorType, AuditEvent } from '../types';

const two = (n: number) => String(n).padStart(2, '0');

/** "31 Oct, 18:20", in the browser's time zone. */
export function formatTime(iso: string): string {
  const d = new Date(iso);
  return `${formatDay(iso)}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * Who did it. "Unknown" covers a failed login (nobody is signed in) and a
 * user whose row no longer exists.
 */
export function actorLabel({
  actorType,
  actor,
}: Pick<AuditEvent, 'actorType' | 'actor'>): string {
  if (actor?.name) return actor.name;
  if (actorType === 'system') return 'System';
  if (actorType === 'agent') return 'AI agent';
  return 'Unknown';
}

export const ACTOR_PILL: Record<ActorType, string> = {
  user: 'Person',
  system: 'System',
  agent: 'Agent',
  anonymous: 'Login',
};

const TARGET_NAMES: Record<string, string> = {
  access_request: 'request',
  access_grant: 'grant',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "3f2a8c1e…" for a UUID; anything else (an email, a route) in full. */
export const shortId = (id: string): string =>
  UUID.test(id) ? `${id.slice(0, 8)}…` : id;

/** "request 3f2a8c1e…", "email priya@acme.test". */
export function targetLabel(type: string, id: string | null): string {
  const name = TARGET_NAMES[type] ?? type;
  return id === null ? name : `${name} ${shortId(id)}`;
}

/** Metadata as "key: value, key: value". Plain text: it can hold user input. */
export function detailsText(metadata: AuditEvent['metadata']): string {
  return Object.entries(metadata ?? {})
    .map(([key, value]) => {
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      return `${key}: ${text}`;
    })
    .join(', ');
}
