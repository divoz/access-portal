import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api';
import type { AuditQuery } from '../audit/filters';
import { auditEvent, REQUEST_ID, TOM } from '../test/auditEvents';
import { LocationProbe, renderRoutes } from '../test/render';
import type { AuditEvent, AuditEventsPage } from '../types';
import { AuditPage } from './AuditPage';

vi.mock('../api', () => import('../test/fakeApi'));
// Passes its arguments through instead of building the real query string, so
// these tests check the page and not auditSearchParams, which has its own.
// AuditPage.wiring.test.tsx uses the real one.
vi.mock('../audit/auditSearchParams', () => ({
  auditSearchParams: (filters: AuditQuery) =>
    new URLSearchParams({ fake: JSON.stringify(filters) }),
}));

let answer: (query: AuditQuery) => Promise<AuditEventsPage>;
const page = (events: AuditEvent[], nextCursor: string | null = null) =>
  Promise.resolve({ events, nextCursor });

beforeEach(() => {
  answer = () => page([auditEvent('e1')]);
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path) => answer(queryOf(path)));
});

function queryOf(path: string): AuditQuery {
  const url = new URL(path, 'http://x');
  expect(url.pathname).toBe('/admin/audit-events');
  return JSON.parse(url.searchParams.get('fake')!) as AuditQuery;
}
const calls = () => vi.mocked(api).mock.calls.map(([path]) => queryOf(path));

const open = (at = '/admin/audit') =>
  renderRoutes(
    [
      {
        path: '/admin/audit',
        element: (
          <>
            <AuditPage />
            <LocationProbe />
          </>
        ),
      },
    ],
    { at },
  );

/** The page's URL query, as an object. */
const urlQuery = () => {
  const text = screen.getByTestId('location').textContent ?? '';
  return Object.fromEntries(new URL(text, 'http://x').searchParams);
};
const rows = async () => {
  const table = await screen.findByRole('table');
  return within(table).getAllByRole('row').slice(1);
};
const button = (name: string) => screen.findByRole('button', { name });
const ACTOR_BUTTON = 'Filter by actor Tom Reyes';
const TARGET_BUTTON = 'Filter by target request 3f2a8c1e…';

describe('the table', () => {
  it('shows each event in the order of the API', async () => {
    answer = () =>
      page([
        auditEvent('e1'),
        auditEvent('e2', {
          actorType: 'system',
          actor: null,
          action: 'grant.created',
          targetType: 'access_grant',
        }),
        auditEvent('e3', {
          actorType: 'anonymous',
          actor: null,
          action: 'login.failed',
          targetType: 'email',
          targetId: 'priya@acme.test',
          metadata: { reason: 'wrong_password' },
        }),
      ]);
    open();
    const cells = (await rows()).map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    );
    expect(cells).toEqual([
      [
        '31 Oct, 18:20',
        'Filter by actor Tom ReyesPerson',
        'decision.approved',
        TARGET_BUTTON,
        'request: REQ-481',
      ],
      [
        '31 Oct, 18:20',
        'SystemSystem',
        'grant.created',
        'Filter by target grant 3f2a8c1e…',
        'request: REQ-481',
      ],
      [
        '31 Oct, 18:20',
        'UnknownLogin',
        'login.failed',
        'Filter by target email priya@acme.test',
        'reason: wrong_password',
      ],
    ]);
    expect(
      screen.getByText('Showing 3 events. Newest first.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Entries can't be edited or deleted: the database refuses it.",
      ),
    ).toBeInTheDocument();
  });

  it('shows HTML in metadata as text', async () => {
    const html = '<img src=x onerror="alert(1)">';
    answer = () => page([auditEvent('e1', { metadata: { comment: html } })]);
    const { container } = open();
    expect(await screen.findByText(`comment: ${html}`)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('says so when nothing matches', async () => {
    answer = () => page([]);
    open();
    expect(
      await screen.findByText('No events match these filters.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('filters', () => {
  it('asks for the last 7 days by default', async () => {
    open();
    await rows();
    expect(calls()).toEqual([{ range: '7d' }]);
    expect(screen.getByLabelText('Date range')).toHaveValue('7d');
    expect(screen.getByLabelText('Action')).toHaveValue('');
  });

  it('clicking an actor filters by it, and the chip removes it', async () => {
    const { user } = open();
    await user.click(await button(ACTOR_BUTTON));
    expect(urlQuery()).toEqual({ actorId: TOM, actorName: 'Tom Reyes' });
    await waitFor(() =>
      expect(calls().at(-1)).toEqual({ range: '7d', actorId: TOM }),
    );

    await user.click(await button('Remove filter Actor: Tom Reyes'));
    expect(urlQuery()).toEqual({});
    expect(screen.queryByRole('button', { name: /^Remove filter/ })).toBeNull();
  });

  it('clicking a target filters by it, and the chip removes it', async () => {
    const { user } = open();
    await user.click(await button(TARGET_BUTTON));
    const target = { targetType: 'access_request', targetId: REQUEST_ID };
    expect(urlQuery()).toEqual(target);
    await waitFor(() =>
      expect(calls().at(-1)).toEqual({ range: '7d', ...target }),
    );

    await user.click(await button('Remove filter Target: request 3f2a8c1e…'));
    expect(urlQuery()).toEqual({});
  });

  it('combines filters, and Back undoes the last one', async () => {
    const { user, router } = open();
    await user.selectOptions(screen.getByLabelText('Action'), 'Decisions');
    await user.selectOptions(
      screen.getByLabelText('Date range'),
      'Last 30 days',
    );
    await user.click(await button(ACTOR_BUTTON));
    expect(urlQuery()).toEqual({
      action: 'decision.',
      range: '30d',
      actorId: TOM,
      actorName: 'Tom Reyes',
    });
    await waitFor(() =>
      expect(calls().at(-1)).toEqual({
        action: 'decision.',
        range: '30d',
        actorId: TOM,
      }),
    );

    await router.navigate(-1);
    await waitFor(() =>
      expect(urlQuery()).toEqual({ action: 'decision.', range: '30d' }),
    );
  });

  it('opens a shared link with its filters', async () => {
    open(
      `/admin/audit?action=login.&range=all&targetType=email&targetId=priya%40acme.test`,
    );
    await rows();
    expect(calls()).toEqual([
      {
        action: 'login.',
        range: 'all',
        targetType: 'email',
        targetId: 'priya@acme.test',
      },
    ]);
    expect(screen.getByLabelText('Action')).toHaveValue('login.');
    expect(screen.getByLabelText('Date range')).toHaveValue('all');
    expect(
      await button('Remove filter Target: email priya@acme.test'),
    ).toBeInTheDocument();
  });

  it('shows an action from the URL that the select does not offer', async () => {
    open('/admin/audit?action=decision.approved');
    await rows();
    expect(screen.getByLabelText('Action')).toHaveValue('decision.approved');
  });

  it('names the actor from the events, not from the URL', async () => {
    open(`/admin/audit?actorId=${TOM}&actorName=Sam%20Okafor`);
    await rows();
    expect(await button('Remove filter Actor: Tom Reyes')).toBeInTheDocument();
    expect(screen.queryByText(/Sam Okafor/)).toBeNull();
  });

  it('falls back to the name in the URL when there are no events', async () => {
    answer = () => page([]);
    open(`/admin/audit?actorId=${TOM}&actorName=Tom%20Reyes`);
    await screen.findByText('No events match these filters.');
    expect(await button('Remove filter Actor: Tom Reyes')).toBeInTheDocument();
  });
});

describe('Load older events', () => {
  it('sends the cursor with the same filters and adds the rows', async () => {
    answer = ({ cursor }) =>
      cursor === 'c1'
        ? page([auditEvent('e2', { action: 'request.created' })])
        : page([auditEvent('e1')], 'c1');
    const { user } = open('/admin/audit?range=30d');
    await user.click(await button('Load older events'));
    await waitFor(async () => expect(await rows()).toHaveLength(2));
    expect(calls()).toEqual([{ range: '30d' }, { range: '30d', cursor: 'c1' }]);
    // The last page: nothing older.
    expect(
      screen.queryByRole('button', { name: 'Load older events' }),
    ).toBeNull();
  });

  it('keeps the rows when it fails', async () => {
    answer = ({ cursor }) =>
      cursor
        ? Promise.reject(new ApiError(404, 'NOT_FOUND', 'x'))
        : page([auditEvent('e1')], 'c1');
    const { user } = open();
    await user.click(await button('Load older events'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not found');
    expect(await rows()).toHaveLength(1);
  });
});

describe('errors', () => {
  it("400: shows the server's message, and the filters still work", async () => {
    answer = ({ actorId }) =>
      actorId
        ? Promise.reject(
            new ApiError(400, 'VALIDATION_FAILED', 'Invalid query: actorId.'),
          )
        : page([auditEvent('e1')]);
    const { user } = open('/admin/audit?actorId=nope');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid query: actorId.',
    );
    await user.click(await button('Remove filter Actor: nope'));
    expect(await rows()).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("403: says you don't have access, without the filters", async () => {
    answer = () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'x'));
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You don't have access to this",
    );
    expect(screen.queryByLabelText('Action')).toBeNull();
  });
});
