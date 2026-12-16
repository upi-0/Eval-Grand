# Eval Grand — `services/core` (Forum, Governance & Record Service)

Canonical TypeScript backend for Eval Grand built with **Node.js 22**, **Hono**, **Drizzle ORM + Drizzle Kit**, **PostgreSQL 16**, and **RabbitMQ**.

## Dual Runtime Entrypoints

1. **`core-api` (`src/entries/web.ts`)** — Serves `/health`, `/api/v1/*` (Public Accountability View, OPD Workspace, Verifier Console, Admin Authorities, Media proxy), and `/api/v1/internal/ai/validated-posts*` (guarded by `X-Internal-API-Key`).
2. **`core-consumer` (`src/entries/consumer.ts`)** — Consumes validated 2B reports from `core.report`, consumes async AI reaction audit results from `core.audit_authority_message`, and runs the periodic Public SLA Clock sweep (`approaching` / `overdue` / auto-escalation).

## Commands (Node.js >= 22)

```bash
npm install
npm run typecheck
npm run build
npm run db:generate    # Build schema and generate Drizzle Kit SQL migrations
npm run db:migrate     # Apply Drizzle Kit SQL migrations to PostgreSQL
npm run seed           # Bootstrap ADMIN & VERIFIER users
npm run seed -- --ingest-file <path-to-report-payload.json>
npm run dev:web        # Start core-api in watch mode
npm run dev:consumer   # Start core-consumer in watch mode
npm test               # Run Vitest unit & integration suites
```

## Privacy & Governance Guardrails

- **Public routes (`src/routes/public.routes.ts`)** never query `core.report_raw_intakes` and never return `core.report_frames.ocr_context`.
- **OPD routes (`src/routes/opd.routes.ts`)** are scoped to `user.authorityId` and never query `core.report_raw_intakes`.
- **Immutable Audit Ledger (`core.audit_logs`)** is protected by `trg_audit_logs_immutable` (`BEFORE UPDATE OR DELETE`) in PostgreSQL.
