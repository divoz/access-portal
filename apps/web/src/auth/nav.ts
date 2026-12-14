import type { Permission } from '../types';

export interface NavItem {
  to: string;
  label: string;
}

const NAV: { item: NavItem; anyOf: Permission[] }[] = [
  { item: { to: '/requests', label: 'Your requests' }, anyOf: ['request:read_own'] },
  { item: { to: '/requests/new', label: 'New request' }, anyOf: ['request:create'] },
  {
    item: { to: '/approvals', label: 'Approvals' },
    anyOf: ['request:decide', 'request:decide_unmanaged'],
  },
  { item: { to: '/admin/audit', label: 'Audit log' }, anyOf: ['audit:read'] },
];

/**
 * Nav links for the permissions from GET /auth/me. Convenience only: hiding a
 * link protects nothing, the API checks every request.
 */
export function navItemsFor(permissions: readonly Permission[]): NavItem[] {
  return NAV.filter(({ anyOf }) => anyOf.some((p) => permissions.includes(p))).map(
    ({ item }) => item,
  );
}
