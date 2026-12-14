import { useState, type FormEvent } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { ApiError } from '../api';
import { safeNext } from '../auth/safeNext';
import { useDemoLogin, useLogin } from '../auth/useAuthMutations';
import { useMe } from '../auth/useMe';
import { GENERIC_ERROR } from '../components/ErrorState';
import type { DemoPersona } from '../types';

const DEMO_ACCOUNTS: {
  persona: DemoPersona;
  name: string;
  initials: string;
  description: string;
  avatar: string;
}[] = [
  {
    persona: 'priya',
    name: 'Priya Shah',
    initials: 'PS',
    description: 'Requester · backend developer',
    avatar: 'bg-[#e6ecfb] text-[#1f3f99]',
  },
  {
    persona: 'tom',
    name: 'Tom Reyes',
    initials: 'TR',
    description: 'Approver · engineering manager',
    avatar: 'bg-[#e3f1e6] text-[#1f6b35]',
  },
  {
    persona: 'sam',
    name: 'Sam Okafor',
    initials: 'SO',
    description: 'Admin · security engineer',
    avatar: 'bg-[#fbeed6] text-[#7a4b00]',
  },
];

/** 4xx answers from the login routes carry a message written for people. */
function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500)
    return error.message;
  return GENERIC_ERROR;
}

function demoErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 404)
    return 'Demo mode is off';
  return loginErrorMessage(error);
}

/** docs/screens/login-with-demo-accounts.png */
export function LoginPage() {
  const [params] = useSearchParams();
  const me = useMe();
  const login = useLogin();
  const demoLogin = useDemoLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // The one place that leaves the login page after signing in: once ['me']
  // has data (already signed in, or the sign-in just refetched it).
  if (me.data) return <Navigate to={safeNext(params.get('next'))} replace />;

  const busy = login.isPending || demoLogin.isPending;

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    demoLogin.reset();
    login.mutate({ email, password });
  };

  const onDemo = (persona: DemoPersona) => {
    login.reset();
    demoLogin.mutate(persona);
  };

  return (
    <div className="flex min-h-screen flex-col items-center px-4 py-16">
      <header className="text-center">
        <h1 className="text-3xl font-bold">Access portal</h1>
        <p className="mt-2 text-muted">
          Request and approve access to company systems
        </p>
      </header>

      <div className="mt-8 w-full max-w-md">
        <form
          onSubmit={onSubmit}
          noValidate
          className="rounded-2xl border border-line bg-white p-8"
        >
          <h2 className="text-3xl font-bold">Sign in</h2>

          <label htmlFor="email" className="mt-6 block font-semibold">
            Work email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            placeholder="priya@acme.test"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-2 w-full rounded-lg border border-line px-4 py-3 outline-none focus:border-brand"
          />

          <label htmlFor="password" className="mt-5 block font-semibold">
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-2 w-full rounded-lg border border-line px-4 py-3 outline-none focus:border-brand"
          />

          {login.isError && (
            <p role="alert" className="mt-4 text-sm text-danger">
              {loginErrorMessage(login.error)}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="mt-6 w-full rounded-lg bg-brand py-3 text-lg font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {login.isPending ? 'Signing in…' : 'Sign in'}
          </button>

          <p className="mt-6 text-sm text-muted">
            Sign-ins are recorded in the audit log. After 5 failed attempts,
            sign-in is paused for 15 minutes.
          </p>
        </form>

        <section
          aria-labelledby="demo-heading"
          className="mt-6 rounded-2xl border border-dashed border-demo-line bg-demo p-6 text-demo-ink"
        >
          <h2 id="demo-heading" className="text-lg font-bold">
            Demo accounts
          </h2>
          <p className="mt-1">
            Sign in as one of three sample people, no password needed.
          </p>
          <ul className="mt-4 flex flex-col gap-3">
            {DEMO_ACCOUNTS.map((account) => (
              <li key={account.persona}>
                <button
                  type="button"
                  onClick={() => onDemo(account.persona)}
                  disabled={busy}
                  className="flex w-full items-center gap-4 rounded-xl border border-line bg-white px-4 py-3 text-left text-ink hover:border-brand disabled:opacity-60"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-semibold ${account.avatar}`}
                  >
                    {account.initials}
                  </span>
                  <span>
                    <span className="block font-semibold">{account.name}</span>
                    <span className="block text-muted">
                      {account.description}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {demoLogin.isError && (
            <p role="alert" className="mt-4 font-semibold">
              {demoErrorMessage(demoLogin.error)}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
