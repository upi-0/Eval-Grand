# Eval Grand — Core Backend API Documentation (Bruno Collection)

This directory (`docs/api/`) is both the **canonical Backend API documentation** and a **native [Bruno](https://www.usebruno.com/) API collection** for `services/core` (`core-api`).

## Opening in Bruno

1. Open **Bruno** (Desktop app).
2. Click **Open Collection** and select `docs/api/`.
3. Choose an environment from the top-right dropdown:
   - **`Local`** (`http://localhost:3000`) — pre-populated with local development defaults from `services/core/src/config/env.ts`.
   - **`Production`** (`https://eval-grand.lowres.my.id`) — secrets (`token`, `internalApiKey`, passwords) are stored as Bruno `vars:secret` so credentials are never committed to Git.

### Running with Bruno CLI (`@usebruno/cli`)

```bash
cd docs/api
bru run health --env Local
```

---

## Authentication

`core-api` uses three access modes:

| Mode | Mechanism | Applies To |
| --- | --- | --- |
| **Public** | None | `/health`, `/api/v1/overview`, `/api/v1/regencies*`, `/api/v1/reports*`, `/api/v1/needs-evidence*`, `/api/v1/scorecard*`, `/api/v1/audit-log`, `/api/v1/media/*` |
| **Session Auth** | `Authorization: Bearer <token>` or HTTP-only cookie `eg_session` | `/api/v1/auth/me`, `/api/v1/auth/logout`, `/api/v1/opd/*` (`OPD_RESPONDER`), `/api/v1/verifier/*` (`VERIFIER`), `/api/v1/admin/*` (`ADMIN`) |
| **Internal AI Key** | `X-Internal-API-Key: <CORE_INTERNAL_API_KEY>` | `/api/v1/internal/ai/*` |

> **Tip**: Running `auth/Login.bru` automatically saves the returned `token` into the active Bruno environment's `{{token}}` variable via a `script:post-response` hook. Running `auth/Logout.bru` clears it.

---

## Standard Error Format

All error responses return JSON with the following shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Payload tidak valid",
    "details": {}
  }
}
```

Common error codes: `VALIDATION_ERROR` (`400`), `UNAUTHORIZED` (`401`), `INVALID_CREDENTIALS` (`401`), `FORBIDDEN` (`403`), `AUTHORITY_NOT_ASSIGNED` (`403`), `REPORT_NOT_FOUND` (`404`), `CASE_NOT_FOUND` (`404`), `REGENCY_NOT_FOUND` (`404`), `KECAMATAN_NOT_FOUND` (`404`), `AUTHORITY_NOT_FOUND` (`404`), `ITEM_NOT_FOUND` (`404`), `MEDIA_NOT_FOUND` (`404`), `INTERNAL_SERVER_ERROR` (`500`).

---

## Endpoint Index

### 1. Health (`health/`)
| Method | Path | Auth | File |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | `health/Health Check.bru` |

### 2. Auth (`auth/`)
| Method | Path | Auth | File |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/login` | Public | `auth/Login.bru` |
| `GET` | `/api/v1/auth/me` | Session | `auth/Get Current User.bru` |
| `POST` | `/api/v1/auth/logout` | Session | `auth/Logout.bru` |

### 3. Public (`public/`)
> Privacy guardrail: Public routes never query `core.report_raw_intakes` and omit `ocr_context` from `frames`.

| Method | Path | Auth | File |
| --- | --- | --- | --- |
| `GET` | `/api/v1/overview` | Public | `public/Get Overview.bru` |
| `GET` | `/api/v1/regencies` | Public | `public/List Regencies.bru` |
| `GET` | `/api/v1/regencies/:regency` | Public | `public/Get Regency Detail.bru` |
| `GET` | `/api/v1/regencies/:regency/kecamatan` | Public | `public/List Regency Kecamatans.bru` |
| `GET` | `/api/v1/regencies/:regency/kecamatan/:kec` | Public | `public/Get Kecamatan Reports.bru` |
| `GET` | `/api/v1/reports` | Public | `public/List Reports.bru` |
| `GET` | `/api/v1/reports/:id` | Public | `public/Get Report Detail.bru` |
| `GET` | `/api/v1/reports/:id/timeline` | Public | `public/Get Report Timeline.bru` |
| `POST` | `/api/v1/reports/:id/evidence` | Public | `public/Submit Report Evidence.bru` |
| `POST` | `/api/v1/reports/:id/dispute` | Public | `public/Submit Report Dispute.bru` |
| `GET` | `/api/v1/needs-evidence` | Public | `public/List Needs Evidence.bru` |
| `GET` | `/api/v1/needs-evidence/:item_id` | Public | `public/Get Needs Evidence Detail.bru` |
| `POST` | `/api/v1/needs-evidence/:item_id/contribute` | Public | `public/Contribute Needs Evidence.bru` |
| `GET` | `/api/v1/scorecard/authorities` | Public | `public/List Authority Scorecards.bru` |
| `GET` | `/api/v1/scorecard/authorities/:slug` | Public | `public/Get Authority Scorecard Detail.bru` |
| `GET` | `/api/v1/audit-log` | Public | `public/List Public Audit Log.bru` |

### 4. OPD Workspace (`opd/`)
> Scoped to `user.authorityId`. Never queries `core.report_raw_intakes`.

| Method | Path | Role | File |
| --- | --- | --- | --- |
| `GET` | `/api/v1/opd/summary` | `OPD_RESPONDER` | `opd/Get OPD Summary.bru` |
| `GET` | `/api/v1/opd/cases` | `OPD_RESPONDER` | `opd/List OPD Cases.bru` |
| `GET` | `/api/v1/opd/cases/:id` | `OPD_RESPONDER` | `opd/Get OPD Case Detail.bru` |
| `POST` | `/api/v1/opd/cases/:id/responses` | `OPD_RESPONDER` | `opd/Submit OPD Response.bru` |
| `POST` | `/api/v1/opd/cases/:id/resolve` | `OPD_RESPONDER` | `opd/Submit OPD Resolution.bru` |
| `GET` | `/api/v1/opd/sla` | `OPD_RESPONDER` | `opd/Get OPD SLA Status.bru` |
| `GET` | `/api/v1/opd/escalations` | `OPD_RESPONDER` | `opd/List OPD Escalations.bru` |

### 5. Verifier Console (`verifier/`)
| Method | Path | Role | File |
| --- | --- | --- | --- |
| `GET` | `/api/v1/verifier/queue` | `VERIFIER` | `verifier/List Verifier Queue.bru` |
| `GET` | `/api/v1/verifier/queue/:id` | `VERIFIER` | `verifier/Get Verifier Queue Item.bru` |
| `PATCH` | `/api/v1/verifier/queue/:id` | `VERIFIER` | `verifier/Edit Verifier Queue Item.bru` |
| `POST` | `/api/v1/verifier/queue/:id/decision` | `VERIFIER` | `verifier/Decide Verifier Queue Item.bru` |
| `GET` | `/api/v1/verifier/contributions` | `VERIFIER` | `verifier/List Pending Contributions.bru` |
| `POST` | `/api/v1/verifier/contributions/:id/decision` | `VERIFIER` | `verifier/Decide Contribution.bru` |
| `GET` | `/api/v1/verifier/audit-log` | `VERIFIER` | `verifier/List Full Audit Log.bru` |

### 6. Admin (`admin/`)
| Method | Path | Role | File |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin/authorities` | `ADMIN` | `admin/List Authorities and Users.bru` |
| `PATCH` | `/api/v1/admin/users/:id/password` | `ADMIN` | `admin/Reset User Password.bru` |

### 7. Internal AI (`internal-ai/`)
| Method | Path | Auth | File |
| --- | --- | --- | --- |
| `GET` | `/api/v1/internal/ai/validated-posts` | `X-Internal-API-Key` | `internal-ai/List Validated Posts.bru` |
| `GET` | `/api/v1/internal/ai/validated-posts/by-url` | `X-Internal-API-Key` | `internal-ai/Get Validated Post by URL.bru` |
| `PUT` | `/api/v1/internal/ai/validated-posts/first-validate` | `X-Internal-API-Key` | `internal-ai/Upsert First Validate.bru` |
| `PATCH` | `/api/v1/internal/ai/validated-posts/second-validate` | `X-Internal-API-Key` | `internal-ai/Upsert Second Validate.bru` |
| `DELETE` | `/api/v1/internal/ai/validated-posts/by-url` | `X-Internal-API-Key` | `internal-ai/Delete Validated Post by URL.bru` |

### 8. Media (`media/`)
| Method | Path | Auth | File |
| --- | --- | --- | --- |
| `GET` | `/api/v1/media/*` | Public | `media/Get Uploaded Media.bru` |
