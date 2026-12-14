import { describe, expect, it } from 'vitest';
import type { Permission } from '../types';
import { navItemsFor } from './nav';

const requester: Permission[] = [
  'catalog:read',
  'request:create',
  'request:read_own',
  'grant:read_own',
];
const approver: Permission[] = [...requester, 'request:decide'];
const admin: Permission[] = [
  ...requester,
  'request:read_all',
  'request:decide_unmanaged',
  'grant:revoke',
  'policy:write',
  'audit:read',
  'agent:read',
  'agent:manage',
];

const labels = (p: Permission[]) => navItemsFor(p).map((i) => i.label);

describe('navItemsFor', () => {
  it('Priya (requester): her requests and a new request', () => {
    expect(labels(requester)).toEqual(['Your requests', 'New request']);
  });

  it('Tom (approver): adds Approvals', () => {
    expect(labels(approver)).toEqual(['Your requests', 'New request', 'Approvals']);
  });

  it('Sam (admin): Approvals through request:decide_unmanaged, and the audit log', () => {
    expect(labels(admin)).toEqual([
      'Your requests',
      'New request',
      'Approvals',
      'Audit log',
    ]);
  });

  it('request:decide_unmanaged alone shows Approvals', () => {
    expect(labels(['request:decide_unmanaged'])).toEqual(['Approvals']);
  });

  it('no permissions, no links', () => {
    expect(labels([])).toEqual([]);
  });

  it('links point at the app routes', () => {
    expect(navItemsFor(admin).map((i) => i.to)).toEqual([
      '/requests',
      '/requests/new',
      '/approvals',
      '/admin/audit',
    ]);
  });
});
