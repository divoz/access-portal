import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api';
import { createQueryClient, ME_KEY } from '../queryClient';
import { LocationProbe, renderRoutes } from '../test/render';
import { approvalRequest } from '../test/approvals';
import type { ApprovalRequest, Me, Permission } from '../types';
import { Layout } from './Layout';

vi.mock('../api', () => import('../test/fakeApi'));

const requester: Permission[] = ['catalog:read', 'request:create', 'request:read_own', 'grant:read_own'];
const PRIYA: Me = { id: 'p', name: 'Priya Shah', email: 'priya@acme.test', roles: ['requester'], permissions: requester };
const TOM: Me = { id: 't', name: 'Tom Reyes', email: 'tom@acme.test', roles: ['approver'], permissions: [...requester, 'request:decide'] };
const SAM: Me = {
  id: 's',
  name: 'Sam Okafor',
  email: 'sam@acme.test',
  roles: ['admin'],
  permissions: [...requester, 'request:read_all', 'request:decide_unmanaged', 'grant:revoke', 'policy:write', 'audit:read', 'agent:read', 'agent:manage'],
};

let logoutAnswer: () => Promise<unknown>;
let waiting: ApprovalRequest[];

beforeEach(() => {
  logoutAnswer = () => Promise.resolve(undefined);
  waiting = [];
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path === '/auth/logout') return logoutAnswer();
    if (path === '/approvals') return { requests: waiting };
    throw new Error(`unexpected call ${path}`);
  });
});

/** Layout as RequireAuth renders it: ['me'] already has data. */
function openAs(me: Me, at = '/requests') {
  const client = createQueryClient();
  client.setQueryData(ME_KEY, me);
  client.setQueryDefaults(ME_KEY, { staleTime: Infinity });
  return renderRoutes(
    [
      { path: '/login', element: <LocationProbe /> },
      { element: <Layout />, children: [{ path: '*', element: <p>page</p> }] },
    ],
    { at, client },
  );
}

const navLabels = () =>
  within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((a) => a.textContent);

describe('Layout', () => {
  it('Priya sees her links, her name and role', () => {
    openAs(PRIYA);
    expect(navLabels()).toEqual(['Your requests', 'New request']);
    expect(screen.getByText('Priya Shah')).toBeInTheDocument();
    expect(screen.getByText('Requester')).toBeInTheDocument();
    expect(screen.getByText('page')).toBeInTheDocument();
  });

  it('Tom also sees Approvals', () => {
    openAs(TOM);
    expect(navLabels()).toEqual(['Your requests', 'New request', 'Approvals']);
  });

  it('Sam sees every link, including the audit log', () => {
    openAs(SAM);
    expect(navLabels()).toEqual(['Your requests', 'New request', 'Approvals', 'Audit log']);
  });

  describe('the count on Approvals', () => {
    it('shows how many requests are waiting', async () => {
      waiting = [approvalRequest(478), approvalRequest(479), approvalRequest(481)];
      openAs(TOM);
      expect(await screen.findByRole('link', { name: /^Approvals\s*3 waiting$/ })).toBeInTheDocument();
    });

    it('shows nothing when none are waiting', async () => {
      const { client } = openAs(TOM);
      await waitFor(() => expect(client.getQueryData(['approvals'])).toEqual({ requests: [] }));
      expect(screen.getByRole('link', { name: 'Approvals' })).toHaveTextContent(/^Approvals$/);
    });

    it('is not fetched for someone without the link', () => {
      openAs(PRIYA);
      expect(api).not.toHaveBeenCalled();
    });
  });

  it('Approvals stays the current link on /approvals/:id', async () => {
    openAs(TOM, '/approvals/r481');
    expect(await screen.findByRole('link', { name: 'Approvals' })).toHaveAttribute('aria-current', 'page');
  });

  it('Your requests is not the current link on /requests/new', () => {
    openAs(PRIYA, '/requests/new');
    expect(screen.getByRole('link', { name: 'Your requests' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'New request' })).toHaveAttribute('aria-current', 'page');
  });

  it('sign out: calls logout, clears every cached answer, goes to /login', async () => {
    const { user, client } = openAs(PRIYA);
    client.setQueryData(['requests'], ['REQ-1']);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/login$/);
    expect(api).toHaveBeenCalledWith('/auth/logout', { method: 'POST' });
    // No cached answer survives. Not "the cache is empty": if Layout re-renders
    // between clear() and the navigation (timing-dependent), its useMe()
    // observer re-creates an empty ['me'] entry, which holds no data.
    const withData = client
      .getQueryCache()
      .getAll()
      .filter((q) => q.state.data !== undefined)
      .map((q) => q.queryKey);
    expect(withData).toEqual([]);
    expect(client.getQueryData(['requests'])).toBeUndefined();
    expect(client.getQueryData(ME_KEY)).toBeUndefined();
  });

  it('sign out still clears and redirects when the call fails', async () => {
    logoutAnswer = () => Promise.reject(new ApiError(500, 'INTERNAL_ERROR', 'boom'));
    const { user, client } = openAs(PRIYA);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/login$/);
    expect(client.getQueryData(ME_KEY)).toBeUndefined();
  });

  it('sign out with an already-expired session (401) clears and redirects once, without ?next', async () => {
    logoutAnswer = () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.'));
    const { user, client } = openAs(PRIYA);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/login$/);
    expect(client.getQueryData(ME_KEY)).toBeUndefined();
  });
});
