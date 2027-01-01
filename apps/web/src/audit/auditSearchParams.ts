import type { AuditQuery } from './filters';

/**
 * The query string of GET /admin/audit-events for these filters.
 *
 * TODO(maintainer): written by hand. Rules:
 *
 * 1. actorId and action: add each one only when it is set.
 * 2. targetType and targetId: only together. Both set, or add neither.
 * 3. range: '24h', '7d', '30d' → `from` = now minus that many hours or days,
 *    as an ISO string (toISOString). A day is exactly 24 hours.
 *    'all' → no `from`.
 * 4. Never add actorName or range themselves: the API rejects unknown fields.
 * 5. cursor: add it when given.
 *
 * Pure: `now` comes from the caller and must not be changed.
 * Tests: auditSearchParams.test.ts.
 */
export function auditSearchParams(
  filters: AuditQuery,
  now: Date,
): URLSearchParams {
  const params = new URLSearchParams();

  // 1. actorId, only if set
  if (filters.actorId) {
    params.set('actorId', filters.actorId);
  }

  // 2. action, only if set
  if (filters.action) {
    params.set('action', filters.action);
  }

  // 3. targetType and targetId, only if BOTH are set
  if (filters.targetType && filters.targetId) {
    params.set('targetType', filters.targetType);
    params.set('targetId', filters.targetId);
  }

  // 4. range -> from (ISO string, without mutating `now`)
  const HOUR_MS = 60 * 60 * 1000;
  const DAY_MS = 24 * HOUR_MS;

  if (filters.range === '24h') {
    params.set('from', new Date(now.getTime() - 24 * HOUR_MS).toISOString());
  } else if (filters.range === '7d') {
    params.set('from', new Date(now.getTime() - 7 * DAY_MS).toISOString());
  } else if (filters.range === '30d') {
    params.set('from', new Date(now.getTime() - 30 * DAY_MS).toISOString());
  }
  // 'all' -> no `from`

  // 5. cursor, only if given
  if (filters.cursor) {
    params.set('cursor', filters.cursor);
  }

  // actorName and range are intentionally never added to params

  return params;
}
