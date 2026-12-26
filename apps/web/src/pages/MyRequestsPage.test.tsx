import { screen, within } from '@testing-library/react';
import type { InitialEntry } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, type ApiOptions } from '../api';
import { LocationProbe, renderRoutes } from '../test/render';
import type { MyGrant, MyRequest, MyRequestsPage as Page } from '../types';
import { MyRequestsPage } from './MyRequestsPage';

vi.mock('../api', () => import('../test/fakeApi'));

// REMOVE this vi.mock once the maintainer has written displayStatus
// (src/requests/displayStatus.ts). It answers from a table by request id, so
// the page can be tested while the real function is a stub. The fixtures below
// are built so the real rules give the same answers.
const statusById = vi.hoisted(() => ({
  r481: 'pending',
  r470: 'active',
  r466: 'active',
  r458: 'rejected',
  r455: 'expired',
  r440: 'cancelled',
}) as Record<string, string>);
vi.mock('../requests/displayStatus', () => ({
  displayStatus: (r: { id: string }) => statusById[r.id],
}));

const NOW = new Date('2026-11-01T12:00:00.000Z');

const ME = {
  id: 'priya',
  name: 'Priya Shah',
  email: 'priya@acme.test',
  roles: ['requester'],
  permissions: ['catalog:read', 'request:create', 'request:read_own', 'grant:read_own'],
};

function request(id: string, overrides: Partial<MyRequest>): MyRequest {
  return {
    id,
    number: Number(id.slice(1)),
    status: 'approved',
    reviewStatus: 'completed',
    durationDays: 30,
    createdAt: '2026-10-01T12:00:00.000Z',
    system: { id: `s-${id}`, name: 'System' },
    level: { id: `l-${id}`, name: 'Read', riskLevel: 'low' },
    decision: null,
    grant: null,
    ...overrides,
  };
}

const grantFor = (id: string, expiresAt: string, revoked?: string) => ({
  id: `g-${id}`,
  number: Number(id.slice(1)) - 200,
  grantedAt: '2026-10-01T12:00:00.000Z',
  expiresAt,
  revokedAt: revoked ? expiresAt : null,
  revokeReason: revoked ?? null,
});

// Newest first, as the API returns them.
const fixtures = (): MyRequest[] => [
  request('r481', {
    status: 'pending',
    reviewStatus: 'queued',
    durationDays: 7,
    createdAt: '2026-10-31T12:00:00.000Z',
    system: { id: 's1', name: 'payments-db' },
    level: { id: 'l1', name: 'Read-only', riskLevel: 'medium' },
  }),
  request('r470', {
    durationDays: 90,
    createdAt: '2026-10-12T12:00:00.000Z',
    system: { id: 's2', name: 'GitHub' },
    level: { id: 'l2', name: 'Write', riskLevel: 'medium' },
    grant: grantFor('r470', '2027-01-10T12:00:00.000Z'),
  }),
  request('r466', {
    reviewStatus: 'running',
    createdAt: '2026-10-04T12:00:00.000Z',
    system: { id: 's3', name: 'AWS staging' },
    level: { id: 'l3', name: 'Developer', riskLevel: 'medium' },
    grant: grantFor('r466', '2026-11-03T12:00:00.000Z'),
  }),
  request('r458', {
    status: 'rejected',
    createdAt: '2026-09-20T12:00:00.000Z',
    system: { id: 's4', name: 'Salesforce' },
    level: { id: 'l4', name: 'View', riskLevel: 'medium' },
    decision: { outcome: 'rejected', comment: 'Ask Sales ops.' },
  }),
  request('r455', {
    reviewStatus: 'failed',
    createdAt: '2026-08-01T12:00:00.000Z',
    system: { id: 's5', name: 'Datadog' },
    grant: grantFor('r455', '2026-08-31T12:00:00.000Z', 'expired'),
  }),
];

const GRANTS: MyGrant[] = [
  {
    id: 'g-r466',
    number: 266,
    system: { id: 's3', name: 'AWS staging' },
    level: { id: 'l3', name: 'Developer', riskLevel: 'medium' },
    grantedAt: '2026-10-04T12:00:00.000Z',
    expiresAt: '2026-11-03T12:00:00.000Z',
  },
  {
    id: 'g-r470',
    number: 270,
    system: { id: 's2', name: 'GitHub' },
    level: { id: 'l2', name: 'Write', riskLevel: 'medium' },
    grantedAt: '2026-10-12T12:00:00.000Z',
    expiresAt: '2027-01-10T12:00:00.000Z',
  },
];

/** The fake server: pages of requests by cursor, the grants, and cancel. */
let pages: Record<string, Page>;
let grants: MyGrant[];
let cancelAnswer: (id: string) => Promise<unknown>;

const calls = (path: string) => vi.mocked(api).mock.calls.filter(([p]) => p === path).length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  pages = { first: { requests: fixtures(), nextCursor: null } };
  grants = GRANTS;
  cancelAnswer = async (id) => {
    const r = pages.first.requests.find((x) => x.id === id)!;
    r.status = 'cancelled';
    statusById[id] = 'cancelled';
    return { request: r };
  };
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path: string, options?: ApiOptions) => {
    if (path === '/auth/me') return ME;
    if (path === '/grants/mine') return { grants };
    if (path === '/requests/mine') return structuredClone(pages.first);
    const cursor = /^\/requests\/mine\?cursor=(.+)$/.exec(path)?.[1];
    if (cursor) return structuredClone(pages[decodeURIComponent(cursor)]);
    const cancel = /^\/requests\/(\w+)\/cancel$/.exec(path)?.[1];
    if (cancel && options?.method === 'POST') return cancelAnswer(cancel);
    throw new Error(`unexpected call ${path}`);
  });
});

afterEach(() => {
  vi.useRealTimers();
  statusById.r481 = 'pending';
});

const open = (at: InitialEntry = '/requests') =>
  renderRoutes(
    [
      { path: '/requests', element: <MyRequestsPage /> },
      { path: '*', element: <LocationProbe /> },
    ],
    { at },
  );

const row = async (system: string) =>
  (await screen.findByRole('rowheader', { name: system })).closest('tr')!;

describe('MyRequestsPage', () => {
  it('matches the screen: heading, subtitle, New request, footnote', async () => {
    const { user } = open();
    expect(screen.getByRole('heading', { name: 'Your requests', level: 1 })).toBeInTheDocument();
    expect(
      screen.getByText('Ask for access to company systems. Your manager makes the decision.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('The AI review is advice for your manager. It never approves or rejects on its own.'),
    ).toBeInTheDocument();
    await user.click(await screen.findByRole('link', { name: 'New request' }));
    expect(await screen.findByTestId('location')).toHaveTextContent('/requests/new');
  });

  it('shows one row per request, newest first, with the six columns', async () => {
    open();
    await row('payments-db');
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers.slice(0, 6)).toEqual(['System', 'Access', 'Status', 'AI review', 'Submitted', 'Expires']);
    const systems = screen.getAllByRole('rowheader').map((h) => h.textContent);
    expect(systems).toEqual(['payments-db', 'GitHub', 'AWS staging', 'Salesforce', 'Datadog']);

    const pending = within(await row('payments-db'));
    expect(pending.getByText('Read-only · 7 days')).toBeInTheDocument();
    expect(pending.getByText('Pending')).toBeInTheDocument();
    expect(pending.getByText('AI: queued')).toBeInTheDocument();
    expect(pending.getByText('31 Oct')).toBeInTheDocument();
    expect(pending.getByText('—')).toBeInTheDocument();

    const github = within(await row('GitHub'));
    expect(github.getByText('Write · 90 days')).toBeInTheDocument();
    expect(github.getByText('Active')).toBeInTheDocument();
    expect(github.getByText('AI: done')).toBeInTheDocument();
    expect(github.getByText('10 Jan')).toBeInTheDocument();

    expect(within(await row('AWS staging')).getByText('AI: running')).toBeInTheDocument();
    expect(within(await row('Salesforce')).getByText('Rejected')).toBeInTheDocument();
    expect(within(await row('Salesforce')).getByText('—')).toBeInTheDocument();

    const datadog = within(await row('Datadog'));
    expect(datadog.getByText('Expired')).toBeInTheDocument();
    expect(datadog.getByText('AI: failed')).toBeInTheDocument();
    expect(datadog.getByText('31 Aug')).toBeInTheDocument();
  });

  it('highlights an expiry only when active and within 7 days', async () => {
    open();
    expect(within(await row('AWS staging')).getByText('3 Nov')).toHaveAttribute('data-expiring', 'true');
    expect(within(await row('GitHub')).getByText('10 Jan')).not.toHaveAttribute('data-expiring');
    // Datadog's date is in the past and the grant is over: not highlighted.
    expect(within(await row('Datadog')).getByText('31 Aug')).not.toHaveAttribute('data-expiring');
  });

  it('counts the cards from GET /grants/mine', async () => {
    open();
    const active = screen.getByRole('region', { name: 'Active access' });
    const expiring = screen.getByRole('region', { name: 'Expiring in 7 days' });
    expect(await within(active).findByText('2')).toBeInTheDocument();
    expect(within(expiring).getByText('1')).toBeInTheDocument();
    expect(screen.queryByText(/Waiting/)).not.toBeInTheDocument();
  });

  it('Load more fetches the next page by cursor and appends it', async () => {
    pages.first.nextCursor = 'cur/1';
    pages['cur/1'] = {
      requests: [
        request('r440', {
          status: 'cancelled',
          createdAt: '2026-07-01T12:00:00.000Z',
          system: { id: 's6', name: 'Figma' },
        }),
      ],
      nextCursor: null,
    };
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await row('Figma')).toHaveTextContent('Cancelled');
    expect(api).toHaveBeenCalledWith('/requests/mine?cursor=cur%2F1', expect.anything());
    expect(screen.getAllByRole('rowheader')).toHaveLength(6);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('has no Load more on the last page', async () => {
    open();
    await row('payments-db');
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('empty: says so and links to New request', async () => {
    pages.first = { requests: [], nextCursor: null };
    open();
    expect(await screen.findByText('You have no requests yet.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'New request' })).toHaveLength(2);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('offers Cancel on pending rows only', async () => {
    open();
    await row('payments-db');
    const buttons = screen.getAllByRole('button', { name: /^Cancel REQ-/ });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName('Cancel REQ-481');
  });

  it('Cancel, then No: back to the button, nothing sent', async () => {
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Cancel REQ-481' }));
    expect(screen.getByText('Cancel this request?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'No' }));
    expect(screen.getByRole('button', { name: 'Cancel REQ-481' })).toBeInTheDocument();
    expect(calls('/requests/r481/cancel')).toBe(0);
  });

  it('Cancel, then Yes: cancels and refetches requests and grants', async () => {
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Cancel REQ-481' }));
    const before = { requests: calls('/requests/mine'), grants: calls('/grants/mine') };
    await user.click(screen.getByRole('button', { name: 'Yes' }));

    expect(await within(await row('payments-db')).findByText('Cancelled')).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith('/requests/r481/cancel', { method: 'POST' });
    expect(calls('/requests/mine')).toBeGreaterThan(before.requests);
    expect(calls('/grants/mine')).toBeGreaterThan(before.grants);
    expect(screen.queryByRole('button', { name: /^Cancel REQ-/ })).not.toBeInTheDocument();
  });

  it('Cancel answered 409: shows the server message and refetches', async () => {
    cancelAnswer = async (id) => {
      // Tom rejected it a moment earlier.
      pages.first.requests.find((x) => x.id === id)!.status = 'rejected';
      statusById[id] = 'rejected';
      throw new ApiError(409, 'REQUEST_NOT_PENDING', 'Only a pending request can be cancelled.');
    };
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Cancel REQ-481' }));
    const before = calls('/requests/mine');
    await user.click(screen.getByRole('button', { name: 'Yes' }));

    const r = within(await row('payments-db'));
    expect(await r.findByRole('alert')).toHaveTextContent('Only a pending request can be cancelled.');
    expect(await r.findByText('Rejected')).toBeInTheDocument();
    expect(calls('/requests/mine')).toBeGreaterThan(before);
  });

  it('shows "REQ-n submitted" once, then drops it from history', async () => {
    const { router } = open({ pathname: '/requests', state: { submitted: 482 } });
    expect(await screen.findByText('REQ-482 submitted')).toBeInTheDocument();
    // Replaced without the state, so a reload or Back doesn't show it again.
    await vi.waitFor(() => expect(router.state.location.state).toBeNull());
    expect(screen.getByText('REQ-482 submitted')).toBeInTheDocument();
  });

  it('shows no message on a plain visit', async () => {
    open();
    await row('payments-db');
    expect(screen.queryByText(/submitted$/)).not.toBeInTheDocument();
  });
});
