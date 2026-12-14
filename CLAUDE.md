# Access Request Portal — rules for Claude Code

- Source of truth: docs/system-design.md (schema, API, RBAC). Don't invent tables or endpoints.
- Stack: NestJS 12 (ESM, relative imports end in .js), Prisma 6, Postgres 16, Zod, Vitest.
- Work in small slices. One slice = one branch = one PR. Stop and summarise when done.
- Every endpoint declares a permission; routes are deny-by-default.
- Ownership checks go inside the Prisma query (WHERE requester_id = me), never after loading.
- Write integration tests against real Postgres for every slice.
- Security-critical code (RBAC guard, session validation, self-approval check) is written by the maintainer; propose and review only.
- UI reference (milestone 3): docs/screens/. Match layout, copy and navigation; data comes from the API in docs/system-design.md.

## Frontend (apps/web)

- Stack: Vite, React, TypeScript, React Router, TanStack Query, Tailwind v4. No component libraries (MUI, shadcn…).
- Imports in apps/web have no extension (Vite bundler resolution); the `.js` rule is for apps/api.
- One origin: requests use relative URLs (`/api/v1/...`). Dev uses the Vite proxy; no CORS config anywhere.
- `src/api.ts` is the only code that calls `fetch`. Errors are `ApiError { status, code, message }`.
- The browser stores nothing about the session (no localStorage/sessionStorage). "Who am I" is only `GET /auth/me` via `useMe()` (query key `['me']`).
- One owner for the 401 redirect: `RequireAuth`. The global QueryCache/MutationCache handler only resets `['me']`; it never navigates. Navigate through the router, never `window.location`.
- Every redirect target that comes from the URL goes through `safeNext()`.
- Nav links by permission are convenience only; the API enforces access.
- `src/api.ts` and `src/auth/RequireAuth.tsx` are written by the maintainer: propose and review only.
- Tests: Vitest + React Testing Library (jsdom). Code that calls the API is tested with `vi.mock('../api', () => import('../test/fakeApi'))`; `api.test.ts` tests the real wrapper against a mocked fetch.
- Hand-written response types live in `src/types.ts` (known drift risk).
