# Access Request Portal

![WIP](https://img.shields.io/badge/status-in--progress-yellow)

Employees request access to company systems. An AI agent investigates each
request against company policy and recommends a decision; a manager makes
the final call. Built with RBAC, audit logging and prompt-injection defences.

**Status:** milestone 2 of 8 in progress: core backend (schema, login, RBAC)

**Stack:** NestJS, PostgreSQL, Prisma, Zod, Vitest. Coming: React, Anthropic API,
AWS + Terraform

## How it works

- **Requester** asks for access to a system (e.g. GitHub admin, production database)
- **AI agent** reviews the request against company policy and recommends a decision
- **Approver** (the requester's manager) makes the final call
- **Admin** oversees: audit log, agent traces, revoking access

The AI advises, the manager decides, the system grants, the admin oversees.

## Run locally

```bash
docker compose up -d
npm install
cd apps/api
npx prisma migrate dev
npx prisma db seed
cd ../..
npm run dev:api
```

The API runs at http://localhost:4000.
Check http://localhost:4000/healthz.

## Docs

- [System design](docs/system-design.md)
- [UI screens](docs/screens)
