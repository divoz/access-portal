// Every permission key in the system (system design, step 7). Named
// resource:action. The seed creates exactly these, and @RequirePermission only
// accepts these, so a typo fails to compile instead of locking everyone out.
// Kept free of NestJS imports so prisma/seed.ts can use it.
export const PERMISSIONS = [
  'catalog:read',
  'request:create',
  'request:read_own',
  'grant:read_own',
  'request:decide',
  // Decide requests from people with no manager: admins only (step 7).
  'request:decide_unmanaged',
  'request:read_all',
  'grant:revoke',
  'policy:write',
  'audit:read',
  'agent:read',
  'agent:manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(key: string): key is Permission {
  return (PERMISSIONS as readonly string[]).includes(key);
}
