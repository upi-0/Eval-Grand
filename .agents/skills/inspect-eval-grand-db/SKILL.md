---
name: inspect-eval-grand-db
description: >-
  Use this skill when inspecting live Eval Grand PostgreSQL data, debugging
  pipeline validation outcomes in ai.validated_posts, or auditing core.reports.
---

# Inspect Eval Grand PostgreSQL Database

## Connection Method
`psql` is not installed on the host and `.venv` does not include `psycopg`. Query Postgres via Docker Compose (requires Docker socket access):

```bash
docker compose exec -T postgres psql -U eval_grand -d eval_grand -c "<SQL>"
```

Default dev credentials match `.env.example` (`POSTGRES_USER=eval_grand`, `POSTGRES_DB=eval_grand`, `POSTGRES_PASSWORD=eval_grand_dev`).

## Key Schemas & Tables
Tables do **not** live in `public` (`\dt` alone returns no relations). Use `ai.*` and `core.*`:

- **`ai.validated_posts`**: 2A/2B validation records.
  - Columns: `url`, `source`, `status`, `stage` (`first_validate` | `second_validate`), `thumbnail_bob`, `reason`, `scores_json` (JSONB), `payload_json` (JSONB), `created_at`, `updated_at`.
  - Note: JSONB columns are named `scores_json` and `payload_json` (not `scores`/`payload`).
- **`core.reports`**: Published/queued/rejected incident reports.
  - Key columns: `public_id`, `incident_date`, `is_recent_incident`, `is_genuine_complaint`, `publishing_decision`, `sensitivity_tier`, `priority_score`, `context`, `created_at`.

## Common Diagnostic Queries

1. **Stage & status breakdown:**
   ```sql
   SELECT stage, status, count(*) FROM ai.validated_posts GROUP BY stage, status ORDER BY stage, status;
   ```
2. **Audit recency & dates across 2A/2B:**
   ```sql
   SELECT stage, status,
          coalesce(payload_json->>'taken_at', payload_json->'post'->>'taken_at') AS taken_at,
          scores_json->'second_validate'->>'date' AS osint_date,
          scores_json->'second_validate'->>'is_recent_incident' AS is_recent,
          left(reason, 60) AS reason
   FROM ai.validated_posts
   ORDER BY stage, status, created_at DESC;
   ```
3. **Audit `core.reports` incident dates:**
   ```sql
   SELECT public_id, incident_date, is_recent_incident, publishing_decision, left(context, 80)
   FROM core.reports
   ORDER BY incident_date ASC NULLS FIRST;
   ```
