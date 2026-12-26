import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, type ApiOptions } from '../api';
import { LocationProbe, renderRoutes } from '../test/render';
import type { Catalog, SubmitRequestBody } from '../types';
import { MyRequestsPage } from './MyRequestsPage';
import { NewRequestPage } from './NewRequestPage';

vi.mock('../api', () => import('../test/fakeApi'));
// No displayStatus mock needed here: after a submit, /requests renders an
// empty table, so displayStatus is never called.

const ME = {
  id: 'priya',
  name: 'Priya Shah',
  email: 'priya@acme.test',
  roles: ['requester'],
  permissions: ['catalog:read', 'request:create', 'request:read_own', 'grant:read_own'],
};

const level = (id: string, name: string, riskLevel: 'low' | 'medium' | 'high', max: number, extra = {}) => ({
  id,
  key: id,
  name,
  description: `${name} description.`,
  riskLevel,
  maxDurationDays: max,
  requiresSecuritySignoff: false,
  requestableByContractors: true,
  ...extra,
});

const CATALOG: Catalog = {
  systems: [
    {
      id: 'aws',
      key: 'aws-staging',
      name: 'AWS staging',
      description: 'Cloud account',
      levels: [level('aws-dev', 'Developer', 'medium', 60)],
    },
    {
      id: 'gh',
      key: 'github',
      name: 'GitHub',
      description: 'Code repositories',
      levels: [level('gh-read', 'Read', 'low', 90), level('gh-write', 'Write', 'medium', 30)],
    },
    {
      id: 'pdb',
      key: 'payments-db',
      name: 'payments-db',
      description: 'Production database',
      levels: [
        level('pdb-read', 'Read-only', 'medium', 14),
        level('pdb-admin', 'Admin', 'high', 7, { requestableByContractors: false }),
      ],
    },
  ],
};

const GOOD = 'Investigating incident INC-2291: refunds failing since Monday.';

let submitAnswer: (body: SubmitRequestBody) => Promise<unknown>;
const posts = () =>
  vi.mocked(api).mock.calls.filter(([p, o]) => p === '/requests' && o?.method === 'POST');

beforeEach(() => {
  submitAnswer = async () => ({
    request: { id: 'r482', number: 482, status: 'pending', reviewStatus: 'queued' },
  });
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path: string, options?: ApiOptions) => {
    if (path === '/auth/me') return ME;
    if (path === '/catalog/systems') return CATALOG;
    if (path === '/requests' && options?.method === 'POST')
      return submitAnswer(options.body as SubmitRequestBody);
    if (path === '/requests/mine') return { requests: [], nextCursor: null };
    if (path === '/grants/mine') return { grants: [] };
    throw new Error(`unexpected call ${path}`);
  });
});

/** /requests is the real page, so a 201 can be followed to its message. */
const open = () =>
  renderRoutes(
    [
      { path: '/requests/new', element: <NewRequestPage /> },
      { path: '/requests', element: <><MyRequestsPage /><LocationProbe /></> },
      { path: '*', element: <LocationProbe /> },
    ],
    { at: '/requests/new' },
  );

type User = ReturnType<typeof open>['user'];
const pick = (name: string | RegExp) => screen.getByRole('button', { name });
const pressed = (name: string | RegExp) => pick(name).getAttribute('aria-pressed') === 'true';
const chips = () =>
  within(screen.getByRole('group', { name: '3. How long do you need it?' }))
    .getAllByRole('button')
    .map((b) => b.textContent);
const textarea = () => screen.getByLabelText('4. Why do you need it?');

/** payments-db, Read-only, 7 days, and a justification. */
async function fillIn(user: User, text = GOOD) {
  await user.click(await screen.findByRole('button', { name: /^payments-db/ }));
  await user.click(pick(/^Read-only/));
  await user.click(pick('7 days'));
  await user.click(textarea());
  if (text) await user.paste(text);
}

describe('NewRequestPage', () => {
  it('matches the screen: back link, heading, systems, side box', async () => {
    const { user } = open();
    expect(screen.getByRole('heading', { name: 'New access request' })).toBeInTheDocument();
    const step1 = await screen.findByRole('group', { name: '1. Choose a system' });
    expect(within(step1).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'AWS stagingCloud account',
      'GitHubCode repositories',
      'payments-dbProduction database',
    ]);
    // No risk on the system: it sits on the level.
    expect(within(step1).queryByText(/risk/)).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /^2\./ })).not.toBeInTheDocument();

    const side = screen.getByRole('complementary');
    expect(within(side).getByRole('heading', { name: 'What happens next' })).toBeInTheDocument();
    expect(within(side).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Your request is saved and sent to your manager.',
      'Your manager reads the request and decides.',
      'If approved, access appears in Your requests and is removed automatically when it expires.',
    ]);
    expect(side).toHaveTextContent(
      'The AI review is advice for your manager. It never approves or rejects on its own.',
    );
    expect(side).not.toHaveTextContent(/checks it against/);

    await user.click(screen.getByRole('link', { name: '← Your requests' }));
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/requests$/);
  });

  it("step 2 lists the chosen system's levels with risk and maximum", async () => {
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: /^payments-db/ }));
    const step2 = screen.getByRole('group', { name: '2. Access level for payments-db' });
    const read = within(step2).getByRole('button', { name: /^Read-only/ });
    expect(read).toHaveTextContent('Read-only description.');
    expect(read).toHaveTextContent('Up to 14 days');
    expect(read).toHaveTextContent('Medium risk');
    expect(read).not.toHaveTextContent('Not available to contractors');

    // Flagged, but still selectable: the API decides.
    const admin = within(step2).getByRole('button', { name: /^Admin/ });
    expect(admin).toHaveTextContent('High risk');
    expect(admin).toHaveTextContent('Not available to contractors');
    expect(admin).toBeEnabled();
    await user.click(admin);
    expect(pressed(/^Admin/)).toBe(true);
  });

  it('duration chips: standard ones under the maximum, then the maximum', async () => {
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: /^payments-db/ }));
    await user.click(pick(/^Read-only/));
    expect(chips()).toEqual(['1 day', '3 days', '7 days', '14 days (maximum)']);
    expect(
      screen.getByText('Up to 14 days for this level. Access is removed automatically when it expires.'),
    ).toBeInTheDocument();

    await user.click(pick(/^Admin/));
    expect(chips()).toEqual(['1 day', '3 days', '7 days (maximum)']);

    await user.click(pick(/^AWS staging/));
    await user.click(pick(/^Developer/));
    expect(chips()).toEqual(['1 day', '3 days', '7 days', '14 days', '30 days', '60 days (maximum)']);

    await user.click(pick(/^GitHub/));
    await user.click(pick(/^Read/));
    expect(chips()).toEqual(['1 day', '3 days', '7 days', '14 days', '30 days', '90 days (maximum)']);
  });

  it('changing the system resets the level and the duration', async () => {
    const { user } = open();
    await fillIn(user);
    expect(pressed('7 days')).toBe(true);

    await user.click(pick(/^GitHub/));
    expect(screen.getByRole('group', { name: '2. Access level for GitHub' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '3. How long do you need it?' })).not.toBeInTheDocument();
    expect(pick('Submit request')).toBeDisabled();

    await user.click(pick(/^payments-db/));
    expect(pressed(/^Read-only/)).toBe(false);
    // The justification is kept.
    expect(textarea()).toHaveValue(GOOD);
  });

  it('a level with a lower maximum clears a duration that no longer fits', async () => {
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: /^payments-db/ }));
    await user.click(pick(/^Read-only/));
    await user.click(pick('14 days (maximum)'));
    await user.click(pick(/^Admin/));
    expect(chips().some((c) => c?.startsWith('14'))).toBe(false);
    expect(pick('Submit request')).toBeDisabled();
  });

  it('counts characters as you type (trimmed)', async () => {
    const { user } = open();
    await screen.findByRole('group', { name: '1. Choose a system' });
    expect(screen.getByTestId('char-count')).toHaveTextContent('0 / 1,000');
    await user.type(textarea(), '  abc ');
    expect(screen.getByTestId('char-count')).toHaveTextContent('3 / 1,000');
    expect(
      screen.getByText('20 to 1,000 characters. Mention a ticket or incident number if you have one.'),
    ).toBeInTheDocument();
  });

  it('Submit stays disabled until a level and a duration are chosen', async () => {
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: /^payments-db/ }));
    expect(pick('Submit request')).toBeDisabled();
    await user.click(pick(/^Read-only/));
    expect(pick('Submit request')).toBeDisabled();
    await user.click(pick('7 days'));
    expect(pick('Submit request')).toBeEnabled();
  });

  it('too short (trimmed): a quick message, nothing sent', async () => {
    const { user } = open();
    await fillIn(user, '   too short: 19 chars   ');
    await user.click(pick('Submit request'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Write between 20 and 1,000 characters. You have 19.',
    );
    expect(posts()).toHaveLength(0);
  });

  it('too long: a quick message, nothing sent', async () => {
    const { user } = open();
    await fillIn(user, 'x'.repeat(1001));
    expect(screen.getByTestId('char-count')).toHaveTextContent('1,001 / 1,000');
    await user.click(pick('Submit request'));
    expect(screen.getByRole('alert')).toHaveTextContent('You have 1,001.');
    expect(posts()).toHaveLength(0);
  });

  it('201: sends the request and lands on /requests with "REQ-n submitted"', async () => {
    const { user } = open();
    await fillIn(user, `  ${GOOD}  `);
    await user.click(pick('Submit request'));

    expect(await screen.findByText('REQ-482 submitted')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/requests$/);
    expect(posts()).toEqual([
      [
        '/requests',
        {
          method: 'POST',
          body: { accessLevelId: 'pdb-read', durationDays: 7, justification: GOOD },
        },
      ],
    ]);
  });

  it('409 duplicate: names the pending request from details', async () => {
    submitAnswer = () =>
      Promise.reject(
        // Object.assign, not a 4th argument: the real ApiError type has no
        // details until the maintainer adds it to api.ts.
        Object.assign(
          new ApiError(409, 'DUPLICATE_PENDING_REQUEST', 'You already have a pending request for this access level.'),
          { details: { requestId: 'r481', number: 481 } },
        ),
      );
    const { user } = open();
    await fillIn(user);
    await user.click(pick('Submit request'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You already have a pending request for this (REQ-481)',
    );
    expect(screen.queryByTestId('location')).not.toBeInTheDocument();
  });

  it('409 duplicate without details: the fallback message', async () => {
    submitAnswer = () =>
      Promise.reject(
        new ApiError(409, 'DUPLICATE_PENDING_REQUEST', 'You already have a pending request for this access level.'),
      );
    const { user } = open();
    await fillIn(user);
    await user.click(pick('Submit request'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^You already have a pending request for this\.$/,
    );
  });

  it.each([
    [422, 'NOT_REQUESTABLE_BY_CONTRACTORS', 'Contractors cannot request this access level.'],
    [422, 'DURATION_TOO_LONG', 'The duration is longer than this level allows.'],
    [400, 'VALIDATION_FAILED', 'Invalid body: justification is too short.'],
  ])('%i %s: shows the server message by the form', async (status, code, message) => {
    submitAnswer = () => Promise.reject(new ApiError(status, code, message));
    const { user } = open();
    await fillIn(user);
    await user.click(pick('Submit request'));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    // Still on the form, with the choices kept.
    expect(pressed(/^Read-only/)).toBe(true);
  });

  it('5xx: something went wrong', async () => {
    submitAnswer = () => Promise.reject(new ApiError(500, 'INTERNAL_ERROR', 'boom'));
    const { user } = open();
    await fillIn(user);
    await user.click(pick('Submit request'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('blocks a double submit: one POST while the first is in flight', async () => {
    let answer!: (value: unknown) => void;
    submitAnswer = () => new Promise((resolve) => (answer = resolve));
    const { user } = open();
    await fillIn(user);
    const button = pick('Submit request');
    await user.dblClick(button);
    await user.click(button);
    expect(posts()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Submitting…' })).toBeDisabled();

    answer({ request: { id: 'r482', number: 482 } });
    expect(await screen.findByText('REQ-482 submitted')).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
  });

  it('Cancel goes back to /requests without sending', async () => {
    const { user } = open();
    await fillIn(user);
    await user.click(pick('Cancel'));
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/requests$/);
    expect(posts()).toHaveLength(0);
  });
});
