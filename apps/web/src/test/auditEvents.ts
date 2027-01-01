import type { AuditEvent } from '../types';

export const TOM = '22222222-2222-4222-8222-222222222222';
export const REQUEST_ID = '3f2a8c1e-0000-4000-8000-000000000000';

/** Tom approving a request, unless overridden. */
export const auditEvent = (
  id: string,
  overrides: Partial<AuditEvent> = {},
): AuditEvent => ({
  id,
  occurredAt: new Date(2026, 9, 31, 18, 20).toISOString(),
  actorType: 'user',
  actor: { id: TOM, name: 'Tom Reyes' },
  action: 'decision.approved',
  targetType: 'access_request',
  targetId: REQUEST_ID,
  metadata: { request: 'REQ-481' },
  ...overrides,
});
