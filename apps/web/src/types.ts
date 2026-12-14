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
