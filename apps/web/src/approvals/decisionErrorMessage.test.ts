// Written before decisionErrorMessage (slice 9, decision 6): these fail until
// the maintainer replaces the stub.
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api';
import { decisionErrorMessage } from './decisionErrorMessage';

vi.mock('../api', () => import('../test/fakeApi'));

const GENERIC = 'Something went wrong. Try again.';
const SERVER = 'The server message.';

const message = (
  status: number,
  code: string,
  details?: Record<string, unknown>,
) => decisionErrorMessage(new ApiError(status, code, SERVER, details));

describe('decisionErrorMessage', () => {
  it.each([
    [409, 'ALREADY_DECIDED', 'Someone else has already decided this request.'],
    [
      409,
      'STALE_VERSION',
      'This request changed while you were looking at it. The list has been refreshed; check it and try again.',
    ],
    [409, 'REQUEST_NOT_PENDING', 'The requester cancelled this request.'],
    [404, 'NOT_FOUND', 'This request is no longer waiting for your decision.'],
    [403, 'SELF_APPROVAL', "You can't decide your own request."],
    [403, 'FORBIDDEN', 'You no longer have permission to decide requests.'],
  ])('%i %s', (status, code, expected) => {
    expect(message(status, code)).toBe(expected);
  });

  it('422: the blocker message', () => {
    const blockers = [{ code: 'DURATION_TOO_LONG', message: 'Too long.' }];
    expect(message(422, 'DURATION_TOO_LONG', { blockers })).toBe('Too long.');
  });

  it('422: several blocker messages, joined with a space, in order', () => {
    const blockers = [
      { code: 'DURATION_TOO_LONG', message: 'Too long.' },
      { code: 'SECURITY_SIGNOFF_REQUIRED', message: 'Needs sign-off.' },
    ];
    expect(message(422, 'DURATION_TOO_LONG', { blockers })).toBe(
      'Too long. Needs sign-off.',
    );
  });

  it.each([
    ['no details', undefined],
    ['no blockers in details', {}],
    ['empty blockers', { blockers: [] }],
    ['blockers not an array', { blockers: 'nope' }],
    ['blockers without a message', { blockers: [null, {}, { message: 3 }] }],
  ])('422 with %s: the server message', (_name, details) => {
    expect(message(422, 'DURATION_TOO_LONG', details)).toBe(SERVER);
  });

  it('400: the server message', () => {
    expect(message(400, 'VALIDATION_FAILED')).toBe(SERVER);
  });

  it.each([
    [500, 'INTERNAL_ERROR'],
    [503, 'UNKNOWN'],
    [0, 'NETWORK_ERROR'],
    [409, 'SOME_NEW_CODE'],
  ])('%i %s: generic, never the server text', (status, code) => {
    expect(message(status, code)).toBe(GENERIC);
  });

  it.each([
    ['a plain Error', new Error('x is undefined')],
    ['a string', 'boom'],
    ['null', null],
    ['undefined', undefined],
  ])('%s: generic', (_name, error) => {
    expect(decisionErrorMessage(error)).toBe(GENERIC);
  });
});
