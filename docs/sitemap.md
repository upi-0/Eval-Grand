# Eval Grand — Frontend Sitemap & Route Specification (`apps/web`)

> **Scope:** Complete frontend URL architecture, RBAC boundaries, `CoreReportPayload` field-to-UI data mapping, and `services/core` API bindings for the unified Eval Grand web portal (`apps/web`).
> **Sources of Truth:** [README.md](../README.md), [services/ai/schemas.py](../services/ai/schemas.py), [services/ai/scripts/second_validate.py](../services/ai/scripts/second_validate.py), [apps/web/README.md](../apps/web/README.md), and [services/core/README.md](../services/core/README.md).

---

## 1. Architecture Overview & Navigation Graph

Eval Grand is a **Standalone Dual-View Forum** with **Independent Governance** served from a single frontend (`apps/web`) split into five top-level route zones:

1. **Public Accountability View (`/`, `/r/*`, `/reports/*`, `/needs-evidence*`, `/scorecard*`, `/audit-log`)** — Open to all citizens; displays PII-redacted validated reports, regency/city (Kabupaten/Kota) dashboards, public SLA scorecards, and moderated evidence/dispute forms (no free-form comments).
2. **Internal Pemda / OPD Workspace (`/opd/*`)** — Role-restricted to verified OPD/APH responders (`OPD_RESPONDER`); cannot delete or suppress reports.
3. **Independent Verifier Console (`/verifier/*`)** — Role-restricted to independent civic-tech/Ombudsman/NGO verifiers (`VERIFIER`); governs the Tiered Confidence Gate and moderation audit trail.
4. **Admin Panel (`/admin/*`)** — Role-restricted to platform administrators (`ADMIN`); manages auto-provisioned authority accounts and password resets.
5. **Auth & System Utility (`/login`, `/logout`, `/403`, `/404`)** — Authentication, session handling, and error boundaries.

```mermaid
flowchart TD
    Root["/ (Landing Page)"]

    %% Public Regional Hierarchy (Regency / Kota & Kabupaten)
    Root --> Reg["/r/:regency\n(Pilot Regency Hub)"]
    Reg --> Kec["/r/:regency/:kecamatan_name\n(Regency Kecamatan Feed)"]
    Reg --> RegNE["/r/:regency/needs-evidence"]
    Reg --> RegSC["/r/:regency/scorecard"]
    Reg --> RegAL["/r/:regency/audit-log"]

    %% Public Global Hubs
    Root --> GlobalNE["/needs-evidence\n(Global Needs Evidence Queue)"]
    Root --> GlobalSC["/scorecard\n(Global SLA Scorecard)"]
    Root --> GlobalAL["/audit-log\n(Public Immutable Audit Log)"]
    GlobalSC --> AuthDetail["/scorecard/:authority_slug\n(Authority SLA Profile)"]
    RegSC --> AuthDetail
    GlobalNE --> NEContrib["/needs-evidence/:item_id/contribute\n(Add Missing Evidence)"]
    RegNE --> NEContrib

    %% Canonical Report Thread & Citizen Actions
    Reg --> Report["/reports/:report_id\n(Canonical Report Thread)"]
    Kec --> Report
    AuthDetail --> Report
    Report --> AddEv["/reports/:report_id/evidence\n(Tambah Bukti)"]
    Report --> Dispute["/reports/:report_id/dispute\n(Sanggah Penyelesaian)"]

    %% Auth & Internal Role Workspaces
    Root --> Login["/login\n(Auth & Role Entry)"]
    Login --> OPDInbox["/opd\n(OPD Inbox & Overview)"]
    OPDInbox --> OPDCases["/opd/cases/:report_id\n(Internal Dossier & Response)"]
    OPDInbox --> OPDSLA["/opd/sla\n(Authority SLA & Escalations)"]

    Login --> VerQueue["/verifier\n(Tiered Gate Moderation Queue)"]
    VerQueue --> VerReview["/verifier/review/:report_id\n(OSINT & Gate Inspection)"]
    VerQueue --> VerContrib["/verifier/contributions\n(Citizen Evidence & Disputes)"]
    VerQueue --> VerAudit["/verifier/audit\n(Governance Audit Log)"]

    Login --> AdminAuth["/admin/authorities\n(Authority Accounts & Password Reset)"]

    %% Styling
    classDef pub fill:#e8f4fd,stroke:#1f77b4,color:#0b2e4a
    classDef action fill:#fff3e0,stroke:#ef6c00,color:#4a2100
    classDef opd fill:#e8f5e9,stroke:#2e7d32,color:#103813
    classDef ver fill:#f3e5f5,stroke:#7b1fa2,color:#310a42
    classDef adm fill:#fce4ec,stroke:#ad1457,color:#4a0724
    classDef auth fill:#f5f5f5,stroke:#616161,color:#212121

    class Root,Reg,Kec,RegNE,RegSC,RegAL,GlobalNE,GlobalSC,GlobalAL,AuthDetail,Report pub
    class NEContrib,AddEv,Dispute action
    class OPDInbox,OPDCases,OPDSLA opd
    class VerQueue,VerReview,VerContrib,VerAudit ver
    class AdminAuth adm
    class Login auth
```

---

## 2. URL Conventions, Slugification & Collision Rules

### 2.1 Geographic Hierarchy Alignment
`LocationInfo` in `services/ai/schemas.py` extracts five verified Indonesian location fields:
- `provinsi` (e.g., `"Jawa Barat"`) — without `"Provinsi"` prefix; retained as non-routing display metadata (subtitle/badge)
- `regency` (e.g., `"Bandung"`) — bare Kabupaten/Kota name without `"Kota"` / `"Kabupaten"` / `"Kota Administrasi"` prefix
- `type` (`"KOTA" | "KABUPATEN" | null`) — administrative level enum (`null` when regency is unconfirmed)
- `kecamatan` (e.g., `"Cinambo"`) — without `"Kecamatan"` prefix
- `jalan` (e.g., `"Jalan Rumah Sakit"`) — road/corridor displayed on cards & filterable via query param

Because Indonesian Pemda / OPD jurisdictions operate primarily at the Kabupaten/Kota level (and province-level `/p/<province>` hubs are removed), regional URLs map 1-to-1 to:
- `/r/<regency>` — Regency / City Accountability Hub (e.g., `/r/kota-bandung`, `/r/kabupaten-bandung`)
- `/r/<regency>/<kecamatan_name>` — Regency-Scoped Kecamatan Feed (e.g., `/r/kota-bandung/cinambo`)

To avoid colliding with `/r/<regency>`, canonical report threads live under `/reports/<report_id>`.

### 2.2 Slug Normalization Rules
| Parameter | Source Field(s) | Normalization Rule | Example Input | Example Slug |
| :--- | :--- | :--- | :--- | :--- |
| `<regency>` | `validations.second.location.type` + `validations.second.location.regency` | Full type-prefixed slug (`kota-<slug>` or `kabupaten-<slug>`) to disambiguate Indonesia's 20+ homonymous Kota/Kabupaten pairs (e.g., Bandung, Bogor, Tangerang). Lowercase, ASCII trim, spaces/punctuation -> `-`. Fallback `'lainnya'` when unconfirmed. | `type="KOTA"`, `regency="Bandung"`<br>`type="KABUPATEN"`, `regency="Bandung"` | `kota-bandung`<br>`kabupaten-bandung` |
| `<kecamatan_name>` | `validations.second.location.kecamatan` | Lowercase, ASCII trim, strip leading `"Kecamatan "`, spaces/punctuation -> `-` | `"Cinambo"` | `cinambo` |
| `<authority_slug>` | `validations.second.authorities[].name` | Lowercase, strip parentheticals or slugify full canonical name | `"BPBD Kota Bandung"` | `bpbd-kota-bandung` |
| `<report_id>` | `services/core` assigned ID (UUIDv7 / short NanoID) | Opaque URL-safe ID; never uses raw social media URL or uploader handle | `rep_01jfk9x2` | `rep_01jfk9x2` |

### 2.3 Reserved Sub-Paths Under `/r/<regency>/`
Because `/r/<regency>/` hosts both regency-scoped accountability pages and `<kecamatan_name>` dynamic routes, the frontend router **must register static routes before the dynamic `[kecamatan_name]` segment** and reserve the following slugs:

- `needs-evidence` -> `/r/<regency>/needs-evidence`
- `scorecard` -> `/r/<regency>/scorecard`
- `audit-log` -> `/r/<regency>/audit-log`

If a future Indonesian kecamatan ever collides with a reserved word, disambiguate with a `kec-` prefix or lookup table in `services/core`.

---

## 3. Publishing Gate Routing Matrix (Pilar 2B -> Frontend)

Every payload emitted by `services/ai/scripts/second_validate.py` (`CoreReportPayload`) carries `validations.second.publishing_decision`. `services/core` routes the record to the following frontend destinations:

| `publishing_decision` | `sensitivity_tier` (Typical) | Initial Public Route | Internal / Verifier Route | Visibility Rules |
| :--- | :--- | :--- | :--- | :--- |
| `auto_publish` | `public_service` | Listed on `/`, `/r/<regency>`, `/r/<regency>/<kec>`; detail at `/reports/<report_id>` | Routed to `/opd` & `/opd/cases/<report_id>` for matched `authorities[]` | PII-redacted `context`, curated frames, SLA clock active immediately. |
| `human_verifier` | `sensitive_legal` or gray-area `confidence` (`low`/`medium`) | **Hidden from public** until approved | Queued at `/verifier` -> `/verifier/review/<report_id>` | Not visible to OPD until verifier approves. Every approve/hold/reject writes to `/audit-log`. |
| `needs_more_evidence` | `needs_evidence` (or missing location/low evidence) | Aggregated anonymously on `/needs-evidence` & `/r/<regency>/needs-evidence` | Visible in `/verifier` for monitoring | Raw uploader & unverified claims hidden; citizens can submit via `/needs-evidence/<item_id>/contribute`. |
| `reject` | Any (`is_recent_incident=false` or `is_genuine_complaint=false`) | **Never published** | Summary entry logged in `/verifier/audit` (reason only) | Filtered out (old repost, sarcasm, spam, non-actionable). |

---

## 4. Complete Route Catalog

### 4.1 Public Accountability View (Open Access)

| Route | Role / Access | Purpose | Query Params | Key UI Sections & Actions | `services/core` API |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/` | Public | Main Landing Page & National/Pilot Overview | `?q=` (search), `?category=` | Hero explaining Eval Grand mission (anti-*"No Viral No Justice"* & anti-*"Trial by Social Media"*); **Pilot Regency (Kota/Kabupaten) Selector** linking to `/r/<regency>` (highlighting `Kota Bandung`); top priority active reports (sorted by `priority_score`, never likes); live SLA health summary; quick links to `/scorecard`, `/needs-evidence`, `/audit-log`. | `GET /api/v1/overview`<br>`GET /api/v1/regencies`<br>`GET /api/v1/reports?limit=10&sort=priority` |
| `/r/<regency>` | Public | Pilot Regency / City Accountability Hub | `?category=`, `?status=`, `?authority=`, `?sort=priority\|newest\|sla_due`, `?page=` | Regency header with non-routing `provinsi` display subtitle/badge & `KOTA`/`KABUPATEN` indicator; KPI strip (active reports, overdue SLA count, normative flags, resolved count); **Kecamatan Directory / Interactive List** linking to `/r/<regency>/<kecamatan_name>`; regency-scoped sub-nav tabs (`Feed`, `Needs Evidence`, `SLA Scorecard`, `Audit Log`); priority-ranked report cards. | `GET /api/v1/regencies/:regency`<br>`GET /api/v1/regencies/:regency/kecamatan`<br>`GET /api/v1/reports?regency=:regency` |
| `/r/<regency>/<kecamatan_name>` | Public | Regency-Scoped Kecamatan Report Feed | `?jalan=`, `?category=`, `?status=`, `?sort=priority\|newest\|sla_due`, `?page=` | Breadcrumb (`/ -> /r/<regency> -> <kecamatan_name>`); road/corridor (`jalan`) filter chips; category filter (`IncidentCategory`); priority-ranked report cards showing `priority_score`, SLA countdown badge, assigned `authorities[]`, and link to `/reports/<report_id>`. | `GET /api/v1/regencies/:regency/kecamatan/:kec`<br>`GET /api/v1/reports?regency=:regency&kecamatan=:kec` |
| `/reports/<report_id>` | Public | Canonical Report Thread (PII-Redacted) | — | Breadcrumbs back to `/r/<regency>/<kec>`; status & **Public SLA Clock** (`On Track` / `Overdue / Unanswered` / `Respon Normatif` / `Selesai`); PII-redacted `context` summary; `IncidentCategory` badges; verified location (`jalan`, `kecamatan`, `type + regency`, `provinsi` metadata); non-viral `priority_score` + `priority_breakdown` (`urgency_impact`, `evidence_completeness`); redacted media frames; corroborating `sources[]`; assigned `authorities[]` & official response timeline with **AI Reaction Quality Audit** badge & **Proof-of-Action** (or procedural registration status for `sensitive_legal`); **Moderated Evidence-Only Bar** with CTAs to `/reports/<report_id>/evidence` and `/reports/<report_id>/dispute` (**no free-form comments**). | `GET /api/v1/reports/:id`<br>`GET /api/v1/reports/:id/timeline` |
| `/reports/<report_id>/evidence` | Public | **Tambah Bukti** (Add Evidence) *(renders as full page or intercepted modal/drawer)* | — | Structured form to upload additional photo/video, road landmark (`jalan`), timestamp, and factual note. Displays notice that submissions pass through AI Validation & PII Redaction before appearing on `/reports/<report_id>`. | `POST /api/v1/reports/:id/evidence` |
| `/reports/<report_id>/dispute` | Public | **Sanggah Penyelesaian** (Dispute Resolution) *(renders as full page or intercepted modal/drawer)* | — | Enabled only when report status is `Selesai` (Resolved). Structured form requiring reason + current field photo/evidence proving issue remains unresolved; triggers SLA re-open / verifier review. | `POST /api/v1/reports/:id/dispute` |
| `/needs-evidence` | Public | Global **"Butuh Bukti Tambahan"** Queue | `?regency=`, `?kecamatan=`, `?category=`, `?page=` | Aggregated, anonymized cards for `publishing_decision == "needs_more_evidence"` clusters showing what evidence is missing (e.g., missing `regency`, exact `kecamatan`/`jalan`, uncorroborated media). CTA to `/needs-evidence/<item_id>/contribute`. | `GET /api/v1/needs-evidence` |
| `/r/<regency>/needs-evidence` | Public | Regency-Scoped **"Butuh Bukti Tambahan"** Queue | `?kecamatan=`, `?category=`, `?page=` | Same as `/needs-evidence`, pre-filtered to `<regency>` with regency header/breadcrumbs. | `GET /api/v1/needs-evidence?regency=:regency` |
| `/needs-evidence/<item_id>/contribute` | Public | Contribute Missing Evidence *(full page or modal/drawer)* | — | Structured submission form to supply missing location cues, date, or supporting media for an anonymous queue item; re-triggers AI validation pipeline. | `GET /api/v1/needs-evidence/:item_id`<br>`POST /api/v1/needs-evidence/:item_id/contribute` |
| `/scorecard` | Public | Global **Public SLA Scorecard** & Authorities Leaderboard | `?regency=`, `?sort=sla_rate\|overdue\|response_time`, `?q=` | Comparative accountability table of all `authorities[]` showing total assigned cases, substantive response rate, `Respon Normatif` flag rate, `Overdue / Unanswered` count, median response time, and dispute rate. Links to `/scorecard/<authority_slug>`. | `GET /api/v1/scorecard/authorities` |
| `/r/<regency>/scorecard` | Public | Regency-Scoped **Public SLA Scorecard** | `?sort=`, `?q=` | Same as `/scorecard`, pre-filtered to authorities operating in `<regency>`. | `GET /api/v1/scorecard/authorities?regency=:regency` |
| `/scorecard/<authority_slug>` | Public | Individual Authority SLA Profile | `?status=`, `?page=` | Authority accountability summary (e.g., `BPBD Kota Bandung`), historical SLA trend, breakdown by `IncidentCategory`, and list of assigned public reports linking to `/reports/<report_id>`. | `GET /api/v1/scorecard/authorities/:slug`<br>`GET /api/v1/reports?authority=:slug` |
| `/audit-log` | Public | Global **Immutable Public Audit Log** | `?regency=`, `?action=`, `?page=` | Append-only public ledger of governance actions: Tiered Confidence Gate decisions (`decision_reason`), moderation approvals/holds/rejections, SLA escalations, and dispute rulings (all PII-stripped). | `GET /api/v1/audit-log` |
| `/r/<regency>/audit-log` | Public | Regency-Scoped **Immutable Public Audit Log** | `?action=`, `?page=` | Same as `/audit-log`, pre-filtered to `<regency>`. | `GET /api/v1/audit-log?regency=:regency` |

---

### 4.2 Internal Pemda / OPD Workspace (`/opd/*`)

> **Governance Guardrail:** Users with role `OPD_RESPONDER` can view dossiers routed to their authority and submit official responses/Proof-of-Action. They **cannot** delete, hide, edit citizen reports, or access `/verifier/*`.

| Route | Role / Access | Purpose | Query Params | Key UI Sections & Actions | `services/core` API |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/opd` | `OPD_RESPONDER` | OPD Responder Inbox & Priority Queue | `?status=open\|normative\|overdue\|resolved`, `?kecamatan=`, `?category=`, `?sort=priority\|sla_due`, `?page=` | Authority header (scoped to authenticated OPD/APH); urgent SLA alerts (`Overdue` & approaching deadline); priority-ranked ticket table sorted by `priority_score` + SLA urgency; link to `/opd/cases/<report_id>`. | `GET /api/v1/opd/cases`<br>`GET /api/v1/opd/summary` |
| `/opd/cases/<report_id>` | `OPD_RESPONDER` | Internal Case Dossier & Official Response Form | — | Full operational dossier: verified location (`jalan`, `kecamatan`, `type + regency`, `provinsi`), `priority_breakdown` (`urgency_impact`, `evidence_completeness`), extracted frames & OCR text (`thumbnail_frames[].context`), clustered citizen evidence, and authority routing metadata (`authorities[].score`). **Official Response Composer** with live **AI Reaction Quality Audit** preview/feedback (warns if reply is flagged `Respon Normatif — Butuh Rencana Aksi`), **Proof-of-Action** attachment uploader (required to mark `public_service` cases `Selesai`), or **Procedural Status** form (e.g., *"Dalam Penyelidikan — No. Reg X"*) for `sensitive_legal` due-process cases. | `GET /api/v1/opd/cases/:id`<br>`POST /api/v1/opd/cases/:id/responses`<br>`POST /api/v1/opd/cases/:id/resolve` |
| `/opd/sla` | `OPD_RESPONDER` | Authority SLA & Auto-Escalation Monitor | `?range=7d\|30d\|90d` | Authority's own SLA compliance metrics, list of `Overdue / Unanswered` escalations sent to leadership, `Respon Normatif` rejection history, and active citizen disputes (`Sanggah Penyelesaian`). | `GET /api/v1/opd/sla`<br>`GET /api/v1/opd/escalations` |

---

### 4.3 Independent Verifier Console (`/verifier/*`)

> **Governance Guardrail:** Restricted to `VERIFIER` (Independent Operator: Civic Tech / Ombudsman / NGO). Every decision requires a structured rationale that is written to the immutable audit log.

| Route | Role / Access | Purpose | Query Params | Key UI Sections & Actions | `services/core` API |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/verifier` | `VERIFIER` | Tiered Confidence Gate Moderation Queue | `?tier=sensitive_legal\|public_service\|needs_evidence`, `?confidence=low\|medium\|high`, `?regency=`, `?page=` | Queue of `publishing_decision == "human_verifier"` items (sensitive/legal cases, gray-area confidence, suspected sarcasm/old reposts). Shows `priority_score`, `decision_reason`, `sensitivity_tier`, and age in queue. Links to `/verifier/review/<report_id>`. | `GET /api/v1/verifier/queue` |
| `/verifier/review/<report_id>` | `VERIFIER` | Full 2A + 2B OSINT Inspection & Gate Decision | — | Side-by-side inspection of raw `post` (source, URL, caption, `thumbnail_frames` + OCR, `comments`), `validations.first` scores, `validations.second` OSINT output (`date`, `location`, `authorities`, `context`, `sources`, `is_recent_incident`, `is_genuine_complaint`), and `osint` execution metadata (`model`, `agent`, `decision_model`, `duration_seconds`). Verifier can edit PII redaction, correct `location` (`type`, `regency`, `provinsi`, `kecamatan`, `jalan`) or `authorities[]`, and execute one of: **Approve & Publish**, **Move to Needs Evidence**, or **Reject** — all requiring a mandatory public audit reason. | `GET /api/v1/verifier/queue/:id`<br>`PATCH /api/v1/verifier/queue/:id`<br>`POST /api/v1/verifier/queue/:id/decision` |
| `/verifier/contributions` | `VERIFIER` | Citizen Evidence & Dispute Moderation Queue | `?type=evidence\|dispute`, `?status=pending\|reviewed`, `?page=` | Review queue for newly submitted **Tambah Bukti** (`/reports/:id/evidence`, `/needs-evidence/:id/contribute`) and **Sanggah Penyelesaian** (`/reports/:id/dispute`) items that require human verification before updating public threads or reopening SLA clocks. | `GET /api/v1/verifier/contributions`<br>`POST /api/v1/verifier/contributions/:id/decision` |
| `/verifier/audit` | `VERIFIER` | Governance & Internal Audit Log | `?actor=`, `?action=`, `?regency=`, `?page=` | Full audit trail including `reject` outcomes, verifier edits, PII redaction logs, and escalation events (superset of public `/audit-log`). | `GET /api/v1/verifier/audit-log` |

---

### 4.4 Admin Panel (`/admin/*`)

> **Governance Guardrail:** Restricted to `ADMIN`. Newly upserted authorities automatically receive a first `OPD_RESPONDER` user (`<sanitized_authority_name>@<APP_DOMAIN>`) with a randomly generated hashed password; Admins use this panel to view provisioned emails and reset/set passwords (revoking active sessions and writing an internal `USER_PASSWORD_RESET` audit entry).

| Route | Role / Access | Purpose | Query Params | Key UI Sections & Actions | `services/core` API |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/admin/authorities` | `ADMIN` | Authority Accounts & Password Management | `?q=`, `?page=` | Directory of upserted authorities with their auto-provisioned `OPD_RESPONDER` email(s), active status, last login timestamp, and **Reset / Change Password** action modal (requires audit reason). | `GET /api/v1/admin/authorities`<br>`PATCH /api/v1/admin/users/:id/password` |

---

### 4.5 Auth & Utility Routes

| Route | Role / Access | Purpose | Key UI Sections & Actions | `services/core` API |
| :--- | :--- | :--- | :--- | :--- |
| `/login` | Public (Unauthenticated) | Role-Based Sign-In | Email + password login for `OPD_RESPONDER` (e.g. `polrestabesbandung@eval-grand.lowres.my.id`), `VERIFIER`, and `ADMIN` accounts; redirects to `/opd`, `/verifier`, or `/admin/authorities` based on role. (Public citizens do **not** need an account to browse or submit evidence.) | `POST /api/v1/auth/login` |
| `/logout` | Authenticated | Session Termination | Clears session token and redirects to `/`. | `POST /api/v1/auth/logout` |
| `/403` | Any | Unauthorized / Role Boundary Page | Explains RBAC separation (e.g., OPD attempting to access `/verifier`). | — |
| `/404` | Any | Not Found Page | Links back to `/` and `/r/<default_pilot_regency>` (e.g., `/r/kota-bandung`). | — |

---

## 5. `CoreReportPayload` Field-to-UI & PII Visibility Matrix

Mapping directly from `CoreReportPayload` in [services/ai/schemas.py](../services/ai/schemas.py) (`post`, `validations.first`, `validations.second`, `osint`):

| Schema Path | Public (`/r/*`, `/reports/*`) | Internal OPD (`/opd/*`) | Verifier (`/verifier/*`) | Frontend Usage |
| :--- | :--- | :--- | :--- | :--- |
| `validations.second.location.type` | Visible | Visible | Editable (`KOTA` \| `KABUPATEN` \| `null`) | Combines with `regency` for `/r/<regency>` slug (`kota-*` / `kabupaten-*`) & display label (`Kota Bandung` vs `Kabupaten Bandung`) |
| `validations.second.location.regency` | Visible | Visible | Editable | Drives `/r/<regency>` routing, hub headers, breadcrumbs, and regency-scoped sub-routes |
| `validations.second.location.provinsi` | Visible | Visible | Editable | Non-routing display metadata (subtitle/badge on hubs, cards, and report threads) |
| `validations.second.location.kecamatan` | Visible | Visible | Editable | Drives `/r/<regency>/<kecamatan_name>` routing & breadcrumbs |
| `validations.second.location.jalan` | Visible | Visible | Editable | Street/corridor badge & `?jalan=` filter on kecamatan feed |
| `validations.second.date` | Visible | Visible | Editable | Incident date (`YYYY-MM-DD`) on cards & timeline |
| `validations.second.context` | Visible (PII-redacted) | Visible (PII-redacted) | Editable | Primary thread summary body on `/reports/<report_id>` |
| `validations.second.category[]` | Visible | Visible | Editable | Category filter pills (`Bencana Alam`, `Banjir`, `Kerusakan Infrastruktur`, etc.) |
| `validations.second.authorities[]` | Visible (`name`, `response`, `source`) | Visible (all + `score`, `confidence`) | Editable | Routes report to `/opd`; renders authority badges & links to `/scorecard/<authority_slug>` |
| `validations.second.priority_score` | Visible | Visible | Visible | Default feed sort order (replaces social media likes) |
| `validations.second.priority_breakdown` | Visible (`urgency_impact`, `evidence_completeness`) | Visible | Visible | Transparency tooltip/bar explaining why a report is high priority |
| `validations.second.confidence` | Badge (`high`/`medium`/`low`) | Visible | Visible | Verification confidence indicator |
| `validations.second.sources[]` | Visible (domains/URLs) | Visible | Visible | Corroborating external news/OSINT citations on `/reports/<report_id>` |
| `validations.second.sensitivity_tier` | Badge (`public_service` / `sensitive_legal`) | Visible (triggers Due Process mode) | Editable | Controls Proof-of-Action vs Procedural Status rules |
| `validations.second.publishing_decision` & `decision_reason` | `decision_reason` in `/audit-log` | Visible in dossier | Visible & Overridable | Determines Publishing Gate destination (Section 3) |
| `post.thumbnail_bob` & `post.data.thumbnail_frames[].frame_bob` | Visible (PII-blurred if needed) | Visible | Visible | Media gallery on `/reports/<report_id>` (served via signed/proxied media URL) |
| `post.data.thumbnail_frames[].context` (OCR) | Hidden (collapsed/omitted) | Visible in dossier | Visible | Supporting OCR evidence for OPD & Verifier inspection |
| `post.caption`, `post.url`, `post.source` | `source` badge only (raw social URL hidden on sensitive cases) | Visible in dossier | Visible | Prevents brigading / *trial by social media* on public view |
| `post.data.uploader`, `uploader_id`, `channel`, `comments[].author*` | **NEVER EXPOSED** | **NEVER EXPOSED** | Internal-only (bot/credibility check) | Strict citizen privacy & anti-doxxing rule from `README.md` Pilar 1A |
| `post.data.like_count`, `comment_count` | **HIDDEN** (not used for ranking) | Hidden / low-emphasis | Visible (for virality contrast) | Enforces anti-*"No Viral No Justice"* design |
| `validations.first.*` | Hidden | Hidden | Visible | 2A First Validate diagnostics (`thumbnail_actionable`, `complaint_category_probabilities`) |
| `osint.*` (`model`, `agent`, `decision_model`, `executed_at`, `duration_seconds`, `images_inspected`, `comments_inspected`) | Compact verification stamp (`executed_at`, `images_inspected`) | Visible in dossier | Full telemetry | AI transparency badge on `/reports/<report_id>` & audit diagnostics |

---

## 6. Concrete End-to-End Walkthrough Example

Using a validated `auto_publish` flood incident in **Kota Bandung, Jawa Barat -> Cinambo (`Jalan Rumah Sakit`)** (`type = "KOTA"`, `regency = "Bandung"`, `provinsi = "Jawa Barat"`) with `priority_score = 0.7305` (`urgency_impact = 0.72`, `evidence_completeness = 0.75`), `category = ["Bencana Alam", "Banjir"]`, and three routed authorities (`BPBD Kota Bandung`, `Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung`, `Polrestabes Bandung`):

1. **Landing Page (`/`):**
   - Lists `Kota Bandung` as the highlighted active pilot regency (`/r/kota-bandung`) alongside other regencies (e.g., `Kabupaten Bandung` -> `/r/kabupaten-bandung`, `Kota Cimahi` -> `/r/kota-cimahi`).
   - Surfaces the Cinambo flood report near the top of the priority feed (`0.73`) despite having only `5` Instagram likes.
2. **Regency Hub (`/r/kota-bandung`):**
   - Shows `Kota Bandung` KPIs with `Jawa Barat` displayed as provincial metadata, lists `Cinambo` under the Kecamatan directory (`/r/kota-bandung/cinambo`), and provides tabs for `/r/kota-bandung/needs-evidence`, `/r/kota-bandung/scorecard`, and `/r/kota-bandung/audit-log`.
3. **Kecamatan Feed (`/r/kota-bandung/cinambo`):**
   - Filters reports to Kecamatan Cinambo in Kota Bandung; displays `Jalan Rumah Sakit` as a road filter chip and `Banjir` / `Bencana Alam` category pills.
4. **Canonical Report Thread (`/reports/rep_01jfk9x2`):**
   - Breadcrumbs: `Home (/) > Kota Bandung (/r/kota-bandung) > Cinambo (/r/kota-bandung/cinambo)`.
   - Renders the PII-redacted `context`, 3 inspected frames, corroborating sources (`terasbandung.com`, `wikipedia.org`), active SLA clock, and authority links:
     - `/scorecard/bpbd-kota-bandung`
     - `/scorecard/dinas-sumber-daya-air-dan-bina-marga-dsdabm-kota-bandung`
     - `/scorecard/polrestabes-bandung`
   - Citizen action buttons link to `/reports/rep_01jfk9x2/evidence` (**Tambah Bukti**) and `/reports/rep_01jfk9x2/dispute` (**Sanggah Penyelesaian**, unlocked once marked `Selesai`).
5. **Internal OPD View (`/opd/cases/rep_01jfk9x2`):**
   - Appears in the inbox of `BPBD Kota Bandung` and `DSDABM Kota Bandung` (high responsibility score) and `Polrestabes Bandung` (medium responsibility score) with OCR frame transcripts and the AI-audited official response composer.
