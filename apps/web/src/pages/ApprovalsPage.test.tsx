import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, type ApiOptions } from '../api';
import { approvalRequest } from '../test/approvals';
import { renderRoutes } from '../test/render';
import type { ApprovalRequest, DecisionBody } from '../types';
import { ApprovalsPage } from './ApprovalsPage';

// Failed decisions use the real decisionErrorMessage, so the tests under "a
// failed decision" fail until the maintainer has written it.
vi.mock('../api', () => import('../test/fakeApi'));

const SIGNOFF = 'This access level needs Security sign-off.';
const TOO_LONG = 'This access level can be granted for at most 7 days.';

/** Blocked, by a contractor. */
const leo = () =>
  approvalRequest(478, {
    requester: {
      id: 'leo',
      name: 'Leo Martins',
      jobTitle: 'QA engineer',
      team: 'Payments',
      employmentType: 'contractor',
      startedAt: '2026-03-02T00:00:00.000Z',
    },
    system: { id: 's2', name: 'AWS production' },
    level: {
      id: 'l2',
      name: 'Admin',
      riskLevel: 'high',
      requiresSecuritySignoff: true,
    },
    durationDays: 30,
    blockers: [
      { code: 'DURATION_TOO_LONG', message: TOO_LONG },
      { code: 'SECURITY_SIGNOFF_REQUIRED', message: SIGNOFF },
    ],
  });
const priya = (overrides: Partial<ApprovalRequest> = {}) =>
  approvalRequest(481, overrides);

/** The fake server: the queue, and the answer to a decision. */
let queue: ApprovalRequest[];
let decisionAnswer: (id: string, body: DecisionBody) => Promise<unknown>;

beforeEach(() => {
  queue = [priya(), leo()];
  decisionAnswer = async (id, body) => {
    const r = queue.find((x) => x.id === id)!;
    queue = queue.filter((x) => x !== r);
    return {
      request: { id, number: r.number, status: body.outcome },
      grant: null,
    };
  };
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(
    async (path: string, options?: ApiOptions) => {
      if (path === '/approvals') return { requests: structuredClone(queue) };
      const id = /^\/requests\/(\w+)\/decision$/.exec(path)?.[1];
      if (id && options?.method === 'POST') {
        return decisionAnswer(id, options.body as DecisionBody);
      }
      throw new Error(`unexpected call ${path}`);
    },
  );
});

const open = (at = '/approvals') =>
  renderRoutes([{ path: '/approvals/:id?', element: <ApprovalsPage /> }], {
    at,
  });

const posts = () =>
  vi.mocked(api).mock.calls.filter(([, o]) => o?.method === 'POST');
const queueLoads = () =>
  vi.mocked(api).mock.calls.filter(([p]) => p === '/approvals').length;
const button = (name: 'Approve' | 'Reject') =>
  screen.getByRole('button', { name });
const findButton = (name: 'Approve' | 'Reject') =>
  screen.findByRole('button', { name });
const comment = () => screen.getByRole('textbox', { name: 'Your comment' });
const PRIYA_TITLE = 'Priya Shah wants read-only access to payments-db';
const LEO_TITLE = 'Leo Martins wants admin access to AWS production';
const findTitle = (name: string) =>
  screen.findByRole('heading', { level: 2, name });

describe('the list', () => {
  it('shows each request in the order of the API, with its badges', async () => {
    open();
    const list = await screen.findByRole('list', {
      name: 'Requests waiting for your decision',
    });
    const [first, second, ...rest] = within(list).getAllByRole('link');
    expect(rest).toEqual([]);
    expect(first).toHaveTextContent('Priya Shah');
    expect(first).toHaveTextContent('payments-db · Read-only · 7 days');
    expect(first).toHaveTextContent('AI: queued');
    expect(first).not.toHaveTextContent('Blocked');
    expect(second).toHaveTextContent('Leo Martins');
    expect(second).toHaveTextContent('AWS production · Admin · 30 days');
    expect(second).toHaveTextContent('Blocked');
  });

  it('empty: says so, and shows no form', async () => {
    queue = [];
    const { router } = open();
    expect(
      await screen.findByText('Nothing is waiting for your decision.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(router.state.location.pathname).toBe('/approvals');
  });

  it('403: no access', async () => {
    vi.mocked(api).mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'No.'));
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You don't have access to this",
    );
  });
});

describe('selection by URL', () => {
  it('/approvals goes to the first request, replacing the history entry', async () => {
    const { router } = open();
    expect(await findTitle(PRIYA_TITLE)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/approvals/r481');
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('/approvals/:id opens that request and marks it in the list', async () => {
    open('/approvals/r478');
    expect(await findTitle(LEO_TITLE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Leo Martins/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      screen.getByRole('link', { name: /Priya Shah/ }),
    ).not.toHaveAttribute('aria-current');
  });

  it('a click opens another request, with an empty comment', async () => {
    const { user, router } = open();
    await findTitle(PRIYA_TITLE);
    await user.type(comment(), 'About Priya');
    await user.click(screen.getByRole('link', { name: /Leo Martins/ }));
    expect(await findTitle(LEO_TITLE)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/approvals/r478');
    expect(comment()).toHaveValue('');
  });

  it('an id that is not in the list: a message and a link back', async () => {
    const { user } = open('/approvals/r999');
    expect(
      await screen.findByText('This request is no longer waiting for you'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    await user.click(screen.getByRole('link', { name: 'Back to approvals' }));
    expect(await findTitle(PRIYA_TITLE)).toBeInTheDocument();
  });

  it('a refetch that drops the open request never swaps in another one', async () => {
    const { client } = open();
    await findTitle(PRIYA_TITLE);
    queue = [leo()];
    await act(() => client.invalidateQueries({ queryKey: ['approvals'] }));
    expect(
      await screen.findByText('This request is no longer waiting for you'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: LEO_TITLE })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
});

describe('the detail', () => {
  it('shows the facts, and that there is no AI review yet', async () => {
    open();
    await findTitle(PRIYA_TITLE);
    expect(
      screen.getByText(
        'Backend developer · Payments team · Employee since 2024',
      ),
    ).toBeInTheDocument();
    const fact = (term: string) =>
      screen.getByText(term, { selector: 'dt' }).nextElementSibling;
    expect(fact('System')).toHaveTextContent(/^payments-db$/);
    expect(fact('Access level')).toHaveTextContent(/^Read-only$/);
    expect(fact('Duration')).toHaveTextContent(/^7 days$/);
    expect(fact('Risk')).toHaveTextContent(/^Medium$/);
    expect(
      screen.getByText('Justification, written by Priya'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'AI review: not available yet. You decide on the facts above.',
      ),
    ).toBeInTheDocument();
  });

  it('a contractor', async () => {
    open('/approvals/r478');
    expect(
      await screen.findByText('QA engineer · Payments team · Contractor'),
    ).toBeInTheDocument();
  });

  it('the start year is the UTC one, in any time zone', async () => {
    // A local-time reading would say 2023 west of Greenwich.
    vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2023);
    const { requester } = priya();
    queue = [
      priya({
        requester: { ...requester, startedAt: '2024-01-01T00:00:00.000Z' },
      }),
    ];
    open();
    expect(await screen.findByText(/Employee since 2024/)).toBeInTheDocument();
  });

  it('the justification is plain text: no HTML, line breaks kept', async () => {
    const text =
      'Line one\n<script>alert(1)</script>\n<img src=x onerror=alert(1)>';
    queue = [priya({ justification: text })];
    const { container } = open();
    const box = await screen.findByTestId('justification');
    expect(box.textContent).toBe(text);
    expect(box).toHaveClass('whitespace-pre-wrap');
    expect(container.querySelector('script, img')).toBeNull();
  });
});

describe('the form', () => {
  it.each(['', '   '])('rejecting needs a comment (%j)', async (typed) => {
    const { user } = open();
    await findButton('Reject');
    if (typed) await user.type(comment(), typed);
    await user.click(button('Reject'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Write a comment to reject.',
    );
    expect(posts()).toEqual([]);
  });

  it('at most 1,000 characters after trimming', async () => {
    const { user } = open();
    await findButton('Approve');
    await user.click(comment());
    await user.paste('a'.repeat(1001));
    await user.click(button('Approve'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Write at most 1,000 characters. You have 1,001.',
    );
    expect(posts()).toEqual([]);

    await user.clear(comment());
    await user.paste(`  ${'a'.repeat(1000)}  `);
    await user.click(button('Approve'));
    expect(await screen.findByText('REQ-481 approved')).toBeInTheDocument();
    expect(posts()[0][1]?.body).toMatchObject({ comment: 'a'.repeat(1000) });
  });

  it('blockers: shows each message, disables Approve, Reject still works', async () => {
    const { user } = open('/approvals/r478');
    expect(await findButton('Approve')).toBeDisabled();
    expect(screen.getByText(TOO_LONG)).toBeInTheDocument();
    expect(screen.getByText(SIGNOFF)).toBeInTheDocument();
    await user.type(comment(), 'Ask the platform team.');
    await user.click(button('Reject'));
    expect(await screen.findByText('REQ-478 rejected')).toBeInTheDocument();
  });
});

describe('a successful decision', () => {
  it('approve without a comment: posts the version, then opens the next request', async () => {
    const { user, router, client } = open();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await user.click(await findButton('Approve'));

    expect(await screen.findByText('REQ-481 approved')).toBeInTheDocument();
    expect(await findTitle(LEO_TITLE)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/approvals/r478');
    expect(screen.queryByRole('link', { name: /Priya Shah/ })).toBeNull();
    expect(posts()).toHaveLength(1);
    expect(posts()[0][0]).toBe('/requests/r481/decision');
    // As sent: JSON leaves out an undefined comment.
    expect(JSON.parse(JSON.stringify(posts()[0][1]?.body))).toEqual({
      outcome: 'approved',
      rowVersion: 1,
    });
    expect(invalidate.mock.calls.map(([f]) => f?.queryKey)).toEqual(
      expect.arrayContaining([['approvals'], ['requests'], ['grants']]),
    );
  });

  it('reject with a comment: posts it trimmed', async () => {
    const { user } = open();
    await findButton('Reject');
    await user.type(comment(), '  Use the replica.  ');
    await user.click(button('Reject'));
    expect(await screen.findByText('REQ-481 rejected')).toBeInTheDocument();
    expect(posts()[0][1]?.body).toEqual({
      outcome: 'rejected',
      comment: 'Use the replica.',
      rowVersion: 1,
    });
  });

  it('the message goes away when another request is opened', async () => {
    const { user } = open();
    await user.click(await findButton('Approve'));
    await screen.findByText('REQ-481 approved');
    await user.click(await screen.findByRole('link', { name: /Leo Martins/ }));
    expect(screen.queryByText('REQ-481 approved')).toBeNull();
  });

  it('the last one: the list is empty', async () => {
    queue = [priya()];
    const { user } = open();
    await user.click(await findButton('Approve'));
    expect(
      await screen.findByText('Nothing is waiting for your decision.'),
    ).toBeInTheDocument();
    expect(screen.getByText('REQ-481 approved')).toBeInTheDocument();
  });

  it('while sending: both buttons disabled, and a double click sends one POST', async () => {
    let finish!: () => void;
    const answer = decisionAnswer;
    decisionAnswer = async (id, body) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return answer(id, body);
    };
    const { user } = open();
    await user.dblClick(await findButton('Approve'));
    await waitFor(() => expect(button('Approve')).toBeDisabled());
    expect(button('Reject')).toBeDisabled();
    expect(posts()).toHaveLength(1);
    finish();
    expect(await screen.findByText('REQ-481 approved')).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
  });

  it('two clicks in the same tick, before React re-renders, send one POST', async () => {
    open();
    const approve = await findButton('Approve');
    act(() => {
      approve.click();
      approve.click();
    });
    expect(await screen.findByText('REQ-481 approved')).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
  });

  it('does not leave another request opened while sending', async () => {
    let finish!: () => void;
    const answer = decisionAnswer;
    decisionAnswer = async (id, body) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return answer(id, body);
    };
    queue = [approvalRequest(470), priya(), leo()];
    const { user, router } = open('/approvals/r481');
    await user.click(await findButton('Approve'));
    await user.click(screen.getByRole('link', { name: /Leo Martins/ }));
    await findTitle(LEO_TITLE);
    finish();
    expect(await screen.findByText('REQ-481 approved')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/approvals/r478');
  });
});

describe('a failed decision', () => {
  const fail = (error: unknown, serverChange: () => void = () => {}) => {
    decisionAnswer = async () => {
      serverChange();
      throw error;
    };
  };
  const gone = () => {
    queue = [leo()];
  };

  it.each([
    [
      '409 ALREADY_DECIDED',
      new ApiError(409, 'ALREADY_DECIDED', 'x'),
      'Someone else has already decided this request.',
    ],
    [
      '409 REQUEST_NOT_PENDING',
      new ApiError(409, 'REQUEST_NOT_PENDING', 'x'),
      'The requester cancelled this request.',
    ],
    [
      '404',
      new ApiError(404, 'NOT_FOUND', 'x'),
      'This request is no longer waiting for your decision.',
    ],
  ])(
    '%s: the message stays after the request has left the list',
    async (_name, error, text) => {
      fail(error, gone);
      const { user } = open();
      await user.click(await findButton('Approve'));
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(
        await screen.findByText('This request is no longer waiting for you'),
      ).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('REQ-481');
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Priya Shah/ })).toBeNull();
    },
  );

  it.each([
    [
      '403 SELF_APPROVAL',
      new ApiError(403, 'SELF_APPROVAL', 'x'),
      "You can't decide your own request.",
    ],
    [
      '403 FORBIDDEN',
      new ApiError(403, 'FORBIDDEN', 'x'),
      'You no longer have permission to decide requests.',
    ],
    [
      '400',
      new ApiError(400, 'VALIDATION_FAILED', 'The comment is too long.'),
      'The comment is too long.',
    ],
    [
      '500',
      new ApiError(500, 'INTERNAL_ERROR', 'x'),
      'Something went wrong. Try again.',
    ],
    [
      'network failure',
      new ApiError(0, 'NETWORK_ERROR', 'x'),
      'Something went wrong. Try again.',
    ],
  ])('%s: shows the message and refreshes', async (_name, error, text) => {
    fail(error);
    const { user } = open();
    const approve = await findButton('Approve');
    const before = queueLoads();
    await user.click(approve);
    expect(await screen.findByText(text)).toBeInTheDocument();
    await waitFor(() => expect(queueLoads()).toBe(before + 1));
    expect(posts()).toHaveLength(1);
  });

  it('422: shows the message, and the refreshed blockers disable Approve', async () => {
    const blockers = [
      { code: 'ALREADY_HAS_ACCESS', message: 'Already has access.' },
    ];
    fail(new ApiError(422, 'ALREADY_HAS_ACCESS', 'x', { blockers }), () => {
      queue = [priya({ blockers }), leo()];
    });
    const { user } = open();
    await user.click(await findButton('Approve'));
    expect(
      await within(await screen.findByRole('alert')).findByText(
        'Already has access.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(button('Approve')).toBeDisabled());
  });

  it('409 STALE_VERSION: never retried on its own; a new click sends the new version', async () => {
    const answer = decisionAnswer;
    fail(new ApiError(409, 'STALE_VERSION', 'x'), () => {
      queue = [priya({ rowVersion: 2, durationDays: 3 }), leo()];
      decisionAnswer = answer;
    });
    const { user } = open();
    await findButton('Approve');
    await user.type(comment(), 'Fine by me.');
    await user.click(button('Approve'));

    expect(
      await screen.findByText(
        'This request changed while you were looking at it. The list has been refreshed; check it and try again.',
      ),
    ).toBeInTheDocument();
    // The refreshed request is on screen, the comment is kept...
    expect(
      await screen.findByText('payments-db · Read-only · 3 days'),
    ).toBeInTheDocument();
    expect(comment()).toHaveValue('Fine by me.');
    // ...and nothing is sent again, even after a while.
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(posts()).toHaveLength(1);

    await user.click(button('Approve'));
    expect(await screen.findByText('REQ-481 approved')).toBeInTheDocument();
    expect(posts()).toHaveLength(2);
    expect(posts()[1][1]?.body).toEqual({
      outcome: 'approved',
      comment: 'Fine by me.',
      rowVersion: 2,
    });
  });
});
