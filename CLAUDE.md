# Access Request Portal — rules for Claude Code

- Source of truth: docs/system-design.md (schema, API, RBAC). Don't invent tables or endpoints.
- Stack: NestJS 12 (ESM, relative imports end in .js), Prisma 6, Postgres 16, Zod, Vitest.
- Work in small slices. One slice = one branch = one PR. Stop and summarise when done.
- Every endpoint declares a permission; routes are deny-by-default.
- Ownership checks go inside the Prisma query (WHERE requester_id = me), never after loading.
- Write integration tests against real Postgres for every slice.
- Security-critical code (RBAC guard, session validation, self-approval check) is written by the maintainer; propose and review only.
- UI reference (milestone 3): docs/screens/ (see its README). Match layout, copy and navigation; data comes from the API in docs/system-design.md.
