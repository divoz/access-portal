/** The date range select. 'all' sends no `from`. */
export const RANGES = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  all: 'All time',
} as const;
export type AuditRange = keyof typeof RANGES;
export const DEFAULT_RANGE: AuditRange = '7d';

/** The action select. A value ending in "." means "starts with" (step 6). */
export const ACTIONS: { value: string; label: string }[] = [
  { value: 'request.', label: 'Requests' },
  { value: 'decision.', label: 'Decisions' },
  { value: 'grant.', label: 'Grants' },
  { value: 'login.', label: 'Logins' },
  { value: 'session.', label: 'Sessions' },
  { value: 'permission.denied', label: 'Permission denied' },
];

/** The filters of /admin/audit, as kept in the page's URL. */
export interface AuditFilters {
  actorId?: string;
  /** Display only, and user input: anyone can edit the URL. Never sent. */
  actorName?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  range: AuditRange;
}

/** What one call needs: the filters, plus the cursor of an older page. */
export interface AuditQuery extends AuditFilters {
  cursor?: string;
}

const isRange = (value: string | null): value is AuditRange =>
  value !== null && Object.hasOwn(RANGES, value);

/**
 * Reads the filters from the URL. An empty value counts as not set and an
 * unknown range as the default; anything else is left to the API to check.
 */
export function readFilters(params: URLSearchParams): AuditFilters {
  const range = params.get('range');
  return {
    actorId: params.get('actorId') || undefined,
    actorName: params.get('actorName') || undefined,
    action: params.get('action') || undefined,
    targetType: params.get('targetType') || undefined,
    targetId: params.get('targetId') || undefined,
    range: isRange(range) ? range : DEFAULT_RANGE,
  };
}

/** The page's URL query for these filters. The default range is left out. */
export function writeFilters(filters: AuditFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of [
    'actorId',
    'actorName',
    'action',
    'targetType',
    'targetId',
  ] as const) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  if (filters.range !== DEFAULT_RANGE) params.set('range', filters.range);
  return params;
}
