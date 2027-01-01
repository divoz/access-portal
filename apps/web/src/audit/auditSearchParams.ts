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
  _filters: AuditQuery,
  _now: Date,
): URLSearchParams {
  throw new Error('TODO: maintainer writes this');
}
