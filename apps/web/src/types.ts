// Hand-written types for the API responses this app reads (system design,
// step 6). Known risk: they can drift from the backend; revisit when a shared
// types package or OpenAPI generation is worth it.

/** Copy of PERMISSIONS in apps/api/src/access/permissions.ts. */
export type Permission =
  | 'catalog:read'
  | 'request:create'
  | 'request:read_own'
  | 'grant:read_own'
  | 'request:decide'
  | 'request:decide_unmanaged'
  | 'request:read_all'
  | 'grant:revoke'
  | 'policy:write'
  | 'audit:read'
  | 'agent:read'
  | 'agent:manage';

/** GET /auth/me */
export interface Me {
  id: string;
  name: string;
  email: string;
  roles: string[];
  permissions: Permission[];
}

/** POST /auth/login and POST /auth/demo-login */
export interface LoginResponse {
  user: { id: string; name: string; email: string };
}

/** Body of every error response: { "error": { code, message, details? } } */
export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

export type DemoPersona = 'priya' | 'tom' | 'sam';

// ─── Requests, grants and the catalog (slice 8) ─────────────────────────────

export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type ReviewStatus = 'queued' | 'running' | 'completed' | 'failed';
export type RiskLevel = 'low' | 'medium' | 'high';

/** The grant on a request, once approved. Dates are ISO strings. */
export interface RequestGrant {
  id: string;
  number: number;
  grantedAt: string;
  expiresAt: string;
  /** Set by an admin revoke, or by the expiry job (revokeReason 'expired'). */
  revokedAt: string | null;
  revokeReason: string | null;
}

/** One item of GET /requests/mine. */
export interface MyRequest {
  id: string;
  number: number;
  status: RequestStatus;
  reviewStatus: ReviewStatus;
  durationDays: number;
  createdAt: string;
  system: { id: string; name: string };
  level: { id: string; name: string; riskLevel: RiskLevel };
  decision: { outcome: 'approved' | 'rejected'; comment: string | null } | null;
  grant: RequestGrant | null;
}

/** GET /requests/mine */
export interface MyRequestsPage {
  requests: MyRequest[];
  nextCursor: string | null;
}

/** One item of GET /grants/mine: only grants in force. */
export interface MyGrant {
  id: string;
  number: number;
  system: { id: string; name: string };
  level: { id: string; name: string; riskLevel: RiskLevel };
  grantedAt: string;
  expiresAt: string;
}

/** GET /grants/mine */
export interface MyGrants {
  grants: MyGrant[];
}

export interface CatalogLevel {
  id: string;
  key: string;
  name: string;
  description: string;
  riskLevel: RiskLevel;
  maxDurationDays: number;
  requiresSecuritySignoff: boolean;
  requestableByContractors: boolean;
}

export interface CatalogSystem {
  id: string;
  key: string;
  name: string;
  description: string;
  levels: CatalogLevel[];
}

/** GET /catalog/systems */
export interface Catalog {
  systems: CatalogSystem[];
}

/** POST /requests body. */
export interface SubmitRequestBody {
  accessLevelId: string;
  durationDays: number;
  justification: string;
}

/**
 * POST /requests 201 and POST /requests/:id/cancel 200: the request without
 * `grant` (a new or cancelled request has none).
 */
export interface RequestResponse {
  request: Omit<MyRequest, 'grant'>;
}

// ─── Approvals (slice 9) ────────────────────────────────────────────────────

/** Why an approval would be refused (hard-checks.ts). The message is written for people. */
export interface Blocker {
  code: string;
  message: string;
}

/** One item of GET /approvals: a pending request the caller may decide. */
export interface ApprovalRequest {
  id: string;
  number: number;
  createdAt: string;
  requester: {
    id: string;
    name: string;
    jobTitle: string;
    team: string;
    employmentType: 'employee' | 'contractor';
    /** A date without a time, sent as midnight UTC. */
    startedAt: string;
  };
  system: { id: string; name: string };
  level: {
    id: string;
    name: string;
    riskLevel: RiskLevel;
    requiresSecuritySignoff: boolean;
  };
  durationDays: number;
  /** Untrusted input: only ever rendered as text. */
  justification: string;
  reviewStatus: ReviewStatus;
  /** Sent back with the decision, so it applies to the version that was read. */
  rowVersion: number;
  blockers: Blocker[];
}

/** GET /approvals, oldest first. */
export interface ApprovalsResponse {
  requests: ApprovalRequest[];
}

export type DecisionOutcome = 'approved' | 'rejected';

/** POST /requests/:id/decision body. */
export interface DecisionBody {
  outcome: DecisionOutcome;
  /** Required to reject. */
  comment?: string;
  rowVersion: number;
}

/** POST /requests/:id/decision 200: the fields this app reads. */
export interface DecisionResponse {
  request: { id: string; number: number; status: RequestStatus };
  /** The new grant; null after a rejection. */
  grant: {
    id: string;
    number: number;
    grantedAt: string;
    expiresAt: string;
  } | null;
}

// ─── Audit log (slice 10) ───────────────────────────────────────────────────

export type ActorType = 'user' | 'agent' | 'system' | 'anonymous';

/** One item of GET /admin/audit-events. */
export interface AuditEvent {
  id: string;
  occurredAt: string;
  actorType: ActorType;
  /** Null for system and anonymous; the name is null when the user is gone. */
  actor: { id: string; name: string | null } | null;
  /** For example decision.approved. */
  action: string;
  targetType: string | null;
  /** Text, not always a UUID: login.failed targets the email typed. */
  targetId: string | null;
  /** Can hold untrusted input: only ever rendered as text. */
  metadata: Record<string, unknown> | null;
}

/** GET /admin/audit-events */
export interface AuditEventsPage {
  events: AuditEvent[];
  nextCursor: string | null;
}
