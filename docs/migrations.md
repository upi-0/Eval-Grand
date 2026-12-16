# Database Migrations Guide (`services/core` + Drizzle Kit)

`services/core` manages the PostgreSQL 16 dual-schema database (`core.*` and `ai.*`) using **Drizzle ORM** and **Drizzle Kit**.

## 1. Source of Truth

All tables, columns, ENUMs, constraints, and indexes are defined in TypeScript under:

- `services/core/src/db/schema/enums.ts`
- `services/core/src/db/schema/master.ts`
- `services/core/src/db/schema/reports.ts`
- `services/core/src/db/schema/governance.ts`
- `services/core/src/db/schema/ai.ts`
- `services/core/src/db/schema/relations.ts`

Generated SQL migrations live in `services/core/drizzle/` and are committed to Git. Never edit applied migration files in place; always generate a new migration.

## 2. Generating Schema Migrations

After modifying any TypeScript schema file under `services/core/src/db/schema/`:

```bash
cd services/core
npm run db:generate
```

Inspect the newly generated `.sql` file in `services/core/drizzle/` to verify that column types, constraints, and `core.` / `ai.` schema qualifiers match expectations.

## 3. Custom SQL Migrations (Views, Triggers & Functions)

Drizzle Kit does not automatically diff PostgreSQL functions, triggers, or view definitions (such as `core.prevent_audit_log_mutation()`, `trg_audit_logs_immutable`, and `core.v_authority_scorecard`). To create or update them, generate an empty custom migration and write the SQL directly:

```bash
cd services/core
npx drizzle-kit generate --custom --name=update_scorecard_view
```

Then edit the generated SQL file in `services/core/drizzle/` (e.g., `CREATE OR REPLACE VIEW core.v_authority_scorecard AS ...`).

## 4. Applying Migrations

### Docker Compose (Automatic)
`compose.yml` defines a one-shot `core-migrate` service (`restart: "no"`) that runs `node dist/db/migrate.js` once `postgres` is healthy. Both `core-api` and `core-consumer` wait on `core-migrate` (`condition: service_completed_successfully`) before starting:

```bash
docker compose up -d postgres core-migrate core-api core-consumer
```

### Local Development
Ensure `DATABASE_URL` is set in `.env`, then run:

```bash
cd services/core
npm run db:migrate
```

For quick local seeding after migrating:

```bash
npm run seed
```

## 5. Inspecting the Schema with Drizzle Studio

To browse tables, rows, and relations locally:

```bash
cd services/core
npm run db:studio
```

## 6. Safe Production Rollout Practices

1. **Expand-and-contract**: Add new nullable columns or tables in one release before dropping or tightening old columns in a later release so running `core-api` / `core-consumer` instances do not break during rolling deploys.
2. **Never use `db:push` in production**: Reserve `npm run db:push` for disposable local prototypes; always use versioned SQL migrations (`npm run db:generate` + `npm run db:migrate`).
3. **Immutable ledger protection**: Do not drop or disable `trg_audit_logs_immutable` on `core.audit_logs`.
4. **Back up before destructive DDL**: Take a `pg_dump` snapshot before running migrations that alter ENUMs, drop columns, or rewrite views.
