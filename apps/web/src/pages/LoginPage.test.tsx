import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api';
import { LocationProbe, renderRoutes } from '../test/render';
import type { ApiOptions } from '../api';
import { LoginPage } from './LoginPage';

vi.mock('../api', () => import('../test/fakeApi'));

const ME = {
  id: 'u1',
  name: 'Priya Shah',
  email: 'priya@acme.test',
  roles: ['requester'],
  permissions: ['request:read_own'],
};

/** Server state: signed in or not, and what the next login call answers. */
let signedIn: boolean;
let loginAnswer: () => Promise<unknown>;

beforeEach(() => {
  signedIn = false;
  loginAnswer = async () => {
    signedIn = true;
    return { user: ME };
  };
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path: string, _options?: ApiOptions) => {
    if (path === '/auth/me') {
      if (signedIn) return ME;
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    }
    if (path === '/auth/login' || path === '/auth/demo-login') return loginAnswer();
    throw new Error(`unexpected call ${path}`);
  });
});

const open = (at = '/login') =>
  renderRoutes(
    [
      { path: '/login', element: <LoginPage /> },
      { path: '*', element: <LocationProbe /> },
    ],
    { at },
  );

async function signInWithPassword(user: ReturnType<typeof open>['user']) {
  await user.type(screen.getByLabelText('Work email'), 'priya@acme.test');
  await user.type(screen.getByLabelText('Password'), 'pw-123456');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('LoginPage', () => {
  it('matches the screen: headings, fields and demo accounts', async () => {
    open();
    expect(screen.getByRole('heading', { name: 'Access portal' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toHaveAttribute('placeholder', 'priya@acme.test');
    expect(screen.getByRole('button', { name: /Priya Shah/ })).toHaveTextContent(
      'Requester · backend developer',
    );
    expect(screen.getByRole('button', { name: /Tom Reyes/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sam Okafor/ })).toBeInTheDocument();
    expect(screen.queryByText(/resets every night/)).not.toBeInTheDocument();
  });

  it('signs in with email and password, then goes to /requests', async () => {
    const { user } = open();
    await signInWithPassword(user);
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/requests$/);
    expect(api).toHaveBeenCalledWith('/auth/login', {
      method: 'POST',
      body: { email: 'priya@acme.test', password: 'pw-123456' },
    });
  });

  it('returns to ?next when it is an internal path', async () => {
    const { user } = open('/login?next=%2Fapprovals%3Ftab%3D1');
    await signInWithPassword(user);
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/approvals\?tab=1$/);
  });

  it('ignores ?next=//evil.com and goes to /requests', async () => {
    const { user } = open('/login?next=//evil.com');
    await signInWithPassword(user);
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/requests$/);
  });

  it('wrong password: shows the server message and stays', async () => {
    loginAnswer = () =>
      Promise.reject(new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.'));
    const { user } = open();
    await signInWithPassword(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(screen.queryByTestId('location')).not.toBeInTheDocument();
  });

  it('locked out: shows the 429 message', async () => {
    loginAnswer = () =>
      Promise.reject(
        new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed attempts. Try again in 15 minutes.'),
      );
    const { user } = open();
    await signInWithPassword(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many failed attempts');
  });

  it('server error: something went wrong', async () => {
    loginAnswer = () => Promise.reject(new ApiError(500, 'INTERNAL_ERROR', 'boom'));
    const { user } = open();
    await signInWithPassword(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('network failure: something went wrong', async () => {
    loginAnswer = () => Promise.reject(new ApiError(0, 'NETWORK_ERROR', 'Failed to fetch'));
    const { user } = open();
    await signInWithPassword(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('a demo button signs in as that persona', async () => {
    const { user } = open('/login?next=/approvals');
    await user.click(screen.getByRole('button', { name: /Tom Reyes/ }));
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/approvals$/);
    expect(api).toHaveBeenCalledWith('/auth/demo-login', {
      method: 'POST',
      body: { persona: 'tom' },
    });
  });

  it('demo login 404: "Demo mode is off"', async () => {
    loginAnswer = () => Promise.reject(new ApiError(404, 'NOT_FOUND', 'Not found.'));
    const { user } = open();
    await user.click(screen.getByRole('button', { name: /Sam Okafor/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Demo mode is off');
  });

  it('already signed in: goes straight to ?next', async () => {
    signedIn = true;
    open('/login?next=/requests/new');
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/requests\/new$/);
  });

  it('after signing in, drops cached data from before (a previous user)', async () => {
    const { user, client } = open();
    client.setQueryData(['requests'], ['someone else’s request']);
    await signInWithPassword(user);
    await screen.findByTestId('location');
    expect(client.getQueryData(['requests'])).toBeUndefined();
  });
});
