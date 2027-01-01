<!-- These are icon options: (▫️,▸,◦,✅,🔄,·,→,➖,☑️,✨,🚀,🔍,🔑,📦,🛠️,🔧,🟨,💥,🧩,❗️,❌,🔚,🧠) -->
<!--  ![WIP](https://img.shields.io/badge/status-in--progress-yellow) -->

# Access Request Portal

![WIP](https://img.shields.io/badge/status-in--progress-yellow)

Employees request access to company systems. An AI agent investigates each
request against company policy and recommends a decision; a manager makes
the final call. Built with RBAC, audit logging and prompt-injection defences.

**Status:** Milestone 3 of 8 (frontend): done

Milestone 2, core backend (done):

- [x] Schema
- [x] Login and sessions
- [x] Deny-by-default RBAC
- [x] Requests
- [x] Approvals and grants
- [x] Audit log and expiry

Milestone 3, frontend (done):

- [x] Sign in, layout and sign out
- [x] Your requests and new request
- [x] Approval queue and request detail
- [x] Audit log screen, NestJS serving the app

**Stack:** NestJS, PostgreSQL, Prisma, Zod, Vitest, React, Vite, TanStack Query,
Tailwind. Coming: Anthropic API, AWS + Terraform

## How it works

- **Requester** asks for access to a system (e.g. GitHub admin, production database)
- **AI agent** reviews the request against company policy and recommends a decision
- **Approver** (the requester's manager) makes the final call
- **Admin** oversees: audit log, agent traces, revoking access

The AI advises, the manager decides, the system grants, the admin oversees.

## Run locally

Requires Node 24 and Docker Desktop.

```bash
docker compose up -d
npm install
cd apps/api
cp .env.example .env      # then set SEED_PASSWORD (at least 8 characters)
npx prisma migrate dev
npx prisma db seed
cd ../..
npm run dev:api
```

The API runs at http://localhost:4000/api/v1.
Check http://localhost:4000/healthz.

In a second terminal, start the web app:

```bash
npm run dev:web
```

Open http://localhost:5173. Vite forwards `/api` to the API (set `API_PORT`
if the API isn't on 4000), so the browser only ever talks to one origin. Use
Chrome, Edge or Firefox: the session cookie is `Secure`, and Safari won't
store a `Secure` cookie on http://localhost.

Every seeded user (for example `priya@acme.test`, `tom@acme.test`,
`sam@acme.test`) signs in with the `SEED_PASSWORD` you chose:

```bash
curl -i -X POST http://localhost:4000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"priya@acme.test","password":"<your SEED_PASSWORD>"}'
```

Set `DEMO_MODE=true` in `apps/api/.env` to enable one-click sign-in as Priya,
Tom or Sam (`POST /api/v1/auth/demo-login` with `{"persona":"priya"}`). The
app refuses to start with demo mode on in production unless
`ALLOW_DEMO_IN_PRODUCTION=true`.

The API runs a background job every 5 minutes that closes expired grants and
deletes old login attempts and sessions. Set `EXPIRY_JOB_ENABLED=false` in
`apps/api/.env` to turn it off. The audit log is append-only: the database
refuses any `UPDATE`, `DELETE` or `TRUNCATE` on `audit_events`.

### Run the built app

One server, one origin: NestJS serves the built React app next to the API.

```bash
npm run build      # the web app, then the API
npm start          # production mode
```

Open http://localhost:4000. Both dev servers can be off. The database must be
running, migrated and seeded, as above.

`npm start` sets `NODE_ENV=production`, so with `DEMO_MODE=true` the app refuses
to start. To use the one-click sign-in locally anyway, add
`ALLOW_DEMO_IN_PRODUCTION=true` to `apps/api/.env`.

The API looks for `apps/web/dist` when it starts and logs whether it found it.
`npm run dev:api` serves it too, on port 4000: that copy is only as new as your
last build, so use http://localhost:5173 while developing.

After pulling changes, run `npx prisma migrate dev` and `npx prisma db seed`
again in `apps/api`: permissions are created by the seed, so a new permission
(for example `request:decide_unmanaged`) only exists once it has run.

## Tests

```bash
npm test                                   # unit tests (API and web)
npm run test:e2e --workspace apps/api      # integration tests, need Postgres running and seeded
```

## Docs

- [System design](docs/system-design.md)
- [UI screens](docs/screens)
