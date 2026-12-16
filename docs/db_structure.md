# Eval Grand — Database Structure & Schema Specification

> **Target RDBMS:** PostgreSQL 16+ (Dual-Schema Architecture: `core` & `ai`)  
> **Scope:** Canonical relational + JSONB database design for `services/core` (Forum, Governance, SLA, Auth, Scorecard) and `services/ai` (migrating/mirroring `services/ai/data/validation.sqlite3`), including dynamic upsert workflows for `provinsi`, `regency` (`KOTA`/`KABUPATEN`), `kecamatan`, and `authorities` during `core.report` ingestion.  
> **Sources of Truth:** [README.md](../README.md), [docs/sitemap.md](./sitemap.md), [docs/pipeline-flowchart.md](./pipeline-flowchart.md), [services/ai/schemas.py](../services/ai/schemas.py), [services/ai/scripts/second_validate.py](../services/ai/scripts/second_validate.py), [services/ai/storage.py](../services/ai/storage.py), [services/core/README.md](../services/core/README.md), [core_input.json](../core_input.json), and [apps/web/src/types/core.ts](../apps/web/src/types/core.ts).

---

## 1. Architecture Overview & Schema Boundaries

Eval Grand uses a **single PostgreSQL 16+ cluster** separated into **two logical schemas** to reflect service ownership and enforce strict data privacy:

1. **`core` schema (`services/core`)** — System of record for the Standalone Dual-View Forum:
   - Dynamic upsert master data (`provinces`, `regencies`, `kecamatans`, `authorities`, `authority_regencies`).
   - Canonical validated reports, categories, authority routing, corroborating OSINT sources, and media frames (`reports`, `report_categories`, `report_authorities`, `report_sources`, `report_frames`).
   - **Strict PII-isolated raw intake** (`report_raw_intakes`) storing citizen uploader handles/IDs, raw comments, virality metrics (`like_count`, `comment_count`), raw crawler metadata, and 2A diagnostics in a table that public queries never touch.
   - Operational governance tables derived from the `apps/web` prototype and `docs/sitemap.md`: RBAC (`users`, `sessions`), OPD/APH replies with AI Reaction Quality Audit (`official_responses`), moderated citizen actions (`citizen_contributions`), SLA auto-escalations (`sla_escalations`), an append-only immutable ledger (`audit_logs`), and a real-time scorecard view (`v_authority_scorecard`).
2. **`ai` schema (`services/ai`)** — Pipeline deduplication and validation staging store:
   - Migrates and mirrors the existing SQLite store ([`services/ai/data/validation.sqlite3`](../services/ai/data/validation.sqlite3) managed by [`services/ai/storage.py`](../services/ai/storage.py)) into `ai.validated_posts`.
   - Keeps `services/ai` decoupled from `services/core`: there is **no hard cross-schema foreign key** between `ai.validated_posts.url` and `core.report_raw_intakes.post_url`; they correlate logically by canonical `post_url`.

### 1.1 Key Design Principles

| Principle | Database Enforcement Mechanism |
| :--- | :--- |
| **Anti-*"No Viral No Justice"*** | `core.reports` stores only non-viral `priority_score` (`0.65 × urgency_impact + 0.35 × evidence_completeness`) and `clustered_post_count`. Engagement counts (`like_count`, `comment_count`) are banished to `core.report_raw_intakes` and never indexed for feed sorting. |
| **Anti-*"Trial by Social Media"* & PII Redaction** | Uploader identities (`uploader`, `uploader_id`, `channel`) and raw comments (`comments_jsonb`) exist **only** in `core.report_raw_intakes`. Public queries only read `core.reports` and public child tables; `core.report_frames.ocr_context` is excluded from public projections. |
| **Dynamic Upsert Master Data (No Location/Authority Enums)** | `provinsi`, `regency`, `kecamatan`, and `authorities` names are **not** PostgreSQL `ENUM` types (only the closed administrative type `core.regency_type` = `'KOTA' | 'KABUPATEN'` is an enum). They are upserted dynamically by normalized `slug` inside the `core.report` consumer transaction (and when a Verifier edits location/routing). |
| **Opaque Public Identifiers** | Every `core` table uses **UUIDv7** (`UUID`) as its internal primary key for B-Tree locality and zero enumeration leaks. Public URLs (`/reports/:report_id`) use `core.reports.public_id` (e.g., `rep_01jfk9x2`), never raw social URLs or sequential integers. |
| **Multi-Post Clustering Readiness** | `core.reports` has a **1-to-Many** relationship with `core.report_raw_intakes` (`UNIQUE(post_url)`, `is_primary`, `clustered_post_count`). Works 1:1 in MVP and supports Pilar 2B unique-report clustering without future schema migrations. |
| **Immutable Governance Ledger** | `core.audit_logs` is append-only and protected at the database layer by a `BEFORE UPDATE OR DELETE` trigger (`core.prevent_audit_log_mutation()`). |
| **BlockObject Media References** | Binary assets (thumbnails, video frames, Proof-of-Action photos, citizen attachments) are stored in Hugging Face BlockObject (`services/bob.py`) and referenced via `*_bob` keys; `services/core` mints signed/proxied URLs at read time. |

### 1.2 Role-to-Table Access Boundary

```mermaid
flowchart LR
    Public["Public Accountability View\n(/, /r/*, /reports/*, /scorecard, /audit-log)"]
    OPD["Internal OPD Workspace\n(/opd/* — OPD_RESPONDER)"]
    Verifier["Verifier Console\n(/verifier/* — VERIFIER)"]
    AI["AI Validation Workers\n(services/ai — 2A & 2B)"]

    subgraph CorePublic["core — Public-Safe Tables"]
        T_Pub["provinces • regencies • kecamatans • authorities\nreports (published) • report_categories\nreport_authorities • report_sources\nreport_frames (excl. ocr_context)\nofficial_responses • v_authority_scorecard\naudit_logs (internal_only = FALSE)"]
    end

    subgraph CoreOPD["core — Operational Dossier Additions"]
        T_OPD["report_frames.ocr_context\nsla_escalations\nusers / sessions (self)"]
    end

    subgraph CoreInternal["core — Verifier & Internal-Only (PII)"]
        T_Int["report_raw_intakes\n(uploader, uploader_id, comments_jsonb,\nlike_count, raw_metadata, 2A scores)\ncitizen_contributions (moderation)\naudit_logs (internal_only = TRUE)"]
    end

    subgraph AISchema["ai — Validation Store"]
        T_AI["ai.validated_posts\n(mirrors validation.sqlite3)"]
    end

    Public --> CorePublic
    OPD --> CorePublic
    OPD --> CoreOPD
    Verifier --> CorePublic
    Verifier --> CoreOPD
    Verifier --> CoreInternal
    AI --> AISchema
    AISchema -. "RMQ core.report\n(logical post_url link)" .-> CoreInternal
```

---

## 2. Entity-Relationship Diagrams

### 2.1 `core` Schema — Master Data, Canonical Reports & PII-Isolated Raw Intake

```mermaid
erDiagram
    core_provinces {
        uuid id PK
        text slug UK
        text name
        timestamptz created_at
        timestamptz updated_at
    }

    core_regencies {
        uuid id PK
        uuid province_id FK
        enum regency_type
        text slug UK
        text name
        boolean is_pilot
        timestamptz created_at
        timestamptz updated_at
    }

    core_kecamatans {
        uuid id PK
        uuid regency_id FK
        text slug
        text name
        timestamptz created_at
        timestamptz updated_at
    }

    core_authorities {
        uuid id PK
        text slug UK
        text name
        text authority_type
        text escalation_contact
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    core_authority_regencies {
        uuid authority_id PK,FK
        uuid regency_id PK,FK
        timestamptz first_seen_at
    }

    core_reports {
        uuid id PK
        text public_id UK
        uuid province_id FK
        uuid regency_id FK
        uuid kecamatan_id FK
        text jalan
        date incident_date
        text context
        enum confidence
        boolean is_recent_incident
        boolean is_genuine_complaint
        enum sensitivity_tier
        numeric priority_score
        numeric urgency_impact
        numeric evidence_completeness
        integer clustered_post_count
        enum publishing_decision
        enum initial_publishing_decision
        text decision_reason
        timestamptz published_at
        text primary_source_platform
        enum sla_status
        smallint sla_hours_limit
        timestamptz sla_deadline_at
        timestamptz sla_escalated_at
        timestamptz resolved_at
        text_arr missing_evidence_hints
        text osint_model
        text osint_agent
        text decision_model
        timestamptz osint_executed_at
        numeric osint_duration_seconds
        smallint osint_images_inspected
        smallint osint_comments_inspected
        timestamptz created_at
        timestamptz updated_at
    }

    core_report_categories {
        uuid report_id PK,FK
        enum category PK
        boolean is_primary
    }

    core_report_authorities {
        uuid id PK
        uuid report_id FK
        uuid authority_id FK
        enum responsibility_score
        enum llm_confidence
        text osint_detected_response
        text_arr osint_response_sources
        timestamptz created_at
    }

    core_report_sources {
        uuid id PK
        uuid report_id FK
        text source_ref
        timestamptz created_at
    }

    core_report_frames {
        uuid id PK
        uuid report_id FK
        uuid raw_intake_id FK
        smallint frame_order
        text frame_bob
        boolean is_thumbnail
        boolean is_pii_blurred
        text ocr_context
        timestamptz created_at
    }

    core_report_raw_intakes {
        uuid id PK
        uuid report_id FK
        boolean is_primary
        text post_url UK
        text source_platform
        timestamptz taken_at
        text caption
        text thumbnail_bob
        text media_type
        text title
        numeric duration_seconds
        text uploader
        text uploader_id
        text channel
        jsonb comments_jsonb
        integer like_count
        integer comment_count
        text_arr followed_tags
        boolean looked_up
        jsonb raw_metadata_jsonb
        boolean first_validation_matched
        text first_validation_reason
        boolean first_validation_evaluated_caption
        boolean first_validation_evaluated_thumbnail
        jsonb first_validation_scores_jsonb
        timestamptz ingested_at
    }

    core_provinces ||--o{ core_regencies : "contains"
    core_regencies ||--o{ core_kecamatans : "contains"
    core_provinces ||--o{ core_reports : "metadata_nullable"
    core_regencies ||--o{ core_reports : "locates_nullable"
    core_kecamatans ||--o{ core_reports : "locates_nullable"
    core_regencies ||--o{ core_authority_regencies : "scoped_in"
    core_authorities ||--o{ core_authority_regencies : "operates_in"

    core_reports ||--|{ core_report_categories : "classified_as"
    core_reports ||--o{ core_report_authorities : "routed_to"
    core_authorities ||--o{ core_report_authorities : "responsible_for"
    core_reports ||--o{ core_report_sources : "corroborated_by"
    core_reports ||--o{ core_report_frames : "displays_media"
    core_reports ||--|{ core_report_raw_intakes : "clustered_from"
    core_report_raw_intakes ||--o{ core_report_frames : "source_of"
```

### 2.2 `core` Governance, Auth, Responses, SLA, Audit & `ai` Schema Linkage

```mermaid
erDiagram
    core_authorities {
        uuid id PK
        text slug UK
        text name
    }

    core_regencies {
        uuid id PK
        enum regency_type
        text slug UK
        text name
    }

    core_reports {
        uuid id PK
        text public_id UK
        enum sla_status
        enum publishing_decision
    }

    core_users {
        uuid id PK
        text email UK
        text password_hash
        enum role
        text display_label
        uuid authority_id FK
        boolean is_active
        timestamptz last_login_at
        timestamptz created_at
        timestamptz updated_at
    }

    core_sessions {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        text user_agent
        inet ip_address
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }

    core_official_responses {
        uuid id PK
        uuid report_id FK
        uuid authority_id FK
        uuid responder_user_id FK
        text message
        enum audit_status
        boolean requested_resolution
        boolean audit_is_substantive
        text audit_label
        text_arr audit_missing_elements
        text audit_explanation
        text audit_model
        text proof_of_action_note
        text proof_of_action_media_bob
        text procedural_status
        text registration_number
        boolean is_resolution
        timestamptz created_at
    }

    core_citizen_contributions {
        uuid id PK
        uuid report_id FK
        enum type
        enum status
        text jalan_landmark
        date observed_date
        text note
        text attachment_bob
        text attachment_label
        jsonb ai_validation_jsonb
        uuid reviewed_by_user_id FK
        timestamptz reviewed_at
        text reviewer_reason
        timestamptz created_at
    }

    core_sla_escalations {
        uuid id PK
        uuid report_id FK
        uuid authority_id FK
        enum reason
        smallint escalation_level
        timestamptz previous_deadline_at
        timestamptz new_deadline_at
        text notified_target
        timestamptz escalated_at
    }

    core_audit_logs {
        uuid id PK
        timestamptz occurred_at
        enum actor_role
        uuid actor_user_id FK
        text actor_label
        enum action
        uuid report_id FK
        uuid regency_id FK
        text reason
        jsonb metadata_jsonb
        boolean internal_only
    }

    core_report_raw_intakes {
        uuid id PK
        uuid report_id FK
        text post_url UK
    }

    ai_validated_posts {
        text url PK
        text source
        text status
        text stage
        text thumbnail_bob
        text reason
        jsonb scores_json
        jsonb payload_json
        timestamptz created_at
        timestamptz updated_at
    }

    core_authorities ||--o{ core_users : "scopes_opd_responder"
    core_users ||--o{ core_sessions : "owns"
    core_reports ||--o{ core_official_responses : "answered_by"
    core_authorities ||--o{ core_official_responses : "responds_as"
    core_users ||--o{ core_official_responses : "submitted_by"
    core_reports ||--o{ core_citizen_contributions : "receives"
    core_users ||--o{ core_citizen_contributions : "reviewed_by"
    core_reports ||--o{ core_sla_escalations : "escalates"
    core_authorities ||--o{ core_sla_escalations : "target_authority"
    core_reports ||--o{ core_audit_logs : "logged_for"
    core_regencies ||--o{ core_audit_logs : "regional_scope"
    core_users ||--o{ core_audit_logs : "performed_by"
    core_reports ||--|{ core_report_raw_intakes : "ingested_from"
    ai_validated_posts ||..o| core_report_raw_intakes : "logical_post_url_link"
```

---

## 3. PostgreSQL ENUM Types (`core` Schema)

Controlled vocabularies defined in `services/ai/schemas.py` and workflow states defined in `apps/web/src/types/core.ts` are modeled as PostgreSQL `ENUM` types. Location and authority names (`provinsi`, `regency`, `kecamatan`, `authorities`) are intentionally **excluded** from enums and stored as dynamic upsert tables (Section 4.1), while `core.regency_type` constrains the closed Indonesian administrative split (`KOTA` | `KABUPATEN`).

| ENUM Type | Allowed Values | Source of Truth |
| :--- | :--- | :--- |
| `core.regency_type` | `'KOTA'`, `'KABUPATEN'` | `services/ai/schemas.py` (`RegencyType`) |
| `core.confidence_level` | `'low'`, `'medium'`, `'high'` | `services/ai/schemas.py` (`ConfidenceLevel`) |
| `core.incident_category` | `'Bencana Alam'`, `'Tanah Longsor'`, `'Banjir'`, `'Kerusakan Infrastruktur'`, `'Kecelakaan'`, `'Kriminalitas'`, `'Sosial'`, `'Lingkungan'`, `'Lainnya'` | `services/ai/schemas.py` (`IncidentCategory`) |
| `core.sensitivity_tier` | `'public_service'`, `'sensitive_legal'`, `'needs_evidence'` | `services/ai/schemas.py` (`OsintExtractionResult.sensitivity_tier`) |
| `core.publishing_decision` | `'auto_publish'`, `'human_verifier'`, `'needs_more_evidence'`, `'reject'` | `services/ai/schemas.py` (`SecondValidateResult.publishing_decision`) |
| `core.sla_status` | `'on_track'`, `'approaching'`, `'normative'`, `'overdue'`, `'resolved'`, `'disputed'` | `apps/web/src/types/core.ts` (`SlaStatus`) |
| `core.user_role` | `'OPD_RESPONDER'`, `'VERIFIER'`, `'ADMIN'` *(Public citizens are unauthenticated)* | `docs/sitemap.md` Section 4 & `apps/web/src/types/core.ts` |
| `core.contribution_type` | `'evidence'`, `'dispute'`, `'needs_evidence_contribute'` | `apps/web/src/types/core.ts` (`CitizenContribution.type`) |
| `core.contribution_status` | `'pending'`, `'approved'`, `'rejected'` | `apps/web/src/types/core.ts` (`CitizenContribution.status`) |
| `core.audit_actor_role` | `'SYSTEM_GATE'`, `'VERIFIER'`, `'OPD_RESPONDER'`, `'SLA_WORKER'`, `'ADMIN'` | `apps/web/src/types/core.ts` (`AuditLogEntry.actor_role`) |
| `core.audit_action` | `'AUTO_PUBLISH'`, `'QUEUE_VERIFIER'`, `'QUEUE_NEEDS_EVIDENCE'`, `'REJECT'`, `'VERIFIER_APPROVE'`, `'VERIFIER_HOLD'`, `'VERIFIER_REJECT'`, `'OPD_RESPONSE'`, `'OPD_RESOLVE'`, `'SLA_OVERDUE_ESCALATION'`, `'CONTRIBUTION_APPROVED'`, `'CONTRIBUTION_REJECTED'`, `'SLA_REOPENED_DISPUTE'`, `'USER_PASSWORD_RESET'`, `'AI_FIRST_VALIDATE_MATCHED'`, `'AI_FIRST_VALIDATE_REJECTED'` | `apps/web/src/types/core.ts` (`AuditLogEntry.action`) & `services/core` internal AI storage |
| `core.escalation_reason` | `'sla_overdue'`, `'citizen_dispute_reopen'` | `README.md` Pilar 4 & `apps/web/src/pages/opd/OpdPages.tsx` |
| `core.response_audit_status` | `'pending'`, `'completed'`, `'failed'` | Async Pilar 4 AI Reaction Quality Audit (`ai.audit_authority_message` -> `core.audit_authority_message`) |

---

## 4. Table & Column Dictionaries — `core` Schema

### 4.1 Dynamic Upsert Master Data (Not Enums)

These five tables are populated dynamically via `INSERT ... ON CONFLICT DO UPDATE` whenever `services/core` consumes a `CoreReportPayload` from `core.report` (or when a Verifier edits location/authority assignments).

#### `core.provinces`
Stores verified Indonesian provinces (without `"Provinsi"` prefix) as non-routing administrative metadata.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7 generated by `services/core`) |
| `slug` | `TEXT` | NO | — | `UNIQUE`; normalized via `normalizeProvinceSlug` (e.g. `jawa-barat`) |
| `name` | `TEXT` | NO | — | Canonical display name (e.g. `"Jawa Barat"`) |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | First-seen timestamp |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | Last upsert/update timestamp |

#### `core.regencies`
Stores verified Indonesian cities (`KOTA`) and regencies (`KABUPATEN`), backing `/r/:regency`.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7 generated by `services/core`) |
| `province_id` | `UUID` | YES | `NULL` | `FK -> core.provinces(id) ON DELETE SET NULL` (metadata parent province) |
| `regency_type` | `core.regency_type` | NO | — | `'KOTA'` or `'KABUPATEN'` |
| `slug` | `TEXT` | NO | — | `UNIQUE`; full type-prefixed slug via `normalizeRegencySlug` (e.g. `kota-bandung`, `kabupaten-bandung`) |
| `name` | `TEXT` | NO | — | Bare canonical regency name without prefix (e.g. `"Bandung"`, `"Jakarta Timur"`) |
| `is_pilot` | `BOOLEAN` | NO | `FALSE` | Marks active pilot regencies featured on `/` (e.g. `kota-bandung`) |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | First-seen timestamp |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | Last upsert/update timestamp |

#### `core.kecamatans`
Stores verified Indonesian sub-districts (without `"Kecamatan"` prefix), scoped under a regency, backing `/r/:regency/:kecamatan_name`.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `regency_id` | `UUID` | NO | — | `FK -> core.regencies(id) ON DELETE RESTRICT` |
| `slug` | `TEXT` | NO | — | `UNIQUE (regency_id, slug)`; `CHECK (slug NOT IN ('needs-evidence', 'scorecard', 'audit-log'))` enforcing `docs/sitemap.md` Section 2.3 (app prefixes colliding names with `kec-`) |
| `name` | `TEXT` | NO | — | Canonical display name (e.g. `"Cinambo"`) |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | First-seen timestamp |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | Last upsert/update timestamp |

#### `core.authorities`
Stores responsible Pemda OPDs, APH units (Polres/Polda), and vertical agencies discovered by OSINT or registered for responder accounts, backing `/scorecard/:authority_slug` and `/opd/*`.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `slug` | `TEXT` | NO | — | `UNIQUE`; normalized via `normalizeAuthoritySlug` (e.g. `bpbd-kota-bandung`) |
| `name` | `TEXT` | NO | — | Canonical authority name (e.g. `"BPBD Kota Bandung"`) |
| `authority_type` | `TEXT` | NO | `'opd'` | `CHECK (authority_type IN ('opd', 'aph', 'vertical_agency', 'other'))` |
| `escalation_contact` | `TEXT` | YES | `NULL` | Optional email/webhook target for SLA auto-escalation notifications |
| `is_active` | `BOOLEAN` | NO | `TRUE` | Allows soft-deactivating merged/renamed agencies without breaking history |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | First-seen timestamp |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | Last upsert/update timestamp |

#### `core.authority_regencies`
Many-to-Many bridge linking upserted authorities to regencies in which they operate, populated automatically during `core.report` ingestion to accelerate `/r/:regency/scorecard`.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `authority_id` | `UUID` | NO | — | `PK, FK -> core.authorities(id) ON DELETE CASCADE` |
| `regency_id` | `UUID` | NO | — | `PK, FK -> core.regencies(id) ON DELETE CASCADE` |
| `first_seen_at` | `TIMESTAMPTZ` | NO | `NOW()` | Timestamp when authority was first linked to this regency |

---

### 4.2 Canonical Reports & Public-Safe Evidence

#### `core.reports`
Central report entity combining verified 2B OSINT output, non-viral priority scoring, Tiered Confidence Gate status, and Public SLA tracking. **Contains zero citizen PII and zero social engagement counts.**

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `public_id` | `TEXT` | NO | — | `UNIQUE`; URL-safe opaque ID (e.g. `rep_01jfk9x2`) used in `/reports/:report_id` |
| `province_id` | `UUID` | YES | `NULL` | `FK -> core.provinces(id) ON DELETE SET NULL`; nullable display metadata when OSINT returns `""` |
| `regency_id` | `UUID` | YES | `NULL` | `FK -> core.regencies(id) ON DELETE SET NULL`; nullable when OSINT returns `""` or `type = null` |
| `kecamatan_id` | `UUID` | YES | `NULL` | `FK -> core.kecamatans(id) ON DELETE SET NULL`; nullable when OSINT returns `""` |
| `jalan` | `TEXT` | NO | `''` | Verified road/corridor landmark (`validations.second.location.jalan`) |
| `incident_date` | `DATE` | YES | `NULL` | Parsed from `validations.second.date` (`YYYY-MM-DD`); nullable if unparseable/missing |
| `context` | `TEXT` | NO | — | PII-redacted factual Indonesian summary (`validations.second.context`); editable by Verifier |
| `confidence` | `core.confidence_level` | NO | — | Overall 2B OSINT verification confidence |
| `is_recent_incident` | `BOOLEAN` | NO | — | Pilar 2B anti-repost flag |
| `is_genuine_complaint` | `BOOLEAN` | NO | — | Pilar 2B anti-sarcasm/spam flag |
| `sensitivity_tier` | `core.sensitivity_tier` | NO | — | Controls Proof-of-Action vs Due Process Exception rules |
| `priority_score` | `NUMERIC(5,4)` | NO | `0.0000` | `CHECK (priority_score >= 0 AND priority_score <= 1)`; non-viral composite score |
| `urgency_impact` | `NUMERIC(5,4)` | YES | `NULL` | `CHECK (urgency_impact >= 0 AND urgency_impact <= 1)`; Jev 1.14 sub-score |
| `evidence_completeness` | `NUMERIC(5,4)` | YES | `NULL` | `CHECK (evidence_completeness >= 0 AND evidence_completeness <= 1)`; Jev 1.14 sub-score |
| `clustered_post_count` | `INTEGER` | NO | `1` | `CHECK (clustered_post_count >= 1)`; count of unique social posts clustered into this report |
| `publishing_decision` | `core.publishing_decision` | NO | — | Current effective Publishing Gate state (updated when Verifier approves/holds/rejects) |
| `initial_publishing_decision` | `core.publishing_decision` | NO | — | Original automated 2B gate decision preserved for AI accuracy auditing |
| `decision_reason` | `TEXT` | NO | `''` | Human-readable gate rationale (`validations.second.decision_reason` or latest verifier reason) |
| `published_at` | `TIMESTAMPTZ` | YES | `NULL` | Timestamp when report entered `auto_publish` (either immediately or via Verifier approval) |
| `primary_source_platform` | `TEXT` | NO | `'unknown'` | Non-PII platform badge (e.g. `instagram:tags`, `x:search`) |
| `sla_status` | `core.sla_status` | NO | `'on_track'` | Current Public SLA Clock state (from `apps/web`) |
| `sla_hours_limit` | `SMALLINT` | NO | `48` | `CHECK (sla_hours_limit > 0)`; e.g. `24` when `priority_score >= 0.80`, else `48` |
| `sla_deadline_at` | `TIMESTAMPTZ` | YES | `NULL` | Active SLA deadline (set on publication; reset to +24h on approved dispute) |
| `sla_escalated_at` | `TIMESTAMPTZ` | YES | `NULL` | Timestamp of latest auto-escalation |
| `resolved_at` | `TIMESTAMPTZ` | YES | `NULL` | Timestamp when marked `resolved` (cleared if reopened via dispute) |
| `missing_evidence_hints` | `TEXT[]` | NO | `'{}'` | Structured missing-cue hints for `/needs-evidence` cards (e.g. `['Nama Kecamatan', 'Nama Jalan / Patokan Lokasi']`) |
| `osint_model` | `TEXT` | YES | `NULL` | Harness LLM model ID (`osint.model`, e.g. `gemini-4-hydrogen`) |
| `osint_agent` | `TEXT` | YES | `NULL` | Harness agent name (`osint.agent`, e.g. `osint-extractor`) |
| `decision_model` | `TEXT` | YES | `NULL` | Decision API model ID (`osint.decision_model`, e.g. `jev-1.14`) |
| `osint_executed_at` | `TIMESTAMPTZ` | NO | `NOW()` | Timestamp of 2B OSINT run (`osint.executed_at`) |
| `osint_duration_seconds` | `NUMERIC(8,3)` | NO | `0.000` | Total 2B run duration (`osint.duration_seconds`) |
| `osint_images_inspected` | `SMALLINT` | NO | `0` | Number of frames inspected by Harness (`osint.images_inspected`) |
| `osint_comments_inspected` | `SMALLINT` | NO | `0` | Number of pruned comments inspected (`osint.comments_inspected`) |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Record creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | Record last update timestamp |

#### `core.report_categories`
Multi-label incident category assignment (`validations.second.category[]`).

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `report_id` | `UUID` | NO | — | `PK, FK -> core.reports(id) ON DELETE CASCADE` |
| `category` | `core.incident_category` | NO | — | `PK`; one of the 9 controlled Indonesian categories |
| `is_primary` | `BOOLEAN` | NO | `FALSE` | `TRUE` for `category[0]` (used for thread headline prefix) |

#### `core.report_authorities`
Routes a report to one or more upserted authorities (`validations.second.authorities[]`) with OSINT responsibility scoring and any pre-existing public response detected during OSINT.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `report_id` | `UUID` | NO | — | `FK -> core.reports(id) ON DELETE CASCADE` |
| `authority_id` | `UUID` | NO | — | `FK -> core.authorities(id) ON DELETE RESTRICT`; `UNIQUE (report_id, authority_id)` |
| `responsibility_score` | `core.confidence_level` | NO | — | Maps `authorities[].score` (`high` = Utama, `medium`/`low` = Pendukung) |
| `llm_confidence` | `core.confidence_level` | NO | — | Maps `authorities[].confidence` (visible to OPD & Verifier only) |
| `osint_detected_response` | `TEXT` | YES | `NULL` | Pre-existing public statement found by OSINT (`authorities[].response`) |
| `osint_response_sources` | `TEXT[]` | NO | `'{}'` | Source URLs/domains for OSINT-detected response (`authorities[].source[]`) |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Routing assignment timestamp |

#### `core.report_sources`
Corroborating external news/OSINT citations (`validations.second.sources[]`).

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `report_id` | `UUID` | NO | — | `FK -> core.reports(id) ON DELETE CASCADE` |
| `source_ref` | `TEXT` | NO | — | Domain or URL (e.g. `terasbandung.com`); `UNIQUE (report_id, source_ref)` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Insertion timestamp |

#### `core.report_frames`
Curated visual frames extracted during Pilar 1B (`post.data.thumbnail_frames[]`) or approved citizen evidence images.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `report_id` | `UUID` | NO | — | `FK -> core.reports(id) ON DELETE CASCADE` |
| `raw_intake_id` | `UUID` | YES | `NULL` | `FK -> core.report_raw_intakes(id) ON DELETE SET NULL`; nullable for frames added later via citizen contributions |
| `frame_order` | `SMALLINT` | NO | `0` | Display ordering (`0`, `1`, `2`, ...) |
| `frame_bob` | `TEXT` | NO | — | BlockObject storage key (e.g. `eg-dump/frames/instagram:tags/...jpg`); resolved to signed URL by API |
| `is_thumbnail` | `BOOLEAN` | NO | `FALSE` | `TRUE` if this frame is the primary thumbnail |
| `is_pii_blurred` | `BOOLEAN` | NO | `FALSE` | Tracks whether PII blurring has been applied for public rendering |
| `ocr_context` | `TEXT` | YES | `NULL` | RapidOCR transcript (`thumbnail_frames[].context`). **Restricted: OPD & Verifier only — MUST be omitted in public API queries.** |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Insertion timestamp |

---

### 4.3 Strict PII-Isolated Raw Intake (1:N Clustering)

#### `core.report_raw_intakes`
> [!CAUTION]
> **STRICT PRIVACY BOUNDARY:** This table holds raw citizen social-media identifiers (`uploader`, `uploader_id`, `channel`, raw `comments_jsonb`), engagement counts (`like_count`, `comment_count`), raw social post URLs, and 2A First Validate diagnostics. **Public and OPD API handlers MUST NEVER query this table** (only Verifier endpoints and internal ingestion/clustering workers may read it).

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `report_id` | `UUID` | NO | — | `FK -> core.reports(id) ON DELETE CASCADE` (1:N supports multi-post clustering) |
| `is_primary` | `BOOLEAN` | NO | `TRUE` | `TRUE` for the seed post that created the canonical report; `FALSE` for clustered follow-up posts |
| `post_url` | `TEXT` | NO | — | `UNIQUE`; canonical source post URL (`post.url`). Logical correlation key to `ai.validated_posts.url` |
| `source_platform` | `TEXT` | NO | — | Crawler source identifier (`post.source`, e.g. `instagram:tags`) |
| `taken_at` | `TIMESTAMPTZ` | YES | `NULL` | Original social post timestamp (`post.taken_at`) |
| `caption` | `TEXT` | YES | `NULL` | Raw unredacted social caption (`post.caption`) |
| `thumbnail_bob` | `TEXT` | YES | `NULL` | BlockObject key for raw thumbnail (`post.thumbnail_bob`) |
| `media_type` | `TEXT` | YES | `NULL` | `post.data.media_type` (`video`, `image`, `carousel`, etc.) |
| `title` | `TEXT` | YES | `NULL` | `post.data.title` |
| `duration_seconds` | `NUMERIC(8,2)` | YES | `NULL` | `post.data.duration` (video length in seconds) |
| `uploader` | `TEXT` | YES | `NULL` | **PII (Internal-Only):** `post.data.uploader` |
| `uploader_id` | `TEXT` | YES | `NULL` | **PII (Internal-Only):** `post.data.uploader_id` |
| `channel` | `TEXT` | YES | `NULL` | **PII (Internal-Only):** `post.data.channel` |
| `comments_jsonb` | `JSONB` | NO | `'[]'::jsonb` | **PII (Internal-Only):** Array of `PostCommentPayload` (`post_id`, `text`, `author`, `author_id`, `timestamp`, `like_count`) |
| `like_count` | `INTEGER` | YES | `NULL` | **Verifier-Only Virality Contrast:** `post.data.like_count` (excluded from priority ranking) |
| `comment_count` | `INTEGER` | YES | `NULL` | **Verifier-Only Virality Contrast:** `post.data.comment_count` |
| `followed_tags` | `TEXT[]` | NO | `'{}'` | Hashtags/search tags matched during crawl (`post.followed_tags[]`) |
| `looked_up` | `BOOLEAN` | NO | `FALSE` | Whether Pilar 1B Fulfill completed (`post.looked_up`) |
| `raw_metadata_jsonb` | `JSONB` | YES | `NULL` | Platform-specific crawler metadata (`post.metadata`: `rank`, `code`, `query`, `labels`, etc.) |
| `first_validation_matched` | `BOOLEAN` | YES | `NULL` | `validations.first.matched` |
| `first_validation_reason` | `TEXT` | YES | `NULL` | `validations.first.reason` |
| `first_validation_evaluated_caption` | `BOOLEAN` | YES | `NULL` | `validations.first.evaluated_caption` |
| `first_validation_evaluated_thumbnail` | `BOOLEAN` | YES | `NULL` | `validations.first.evaluated_thumbnail` |
| `first_validation_scores_jsonb` | `JSONB` | YES | `NULL` | `validations.first.scores` (`thumbnail_matches_caption`, `thumbnail_actionable`, `caption_actionable`, `caption_has_context_and_location`, `complaint_category`, `complaint_category_confidence`, `complaint_category_probabilities`) |
| `ingested_at` | `TIMESTAMPTZ` | NO | `NOW()` | Timestamp when `services/core` consumed this intake |

---

### 4.4 Auth & RBAC (`apps/web` + `docs/sitemap.md`)

#### `core.users`
Authenticated operator accounts for `OPD_RESPONDER`, `VERIFIER`, and `ADMIN`. Citizens browse and submit moderated evidence without accounts. Whenever a new authority is inserted into `core.authorities`, `services/core` auto-provisions its first `OPD_RESPONDER` user (`<sanitized_authority_name>@<APP_DOMAIN>`) with a cryptographically random hashed password that an `ADMIN` can reset in `/admin/authorities` (keeping `core.authorities` master data cleanly decoupled from auth identity).

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `email` | `TEXT` | NO | — | `UNIQUE`; normalized lowercase login identifier (auto-provisioned OPD format: `<sanitized_authority_name>@<APP_DOMAIN>`, e.g. `polrestabesbandung@eval-grand.lowres.my.id`) |
| `password_hash` | `TEXT` | NO | — | Argon2id / bcrypt hash (initial OPD user receives a cryptographically random password hash; resettable by `ADMIN`) |
| `role` | `core.user_role` | NO | — | `'OPD_RESPONDER'`, `'VERIFIER'`, or `'ADMIN'` |
| `display_label` | `TEXT` | NO | — | Public/audit actor label (e.g. `"OPD · DSDABM Kota Bandung"`, `"Verifikator Independen #02"`, `"Admin Operasional"`) |
| `authority_id` | `UUID` | YES | `NULL` | `FK -> core.authorities(id) ON DELETE RESTRICT`; enforced via `CHECK ((role = 'OPD_RESPONDER' AND authority_id IS NOT NULL) OR (role IN ('VERIFIER', 'ADMIN') AND authority_id IS NULL))` |
| `is_active` | `BOOLEAN` | NO | `TRUE` | Account status |
| `last_login_at` | `TIMESTAMPTZ` | YES | `NULL` | Last successful login |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | Last update timestamp |

#### `core.sessions`
Stores active/revocable session or refresh token hashes backing `/login` and `/logout`.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `user_id` | `UUID` | NO | — | `FK -> core.users(id) ON DELETE CASCADE` |
| `token_hash` | `TEXT` | NO | — | `UNIQUE`; SHA-256 hash of opaque session/refresh token |
| `user_agent` | `TEXT` | YES | `NULL` | Client User-Agent for security audit |
| `ip_address` | `INET` | YES | `NULL` | Client IP address |
| `expires_at` | `TIMESTAMPTZ` | NO | — | Session expiration timestamp |
| `revoked_at` | `TIMESTAMPTZ` | YES | `NULL` | Populated on `/logout` or forced revocation |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Creation timestamp |

---

### 4.5 Official Responses, Citizen Contributions, SLA Escalations & Immutable Audit Log

#### `core.official_responses`
Stores official government/APH replies on `/opd/cases/:report_id`, the asynchronous Pilar 4 **AI Reaction Quality Audit** output (`ai.audit_authority_message` -> `core.audit_authority_message`), **Proof-of-Action** (`public_service`), and **Due Process Exception** procedural status (`sensitive_legal`).

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `report_id` | `UUID` | NO | — | `FK -> core.reports(id) ON DELETE CASCADE` |
| `authority_id` | `UUID` | NO | — | `FK -> core.authorities(id) ON DELETE RESTRICT` |
| `responder_user_id` | `UUID` | YES | `NULL` | `FK -> core.users(id) ON DELETE SET NULL` (nullable for seeded/migrated entries) |
| `message` | `TEXT` | NO | — | Official response text displayed on `/reports/:report_id` timeline |
| `audit_status` | `core.response_audit_status` | NO | `'pending'` | `'pending'` on submit (HTTP `202`), `'completed'` or `'failed'` when `core.audit_authority_message` returns |
| `requested_resolution` | `BOOLEAN` | NO | `FALSE` | `TRUE` when submitted via `/resolve`; promotes `is_resolution = TRUE` & `core.reports.sla_status = 'resolved'` only after `audit_status = 'completed' AND audit_is_substantive = TRUE` |
| `audit_is_substantive` | `BOOLEAN` | YES | `NULL` | Nullable while `audit_status <> 'completed'`; `TRUE` = substantive action plan, `FALSE` = normative/template (SLA clock keeps running) |
| `audit_label` | `TEXT` | YES | `NULL` | Nullable while `audit_status <> 'completed'`; e.g. `'Respon Substantif Terverifikasi'` or `'Respon Normatif — Butuh Rencana Aksi'` |
| `audit_missing_elements` | `TEXT[]` | NO | `'{}'` | Missing concrete criteria flagged by AI audit (action plan, schedule, PIC) |
| `audit_explanation` | `TEXT` | YES | `NULL` | Nullable while `audit_status <> 'completed'`; human-readable AI audit rationale shown in `ReactionAuditCallout` |
| `audit_model` | `TEXT` | YES | `NULL` | Model or rule engine version that ran the reaction audit (e.g. `jev-1.14`) |
| `proof_of_action_note` | `TEXT` | YES | `NULL` | Closure evidence summary (e.g. Berita Acara number) for `public_service` |
| `proof_of_action_media_bob` | `TEXT` | YES | `NULL` | BlockObject key for Proof-of-Action photo/document |
| `procedural_status` | `TEXT` | YES | `NULL` | Due Process status for `sensitive_legal` (e.g. `"Dalam Penyelidikan"`) |
| `registration_number` | `TEXT` | YES | `NULL` | Official case registration number (e.g. `"LP/B/142/XII/2026/Polrestabes-Bdg"`) |
| `is_resolution` | `BOOLEAN` | NO | `FALSE` | `TRUE` only when this response has been audited substantive and resolves the report (enforced: `NOT is_resolution OR (audit_status = 'completed' AND audit_is_substantive = TRUE)`) |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Submission timestamp (used to calculate median response time) |

#### `core.citizen_contributions`
Stores moderated citizen submissions from `/reports/:report_id/evidence` (**Tambah Bukti**), `/reports/:report_id/dispute` (**Sanggah Penyelesaian**), and `/needs-evidence/:item_id/contribute`. Free-form public commenting is strictly disallowed.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `report_id` | `UUID` | NO | — | `FK -> core.reports(id) ON DELETE CASCADE` |
| `type` | `core.contribution_type` | NO | — | `'evidence'`, `'dispute'`, or `'needs_evidence_contribute'` |
| `status` | `core.contribution_status` | NO | `'pending'` | `'pending'`, `'approved'`, or `'rejected'` |
| `jalan_landmark` | `TEXT` | YES | `NULL` | Optional street/landmark cue supplied by citizen |
| `observed_date` | `DATE` | YES | `NULL` | Field observation date |
| `note` | `TEXT` | NO | — | Factual citizen note (`CHECK (char_length(trim(note)) >= 10)`) |
| `attachment_bob` | `TEXT` | YES | `NULL` | BlockObject key for uploaded photo/video (required in app for `dispute`) |
| `attachment_label` | `TEXT` | YES | `NULL` | Original sanitized filename label shown in verifier queue |
| `ai_validation_jsonb` | `JSONB` | YES | `NULL` | Result of re-running `services/ai` PII redaction / validation on citizen submission |
| `reviewed_by_user_id` | `UUID` | YES | `NULL` | `FK -> core.users(id) ON DELETE SET NULL` |
| `reviewed_at` | `TIMESTAMPTZ` | YES | `NULL` | Verifier review timestamp |
| `reviewer_reason` | `TEXT` | YES | `NULL` | Mandatory moderation rationale copied to `core.audit_logs` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Submission timestamp |

#### `core.sla_escalations`
Tracks automated SLA deadline breaches (`Overdue / Unanswered`) and citizen-dispute SLA reopenings, powering `/opd/sla` and leadership escalation notifications.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `report_id` | `UUID` | NO | — | `FK -> core.reports(id) ON DELETE CASCADE` |
| `authority_id` | `UUID` | YES | `NULL` | `FK -> core.authorities(id) ON DELETE SET NULL` |
| `reason` | `core.escalation_reason` | NO | — | `'sla_overdue'` or `'citizen_dispute_reopen'` |
| `escalation_level` | `SMALLINT` | NO | `1` | `CHECK (escalation_level >= 1)` (1 = Kepala OPD, 2 = Sekda / Kepala Daerah) |
| `previous_deadline_at` | `TIMESTAMPTZ` | YES | `NULL` | SLA deadline prior to breach/reopen |
| `new_deadline_at` | `TIMESTAMPTZ` | YES | `NULL` | Reopened deadline (e.g. `+24h` on approved dispute) |
| `notified_target` | `TEXT` | YES | `NULL` | Recipient channel/role notified (e.g. `"Pimpinan Daerah / Kepala OPD"`) |
| `escalated_at` | `TIMESTAMPTZ` | NO | `NOW()` | Escalation trigger timestamp |

#### `core.audit_logs` (Immutable Append-Only)
Governance ledger backing `/audit-log`, `/r/:regency/audit-log` (`internal_only = FALSE`), and `/verifier/audit` (all rows). Protected by a `BEFORE UPDATE OR DELETE` trigger that rejects mutations.

| Column | Type | Null | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | NO | — | `PRIMARY KEY` (UUIDv7) |
| `occurred_at` | `TIMESTAMPTZ` | NO | `NOW()` | Immutable event timestamp |
| `actor_role` | `core.audit_actor_role` | NO | — | `'SYSTEM_GATE'`, `'VERIFIER'`, `'OPD_RESPONDER'`, `'SLA_WORKER'`, `'ADMIN'` |
| `actor_user_id` | `UUID` | YES | `NULL` | `FK -> core.users(id) ON DELETE SET NULL` (NULL for system/worker actors) |
| `actor_label` | `TEXT` | NO | — | Human-readable actor display name (frozen snapshot at event time) |
| `action` | `core.audit_action` | NO | — | One of the 16 governance & AI screening actions |
| `report_id` | `UUID` | YES | `NULL` | `FK -> core.reports(id) ON DELETE SET NULL` |
| `regency_id` | `UUID` | YES | `NULL` | `FK -> core.regencies(id) ON DELETE SET NULL` (enables fast `/r/:regency/audit-log` filtering) |
| `reason` | `TEXT` | NO | — | Mandatory PII-redacted decision rationale |
| `metadata_jsonb` | `JSONB` | YES | `NULL` | Optional structured diff/context (e.g. edited tier, registration number) — **never PII** |
| `internal_only` | `BOOLEAN` | NO | `FALSE` | `TRUE` for `REJECT` / `VERIFIER_REJECT` / `USER_PASSWORD_RESET` / internal moderation events hidden from public `/audit-log` |

---

### 4.6 Real-Time Analytical View

#### `core.v_authority_scorecard`
Real-time PostgreSQL `VIEW` backing `/scorecard`, `/r/:regency/scorecard`, `/scorecard/:authority_slug`, and `/opd/sla`. Computes accountability metrics strictly over published reports (`publishing_decision = 'auto_publish'`).

| Output Column | Type | Computation |
| :--- | :--- | :--- |
| `authority_id` | `UUID` | `core.authorities.id` |
| `authority_slug` | `TEXT` | `core.authorities.slug` |
| `authority_name` | `TEXT` | `core.authorities.name` |
| `authority_type` | `TEXT` | `core.authorities.authority_type` |
| `regency_slugs` | `TEXT[]` | Distinct regency slugs (`kota-bandung`, etc.) where authority has assigned published reports or `authority_regencies` links |
| `regency_names` | `TEXT[]` | Distinct regency display labels (e.g. `Kota Bandung`, `Kabupaten Bandung`) |
| `total_cases` | `BIGINT` | Count of published reports assigned to this authority |
| `substantive_count` | `BIGINT` | Published reports with ≥ 1 substantive reply from this authority |
| `normative_count` | `BIGINT` | Published reports with no substantive reply from this authority AND (≥ 1 normative reply OR `sla_status = 'normative'`) |
| `overdue_count` | `BIGINT` | Published reports currently in `sla_status = 'overdue'` |
| `resolved_count` | `BIGINT` | Published reports currently in `sla_status = 'resolved'` |
| `disputed_count` | `BIGINT` | Published reports currently in `sla_status = 'disputed'` |
| `substantive_rate` | `NUMERIC(5,2)` | `ROUND((substantive_count / NULLIF(total_cases, 0)) * 100, 2)` (coalesced to `0.00`) |
| `median_response_hours` | `NUMERIC(8,2)` | `PERCENTILE_CONT(0.5)` of `(first_response_at - COALESCE(published_at, created_at))` in hours (`NULL` if no responses yet) |

---

## 5. `ai` Schema (`services/ai/data/validation.sqlite3`)

### 5.1 Current Standalone SQLite Schema (`services/ai/storage.py`)

Currently, `services/ai` persists 2A (`first_validate`) and 2B (`second_validate`) deduplication state in a standalone SQLite database at [`services/ai/data/validation.sqlite3`](../services/ai/data/validation.sqlite3). As inspected from [`services/ai/storage.py`](../services/ai/storage.py) and the live database file:

```sql
-- Current SQLite DDL (services/ai/data/validation.sqlite3)
CREATE TABLE IF NOT EXISTS validated_posts (
    url TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    status TEXT NOT NULL,
    stage TEXT NOT NULL,
    thumbnail_bob TEXT,
    reason TEXT NOT NULL,
    scores_json TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_validated_posts_status
    ON validated_posts (status);
```

**Observed Stage & Status Semantics in `validation.sqlite3`:**

| `stage` | Allowed `status` Values | `scores_json` Contents | `payload_json` Contents |
| :--- | :--- | :--- | :--- |
| `'first_validate'` | `'matched'`, `'rejected'` | `FirstValidateScores` JSON | Crawler `PostPayload` JSON |
| `'second_validate'` | `'auto_publish'`, `'human_verifier'`, `'needs_more_evidence'`, `'reject'` | Merged `FirstValidateScores` + `{"second_validate": SecondValidateResult}` | Full `CoreReportPayload` JSON (`post`, `validations`, `osint`) |

### 5.2 Target PostgreSQL `ai.validated_posts` Table

`services/ai/storage.py` (`ValidationRepository`) no longer uses local SQLite at runtime; instead it performs HTTP CRUD against `services/core`'s internal API (`/api/v1/internal/ai/validated-posts*`, authenticated via `X-Internal-API-Key`), which persists rows into `ai.validated_posts` with native `JSONB` and `TIMESTAMPTZ` types, strict stage/status `CHECK` constraints, and composite indexes. On 2A `first_validate` writes (`PUT /api/v1/internal/ai/validated-posts/first-validate`), `services/core` also atomically appends a **PII-stripped** `AI_FIRST_VALIDATE_MATCHED` or `AI_FIRST_VALIDATE_REJECTED` entry to `core.audit_logs` (`internal_only = FALSE`) so 2A screening is visible on `/audit-log`.

| Column | SQLite Type | PostgreSQL Type (`ai.validated_posts`) | Null | Notes |
| :--- | :--- | :--- | :---: | :--- |
| `url` | `TEXT PRIMARY KEY` | `TEXT PRIMARY KEY` | NO | Deduplication key across 2A & 2B; logical link to `core.report_raw_intakes.post_url` |
| `source` | `TEXT` | `TEXT` | NO | Crawler source (`instagram:tags`, etc.) |
| `status` | `TEXT` | `TEXT` | NO | `CHECK` enforced per `stage` |
| `stage` | `TEXT` | `TEXT` | NO | `CHECK (stage IN ('first_validate', 'second_validate'))` |
| `thumbnail_bob` | `TEXT` | `TEXT` | YES | BlockObject key uploaded after 2A match |
| `reason` | `TEXT` | `TEXT` | NO | 2A or 2B gate reason |
| `scores_json` | `TEXT` | `JSONB` | NO | Default `'{}'::jsonb`; GIN-indexable |
| `payload_json` | `TEXT` | `JSONB` | NO | Default `'{}'::jsonb`; full `PostPayload` (2A) or `CoreReportPayload` (2B) |
| `created_at` | `TEXT` (ISO-8601) | `TIMESTAMPTZ` | NO | Default `NOW()` |
| `updated_at` | `TEXT` (ISO-8601) | `TIMESTAMPTZ` | NO | Default `NOW()` |

---

## 6. Complete PostgreSQL 16+ DDL Reference

```sql
-- ============================================================================
-- EVAL GRAND — POSTGRESQL 16+ DUAL-SCHEMA DDL (ai + core)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS ai;
CREATE SCHEMA IF NOT EXISTS core;

-- ============================================================================
-- 1. SCHEMA: ai (Migrated/Mirrored from services/ai/data/validation.sqlite3)
-- ============================================================================

CREATE TABLE ai.validated_posts (
    url             TEXT        PRIMARY KEY,
    source          TEXT        NOT NULL,
    status          TEXT        NOT NULL,
    stage           TEXT        NOT NULL,
    thumbnail_bob   TEXT,
    reason          TEXT        NOT NULL DEFAULT '',
    scores_json     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    payload_json    JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_ai_validated_posts_stage CHECK (
        stage IN ('first_validate', 'second_validate')
    ),
    CONSTRAINT chk_ai_validated_posts_stage_status CHECK (
        (stage = 'first_validate'  AND status IN ('matched', 'rejected')) OR
        (stage = 'second_validate' AND status IN ('auto_publish', 'human_verifier', 'needs_more_evidence', 'reject'))
    )
);

CREATE INDEX idx_ai_validated_posts_status
    ON ai.validated_posts (status);

CREATE INDEX idx_ai_validated_posts_stage_status
    ON ai.validated_posts (stage, status, updated_at DESC);

-- ============================================================================
-- 2. SCHEMA: core — ENUM TYPES
-- ============================================================================

CREATE TYPE core.regency_type AS ENUM (
    'KOTA',
    'KABUPATEN'
);

CREATE TYPE core.confidence_level AS ENUM (
    'low',
    'medium',
    'high'
);

CREATE TYPE core.incident_category AS ENUM (
    'Bencana Alam',
    'Tanah Longsor',
    'Banjir',
    'Kerusakan Infrastruktur',
    'Kecelakaan',
    'Kriminalitas',
    'Sosial',
    'Lingkungan',
    'Lainnya'
);

CREATE TYPE core.sensitivity_tier AS ENUM (
    'public_service',
    'sensitive_legal',
    'needs_evidence'
);

CREATE TYPE core.publishing_decision AS ENUM (
    'auto_publish',
    'human_verifier',
    'needs_more_evidence',
    'reject'
);

CREATE TYPE core.sla_status AS ENUM (
    'on_track',
    'approaching',
    'normative',
    'overdue',
    'resolved',
    'disputed'
);

CREATE TYPE core.user_role AS ENUM (
    'OPD_RESPONDER',
    'VERIFIER',
    'ADMIN'
);

CREATE TYPE core.contribution_type AS ENUM (
    'evidence',
    'dispute',
    'needs_evidence_contribute'
);

CREATE TYPE core.contribution_status AS ENUM (
    'pending',
    'approved',
    'rejected'
);

CREATE TYPE core.audit_actor_role AS ENUM (
    'SYSTEM_GATE',
    'VERIFIER',
    'OPD_RESPONDER',
    'SLA_WORKER',
    'ADMIN'
);

CREATE TYPE core.audit_action AS ENUM (
    'AUTO_PUBLISH',
    'QUEUE_VERIFIER',
    'QUEUE_NEEDS_EVIDENCE',
    'REJECT',
    'VERIFIER_APPROVE',
    'VERIFIER_HOLD',
    'VERIFIER_REJECT',
    'OPD_RESPONSE',
    'OPD_RESOLVE',
    'SLA_OVERDUE_ESCALATION',
    'CONTRIBUTION_APPROVED',
    'CONTRIBUTION_REJECTED',
    'SLA_REOPENED_DISPUTE',
    'USER_PASSWORD_RESET',
    'AI_FIRST_VALIDATE_MATCHED',
    'AI_FIRST_VALIDATE_REJECTED'
);

CREATE TYPE core.escalation_reason AS ENUM (
    'sla_overdue',
    'citizen_dispute_reopen'
);

CREATE TYPE core.response_audit_status AS ENUM (
    'pending',
    'completed',
    'failed'
);

-- ============================================================================
-- 3. SCHEMA: core — DYNAMIC UPSERT MASTER DATA (NOT ENUMS)
-- ============================================================================

CREATE TABLE core.provinces (
    id          UUID        PRIMARY KEY,
    slug        TEXT        NOT NULL UNIQUE,
    name        TEXT        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_provinces_slug_nonempty CHECK (char_length(trim(slug)) > 0),
    CONSTRAINT chk_provinces_name_nonempty CHECK (char_length(trim(name)) > 0)
);

CREATE TABLE core.regencies (
    id           UUID              PRIMARY KEY,
    province_id  UUID              REFERENCES core.provinces(id) ON DELETE SET NULL,
    regency_type core.regency_type NOT NULL,
    slug         TEXT              NOT NULL UNIQUE,
    name         TEXT              NOT NULL,
    is_pilot     BOOLEAN           NOT NULL DEFAULT FALSE,
    created_at   TIMESTAMPTZ       NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ       NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_regencies_slug_nonempty CHECK (char_length(trim(slug)) > 0),
    CONSTRAINT chk_regencies_name_nonempty CHECK (char_length(trim(name)) > 0)
);

CREATE INDEX idx_regencies_province_id
    ON core.regencies (province_id);

CREATE TABLE core.kecamatans (
    id          UUID        PRIMARY KEY,
    regency_id  UUID        NOT NULL REFERENCES core.regencies(id) ON DELETE RESTRICT,
    slug        TEXT        NOT NULL,
    name        TEXT        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_kecamatans_regency_slug UNIQUE (regency_id, slug),
    CONSTRAINT chk_kecamatans_slug_nonempty CHECK (char_length(trim(slug)) > 0),
    CONSTRAINT chk_kecamatans_reserved_subpaths CHECK (
        slug NOT IN ('needs-evidence', 'scorecard', 'audit-log')
    )
);

CREATE INDEX idx_kecamatans_regency_id
    ON core.kecamatans (regency_id);

CREATE TABLE core.authorities (
    id                  UUID        PRIMARY KEY,
    slug                TEXT        NOT NULL UNIQUE,
    name                TEXT        NOT NULL,
    authority_type      TEXT        NOT NULL DEFAULT 'opd',
    escalation_contact  TEXT,
    is_active           BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_authorities_slug_nonempty CHECK (char_length(trim(slug)) > 0),
    CONSTRAINT chk_authorities_type CHECK (
        authority_type IN ('opd', 'aph', 'vertical_agency', 'other')
    )
);

CREATE TABLE core.authority_regencies (
    authority_id    UUID        NOT NULL REFERENCES core.authorities(id) ON DELETE CASCADE,
    regency_id      UUID        NOT NULL REFERENCES core.regencies(id)   ON DELETE CASCADE,
    first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (authority_id, regency_id)
);

CREATE INDEX idx_authority_regencies_regency_id
    ON core.authority_regencies (regency_id);

-- ============================================================================
-- 4. SCHEMA: core — CANONICAL REPORTS & EVIDENCE (PUBLIC-SAFE BOUNDARY)
-- ============================================================================

CREATE TABLE core.reports (
    id                          UUID                     PRIMARY KEY,
    public_id                   TEXT                     NOT NULL UNIQUE,

    -- Upserted Location Hierarchy (nullable when unidentified in needs_evidence/reject)
    province_id                 UUID                     REFERENCES core.provinces(id)  ON DELETE SET NULL,
    regency_id                  UUID                     REFERENCES core.regencies(id)  ON DELETE SET NULL,
    kecamatan_id                UUID                     REFERENCES core.kecamatans(id) ON DELETE SET NULL,
    jalan                       TEXT                     NOT NULL DEFAULT '',

    -- Verified 2B Content (PII-Redacted)
    incident_date               DATE,
    context                     TEXT                     NOT NULL,
    confidence                  core.confidence_level    NOT NULL,
    is_recent_incident          BOOLEAN                  NOT NULL,
    is_genuine_complaint        BOOLEAN                  NOT NULL,
    sensitivity_tier            core.sensitivity_tier    NOT NULL,

    -- Non-Viral Priority Scoring (Jev 1.14) + Clustering Count
    priority_score              NUMERIC(5,4)             NOT NULL DEFAULT 0.0000,
    urgency_impact              NUMERIC(5,4),
    evidence_completeness       NUMERIC(5,4),
    clustered_post_count        INTEGER                  NOT NULL DEFAULT 1,

    -- Tiered Confidence Publishing Gate
    publishing_decision         core.publishing_decision NOT NULL,
    initial_publishing_decision core.publishing_decision NOT NULL,
    decision_reason             TEXT                     NOT NULL DEFAULT '',
    published_at                TIMESTAMPTZ,
    primary_source_platform     TEXT                     NOT NULL DEFAULT 'unknown',

    -- Public SLA Clock State (apps/web + SLA Worker)
    sla_status                  core.sla_status          NOT NULL DEFAULT 'on_track',
    sla_hours_limit             SMALLINT                 NOT NULL DEFAULT 48,
    sla_deadline_at             TIMESTAMPTZ,
    sla_escalated_at            TIMESTAMPTZ,
    resolved_at                 TIMESTAMPTZ,

    -- Needs Evidence Cue Hints
    missing_evidence_hints      TEXT[]                   NOT NULL DEFAULT '{}',

    -- OSINT 2B Execution Telemetry (Non-PII)
    osint_model                 TEXT,
    osint_agent                 TEXT,
    decision_model              TEXT,
    osint_executed_at           TIMESTAMPTZ              NOT NULL DEFAULT NOW(),
    osint_duration_seconds      NUMERIC(8,3)             NOT NULL DEFAULT 0.000,
    osint_images_inspected      SMALLINT                 NOT NULL DEFAULT 0,
    osint_comments_inspected    SMALLINT                 NOT NULL DEFAULT 0,

    created_at                  TIMESTAMPTZ              NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ              NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_reports_priority_range CHECK (priority_score >= 0 AND priority_score <= 1),
    CONSTRAINT chk_reports_urgency_range  CHECK (urgency_impact IS NULL OR (urgency_impact >= 0 AND urgency_impact <= 1)),
    CONSTRAINT chk_reports_evidence_range CHECK (evidence_completeness IS NULL OR (evidence_completeness >= 0 AND evidence_completeness <= 1)),
    CONSTRAINT chk_reports_cluster_count  CHECK (clustered_post_count >= 1),
    CONSTRAINT chk_reports_sla_hours      CHECK (sla_hours_limit > 0)
);

-- Public priority feeds (/, /r/:regency, /r/:regency/:kec)
CREATE INDEX idx_reports_public_priority
    ON core.reports (priority_score DESC, published_at DESC)
    WHERE publishing_decision = 'auto_publish';

CREATE INDEX idx_reports_public_region_priority
    ON core.reports (regency_id, kecamatan_id, priority_score DESC)
    WHERE publishing_decision = 'auto_publish';

-- Active Verifier & Needs-Evidence queues
CREATE INDEX idx_reports_verifier_queue
    ON core.reports (sensitivity_tier, priority_score DESC, created_at ASC)
    WHERE publishing_decision = 'human_verifier';

CREATE INDEX idx_reports_needs_evidence_queue
    ON core.reports (regency_id, created_at DESC)
    WHERE publishing_decision = 'needs_more_evidence';

-- SLA Worker sweep index (finds active published tickets nearing/past deadline)
CREATE INDEX idx_reports_sla_worker
    ON core.reports (sla_deadline_at ASC)
    WHERE publishing_decision = 'auto_publish'
      AND sla_status IN ('on_track', 'approaching', 'normative', 'disputed');

CREATE TABLE core.report_categories (
    report_id   UUID                   NOT NULL REFERENCES core.reports(id) ON DELETE CASCADE,
    category    core.incident_category NOT NULL,
    is_primary  BOOLEAN                NOT NULL DEFAULT FALSE,

    PRIMARY KEY (report_id, category)
);

CREATE INDEX idx_report_categories_category
    ON core.report_categories (category, report_id);

CREATE TABLE core.report_authorities (
    id                      UUID                  PRIMARY KEY,
    report_id               UUID                  NOT NULL REFERENCES core.reports(id)     ON DELETE CASCADE,
    authority_id            UUID                  NOT NULL REFERENCES core.authorities(id) ON DELETE RESTRICT,
    responsibility_score    core.confidence_level NOT NULL,
    llm_confidence          core.confidence_level NOT NULL,
    osint_detected_response TEXT,
    osint_response_sources  TEXT[]                NOT NULL DEFAULT '{}',
    created_at              TIMESTAMPTZ           NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_report_authorities UNIQUE (report_id, authority_id)
);

CREATE INDEX idx_report_authorities_authority_id
    ON core.report_authorities (authority_id, report_id);

CREATE TABLE core.report_sources (
    id          UUID        PRIMARY KEY,
    report_id   UUID        NOT NULL REFERENCES core.reports(id) ON DELETE CASCADE,
    source_ref  TEXT        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_report_sources UNIQUE (report_id, source_ref)
);

-- ============================================================================
-- 5. SCHEMA: core — STRICT PII-ISOLATED RAW INTAKE (1:N CLUSTERING)
-- ============================================================================

CREATE TABLE core.report_raw_intakes (
    id                                  UUID         PRIMARY KEY,
    report_id                           UUID         NOT NULL REFERENCES core.reports(id) ON DELETE CASCADE,
    is_primary                          BOOLEAN      NOT NULL DEFAULT TRUE,

    -- Canonical Social Media Post Provenance (Logical Link to ai.validated_posts.url)
    post_url                            TEXT         NOT NULL UNIQUE,
    source_platform                     TEXT         NOT NULL,
    taken_at                            TIMESTAMPTZ,
    caption                             TEXT,
    thumbnail_bob                       TEXT,
    media_type                          TEXT,
    title                               TEXT,
    duration_seconds                    NUMERIC(8,2),

    -- STRICT INTERNAL PII (NEVER EXPOSED TO PUBLIC OR OPD)
    uploader                            TEXT,
    uploader_id                         TEXT,
    channel                             TEXT,
    comments_jsonb                      JSONB        NOT NULL DEFAULT '[]'::jsonb,

    -- VIRALITY METRICS (VERIFIER CONTRAST ONLY — EXCLUDED FROM RANKING)
    like_count                          INTEGER,
    comment_count                       INTEGER,

    -- Raw Crawler Metadata & 2A First Validate Diagnostics (VERIFIER ONLY)
    followed_tags                       TEXT[]       NOT NULL DEFAULT '{}',
    looked_up                           BOOLEAN      NOT NULL DEFAULT FALSE,
    raw_metadata_jsonb                  JSONB,
    first_validation_matched            BOOLEAN,
    first_validation_reason             TEXT,
    first_validation_evaluated_caption  BOOLEAN,
    first_validation_evaluated_thumbnail BOOLEAN,
    first_validation_scores_jsonb       JSONB,

    ingested_at                         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_report_raw_intakes_report_id
    ON core.report_raw_intakes (report_id);

CREATE TABLE core.report_frames (
    id              UUID        PRIMARY KEY,
    report_id       UUID        NOT NULL REFERENCES core.reports(id)            ON DELETE CASCADE,
    raw_intake_id   UUID        REFERENCES core.report_raw_intakes(id)          ON DELETE SET NULL,
    frame_order     SMALLINT    NOT NULL DEFAULT 0,
    frame_bob       TEXT        NOT NULL,
    is_thumbnail    BOOLEAN     NOT NULL DEFAULT FALSE,
    is_pii_blurred  BOOLEAN     NOT NULL DEFAULT FALSE,
    ocr_context     TEXT,       -- OPD & Verifier ONLY; omit in public projections
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_report_frames_order CHECK (frame_order >= 0)
);

CREATE INDEX idx_report_frames_report_id
    ON core.report_frames (report_id, frame_order ASC);

-- ============================================================================
-- 6. SCHEMA: core — AUTH & RBAC
-- ============================================================================

CREATE TABLE core.users (
    id              UUID           PRIMARY KEY,
    email           TEXT           NOT NULL UNIQUE,
    password_hash   TEXT           NOT NULL,
    role            core.user_role NOT NULL,
    display_label   TEXT           NOT NULL,
    authority_id    UUID           REFERENCES core.authorities(id) ON DELETE RESTRICT,
    is_active       BOOLEAN        NOT NULL DEFAULT TRUE,
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ    NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_users_role_authority_scope CHECK (
        (role = 'OPD_RESPONDER'            AND authority_id IS NOT NULL) OR
        (role IN ('VERIFIER', 'ADMIN')     AND authority_id IS NULL)
    )
);

CREATE INDEX idx_users_authority_id
    ON core.users (authority_id)
    WHERE authority_id IS NOT NULL;

CREATE TABLE core.sessions (
    id          UUID        PRIMARY KEY,
    user_id     UUID        NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
    token_hash  TEXT        NOT NULL UNIQUE,
    user_agent  TEXT,
    ip_address  INET,
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sessions_user_active
    ON core.sessions (user_id, expires_at DESC)
    WHERE revoked_at IS NULL;

-- ============================================================================
-- 7. SCHEMA: core — OFFICIAL RESPONSES, CONTRIBUTIONS, SLA & IMMUTABLE AUDIT
-- ============================================================================

CREATE TABLE core.official_responses (
    id                          UUID                       PRIMARY KEY,
    report_id                   UUID                       NOT NULL REFERENCES core.reports(id)     ON DELETE CASCADE,
    authority_id                UUID                       NOT NULL REFERENCES core.authorities(id) ON DELETE RESTRICT,
    responder_user_id           UUID                       REFERENCES core.users(id)                ON DELETE SET NULL,
    message                     TEXT                       NOT NULL,

    -- Pilar 4 Async AI Reaction Quality Audit (ai.audit_authority_message -> core.audit_authority_message)
    audit_status                core.response_audit_status NOT NULL DEFAULT 'pending',
    requested_resolution        BOOLEAN                    NOT NULL DEFAULT FALSE,
    audit_is_substantive        BOOLEAN,
    audit_label                 TEXT,
    audit_missing_elements      TEXT[]                     NOT NULL DEFAULT '{}',
    audit_explanation           TEXT,
    audit_model                 TEXT,

    -- Closure / Proof-of-Action (public_service) & Due Process (sensitive_legal)
    proof_of_action_note        TEXT,
    proof_of_action_media_bob   TEXT,
    procedural_status           TEXT,
    registration_number         TEXT,
    is_resolution               BOOLEAN                    NOT NULL DEFAULT FALSE,

    created_at                  TIMESTAMPTZ                NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_official_responses_audit_completed CHECK (
        audit_status <> 'completed'
        OR (
            audit_is_substantive IS NOT NULL
            AND audit_label IS NOT NULL
            AND audit_explanation IS NOT NULL
        )
    ),
    CONSTRAINT chk_official_responses_resolution_substantive CHECK (
        NOT is_resolution
        OR (audit_status = 'completed' AND audit_is_substantive = TRUE)
    )
);

CREATE INDEX idx_official_responses_report_id
    ON core.official_responses (report_id, created_at ASC);

CREATE INDEX idx_official_responses_authority_id
    ON core.official_responses (authority_id, created_at DESC);

CREATE TABLE core.citizen_contributions (
    id                  UUID                     PRIMARY KEY,
    report_id           UUID                     NOT NULL REFERENCES core.reports(id) ON DELETE CASCADE,
    type                core.contribution_type   NOT NULL,
    status              core.contribution_status NOT NULL DEFAULT 'pending',
    jalan_landmark      TEXT,
    observed_date       DATE,
    note                TEXT                     NOT NULL,
    attachment_bob      TEXT,
    attachment_label    TEXT,
    ai_validation_jsonb JSONB,
    reviewed_by_user_id UUID                     REFERENCES core.users(id) ON DELETE SET NULL,
    reviewed_at         TIMESTAMPTZ,
    reviewer_reason     TEXT,
    created_at          TIMESTAMPTZ              NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_citizen_contributions_note_len CHECK (char_length(trim(note)) >= 10)
);

CREATE INDEX idx_citizen_contributions_verifier_queue
    ON core.citizen_contributions (status, type, created_at ASC)
    WHERE status = 'pending';

CREATE INDEX idx_citizen_contributions_report_id
    ON core.citizen_contributions (report_id, created_at DESC);

CREATE TABLE core.sla_escalations (
    id                      UUID                   PRIMARY KEY,
    report_id               UUID                   NOT NULL REFERENCES core.reports(id)     ON DELETE CASCADE,
    authority_id            UUID                   REFERENCES core.authorities(id)          ON DELETE SET NULL,
    reason                  core.escalation_reason NOT NULL,
    escalation_level        SMALLINT               NOT NULL DEFAULT 1,
    previous_deadline_at    TIMESTAMPTZ,
    new_deadline_at         TIMESTAMPTZ,
    notified_target         TEXT,
    escalated_at            TIMESTAMPTZ            NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_sla_escalations_level CHECK (escalation_level >= 1)
);

CREATE INDEX idx_sla_escalations_report_id
    ON core.sla_escalations (report_id, escalated_at DESC);

CREATE INDEX idx_sla_escalations_authority_id
    ON core.sla_escalations (authority_id, escalated_at DESC);

CREATE TABLE core.audit_logs (
    id              UUID                  PRIMARY KEY,
    occurred_at     TIMESTAMPTZ           NOT NULL DEFAULT NOW(),
    actor_role      core.audit_actor_role NOT NULL,
    actor_user_id   UUID                  REFERENCES core.users(id)     ON DELETE SET NULL,
    actor_label     TEXT                  NOT NULL,
    action          core.audit_action     NOT NULL,
    report_id       UUID                  REFERENCES core.reports(id)   ON DELETE SET NULL,
    regency_id      UUID                  REFERENCES core.regencies(id) ON DELETE SET NULL,
    reason          TEXT                  NOT NULL,
    metadata_jsonb  JSONB,
    internal_only   BOOLEAN               NOT NULL DEFAULT FALSE
);

CREATE INDEX idx_audit_logs_public_feed
    ON core.audit_logs (occurred_at DESC)
    WHERE internal_only = FALSE;

CREATE INDEX idx_audit_logs_public_regency_feed
    ON core.audit_logs (regency_id, occurred_at DESC)
    WHERE internal_only = FALSE;

CREATE INDEX idx_audit_logs_verifier_feed
    ON core.audit_logs (action, occurred_at DESC);

CREATE INDEX idx_audit_logs_report_id
    ON core.audit_logs (report_id, occurred_at DESC);

-- Enforce DB-level immutability on core.audit_logs (append-only ledger)
CREATE OR REPLACE FUNCTION core.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'core.audit_logs is immutable and append-only (% blocked)', TG_OP;
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON core.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION core.prevent_audit_log_mutation();

-- ============================================================================
-- 8. SCHEMA: core — REAL-TIME PUBLIC SLA SCORECARD VIEW
-- ============================================================================

CREATE OR REPLACE VIEW core.v_authority_scorecard AS
WITH per_report_authority AS (
    SELECT
        ra.authority_id,
        r.id                                                          AS report_id,
        r.regency_id,
        r.sla_status,
        COALESCE(r.published_at, r.created_at)                        AS sla_start_at,
        BOOL_OR(resp.audit_is_substantive)                            AS has_substantive_reply,
        COUNT(resp.id)                                                AS reply_count,
        MIN(resp.created_at)                                          AS first_reply_at
    FROM core.report_authorities ra
    JOIN core.reports r
      ON r.id = ra.report_id
     AND r.publishing_decision = 'auto_publish'
    LEFT JOIN core.official_responses resp
      ON resp.report_id = r.id
     AND resp.authority_id = ra.authority_id
     AND resp.audit_status = 'completed'
    GROUP BY ra.authority_id, r.id, r.regency_id, r.sla_status, COALESCE(r.published_at, r.created_at)
),
authority_regs AS (
    SELECT
        ar.authority_id,
        ARRAY_AGG(DISTINCT rg.slug ORDER BY rg.slug) AS regency_slugs,
        ARRAY_AGG(
            DISTINCT (CASE rg.regency_type WHEN 'KOTA' THEN 'Kota ' ELSE 'Kabupaten ' END || rg.name)
            ORDER BY (CASE rg.regency_type WHEN 'KOTA' THEN 'Kota ' ELSE 'Kabupaten ' END || rg.name)
        ) AS regency_names
    FROM core.authority_regencies ar
    JOIN core.regencies rg ON rg.id = ar.regency_id
    GROUP BY ar.authority_id
)
SELECT
    a.id                                                              AS authority_id,
    a.slug                                                            AS authority_slug,
    a.name                                                            AS authority_name,
    a.authority_type,
    COALESCE(ar.regency_slugs, '{}')                                  AS regency_slugs,
    COALESCE(ar.regency_names, '{}')                                  AS regency_names,
    COUNT(pra.report_id)                                              AS total_cases,
    COUNT(pra.report_id) FILTER (
        WHERE pra.has_substantive_reply IS TRUE
    )                                                                 AS substantive_count,
    COUNT(pra.report_id) FILTER (
        WHERE COALESCE(pra.has_substantive_reply, FALSE) = FALSE
          AND (pra.reply_count > 0 OR pra.sla_status = 'normative')
    )                                                                 AS normative_count,
    COUNT(pra.report_id) FILTER (
        WHERE pra.sla_status = 'overdue'
    )                                                                 AS overdue_count,
    COUNT(pra.report_id) FILTER (
        WHERE pra.sla_status = 'resolved'
    )                                                                 AS resolved_count,
    COUNT(pra.report_id) FILTER (
        WHERE pra.sla_status = 'disputed'
    )                                                                 AS disputed_count,
    COALESCE(
        ROUND(
            (
                COUNT(pra.report_id) FILTER (WHERE pra.has_substantive_reply IS TRUE)::NUMERIC
                / NULLIF(COUNT(pra.report_id), 0)
            ) * 100.0,
            2
        ),
        0.00
    )                                                                 AS substantive_rate,
    ROUND(
        (
            PERCENTILE_CONT(0.5) WITHIN GROUP (
                ORDER BY GREATEST(
                    0.0,
                    EXTRACT(EPOCH FROM (pra.first_reply_at - pra.sla_start_at)) / 3600.0
                )
            ) FILTER (WHERE pra.first_reply_at IS NOT NULL)
        )::NUMERIC,
        2
    )                                                                 AS median_response_hours
FROM core.authorities a
LEFT JOIN per_report_authority pra ON pra.authority_id = a.id
LEFT JOIN authority_regs ar        ON ar.authority_id = a.id
WHERE a.is_active = TRUE
GROUP BY a.id, a.slug, a.name, a.authority_type, ar.regency_slugs, ar.regency_names;
```

---

## 7. `core.report` Consumer Ingestion & Dynamic Upsert Flow

When `services/ai/scripts/second_validate.py` publishes a `CoreReportPayload` JSON message to RabbitMQ (`exchange = core`, `routing_key = report`), the `services/core` consumer executes the following **single ACID transaction**:

### 7.1 Slug Normalization Rules (Application Layer before Upsert)
Per [`docs/sitemap.md`](file:///home/upi/projek/Eval-Grand/docs/sitemap.md) Section 2.2–2.3 and [`apps/web/src/lib/slugs.ts`](file:///home/upi/projek/Eval-Grand/apps/web/src/lib/slugs.ts):
1. **`provinsi`**: Strip leading `"Provinsi "` (case-insensitive), ASCII-fold, lowercase, replace non-alphanumerics with `-`. If blank (`""`), do **not** upsert into `core.provinces`; store `province_id = NULL`.
2. **`regency` + `type`**: Strip leading `"Kota "`, `"Kabupaten "`, `"Kab. "`, `"Kota Administrasi "`, or `"Kabupaten Administrasi "` from `regency`, then build the full type-prefixed slug (`kota-<slug>` when `type = 'KOTA'`, `kabupaten-<slug>` when `type = 'KABUPATEN'`). If `regency` is blank (`""`) or `type IS NULL`, do **not** upsert into `core.regencies`; store `regency_id = NULL`.
3. **`kecamatan`**: Strip leading `"Kecamatan "` (case-insensitive), slugify. If slug is in `('needs-evidence', 'scorecard', 'audit-log')`, prefix with `kec-`. If blank (`""`) or `regency_id IS NULL`, do **not** upsert; store `kecamatan_id = NULL`.
4. **`authorities[].name`**: Trim and slugify full canonical name (e.g. `"BPBD Kota Bandung"` -> `bpbd-kota-bandung`). Skip blank entries.
5. **Auto-provisioned Authority User Email**: When a new row is inserted into `core.authorities`, sanitize `authorities[].name` to lowercase ASCII alphanumerics only (stripping spaces and punctuation) and append `@<APP_DOMAIN>` (e.g. `"Polrestabes Bandung"` -> `polrestabesbandung@eval-grand.lowres.my.id`). Generate a cryptographically random initial password in `services/core` and hash it (Argon2id/bcrypt) before inserting into `core.users`; never log or store the plaintext password.

### 7.2 Transactional Upsert & Insert Sequence

```sql
BEGIN;

-- STEP 1: Idempotency check on post_url
-- If post_url already exists in core.report_raw_intakes, ACK message and skip duplicate.
SELECT id, report_id
FROM core.report_raw_intakes
WHERE post_url = :post_url;
-- (If row found -> ROLLBACK / COMMIT no-op and ACK RabbitMQ delivery)

-- STEP 2A: Conditional Upsert Province (only when provinsi != '')
INSERT INTO core.provinces (id, slug, name)
VALUES (:new_province_uuid, :prov_slug, :prov_name)
ON CONFLICT (slug) DO UPDATE
    SET name       = EXCLUDED.name,
        updated_at = NOW()
RETURNING id; -- -> :province_id

-- STEP 2B: Conditional Upsert Regency (only when regency != '' AND regency_type IS NOT NULL)
INSERT INTO core.regencies (id, province_id, regency_type, slug, name)
VALUES (:new_regency_uuid, :province_id, :regency_type, :regency_slug, :regency_name)
ON CONFLICT (slug) DO UPDATE
    SET name        = EXCLUDED.name,
        province_id = COALESCE(EXCLUDED.province_id, core.regencies.province_id),
        updated_at  = NOW()
RETURNING id; -- -> :regency_id

-- STEP 2C: Conditional Upsert Kecamatan (only when kecamatan != '' AND :regency_id IS NOT NULL)
INSERT INTO core.kecamatans (id, regency_id, slug, name)
VALUES (:new_kecamatan_uuid, :regency_id, :kec_slug, :kec_name)
ON CONFLICT (regency_id, slug) DO UPDATE
    SET name       = EXCLUDED.name,
        updated_at = NOW()
RETURNING id; -- -> :kecamatan_id

-- STEP 3: Insert Canonical Report
-- sla_hours_limit = 24 if priority_score >= 0.80 else 48
-- published_at & sla_deadline_at populated immediately only when publishing_decision = 'auto_publish'
INSERT INTO core.reports (
    id, public_id, province_id, regency_id, kecamatan_id, jalan,
    incident_date, context, confidence, is_recent_incident, is_genuine_complaint,
    sensitivity_tier, priority_score, urgency_impact, evidence_completeness,
    clustered_post_count, publishing_decision, initial_publishing_decision,
    decision_reason, published_at, primary_source_platform,
    sla_status, sla_hours_limit, sla_deadline_at, missing_evidence_hints,
    osint_model, osint_agent, decision_model,
    osint_executed_at, osint_duration_seconds,
    osint_images_inspected, osint_comments_inspected
)
VALUES (
    :report_uuid, :public_id, :province_id, :regency_id, :kecamatan_id, :jalan,
    NULLIF(:incident_date, '')::DATE, :context, :confidence, :is_recent_incident, :is_genuine_complaint,
    :sensitivity_tier, :priority_score, :urgency_impact, :evidence_completeness,
    1, :publishing_decision, :publishing_decision,
    :decision_reason,
    CASE WHEN :publishing_decision = 'auto_publish' THEN NOW() ELSE NULL END,
    :source_platform,
    'on_track',
    CASE WHEN :priority_score >= 0.80 THEN 24 ELSE 48 END,
    CASE WHEN :publishing_decision = 'auto_publish'
         THEN NOW() + MAKE_INTERVAL(hours => CASE WHEN :priority_score >= 0.80 THEN 24 ELSE 48 END)
         ELSE NULL END,
    :missing_evidence_hints,
    :osint_model, :osint_agent, :decision_model,
    :osint_executed_at, :osint_duration_seconds,
    :osint_images_inspected, :osint_comments_inspected
);

-- STEP 4: Insert Categories (1..N)
INSERT INTO core.report_categories (report_id, category, is_primary)
VALUES (:report_uuid, :category_val, :is_primary)
ON CONFLICT (report_id, category) DO NOTHING;

-- STEP 5: Upsert Each Authority, Auto-Provision First OPD User (on new insert),
--         Link Authority <-> Regency, and Link Report <-> Authority
INSERT INTO core.authorities (id, slug, name, authority_type)
VALUES (:new_authority_uuid, :auth_slug, :auth_name, :inferred_authority_type)
ON CONFLICT (slug) DO UPDATE
    SET name       = EXCLUDED.name,
        updated_at = NOW()
RETURNING id, (xmax = 0) AS is_new; -- -> :authority_id, :is_new_authority

-- STEP 5B: Conditional Auto-Provision First OPD_RESPONDER User (only when :is_new_authority = TRUE)
-- email = <sanitized_authority_name>@<APP_DOMAIN> (e.g. polrestabesbandung@eval-grand.lowres.my.id)
-- password_hash = Argon2id/bcrypt hash of a cryptographically random password generated by services/core
INSERT INTO core.users (id, email, password_hash, role, display_label, authority_id)
VALUES (
    :new_opd_user_uuid,
    :provisioned_authority_email,
    :random_password_hash,
    'OPD_RESPONDER',
    'OPD · ' || :auth_name,
    :authority_id
)
ON CONFLICT (email) DO NOTHING;

-- Link Authority to Regency (when :regency_id IS NOT NULL)
INSERT INTO core.authority_regencies (authority_id, regency_id)
VALUES (:authority_id, :regency_id)
ON CONFLICT (authority_id, regency_id) DO NOTHING;

-- Link Report to Authority
INSERT INTO core.report_authorities (
    id, report_id, authority_id,
    responsibility_score, llm_confidence,
    osint_detected_response, osint_response_sources
)
VALUES (
    :report_auth_uuid, :report_uuid, :authority_id,
    :auth_score, :auth_confidence,
    :auth_response, :auth_sources
)
ON CONFLICT (report_id, authority_id) DO NOTHING;

-- STEP 6: Insert Corroborating Sources
INSERT INTO core.report_sources (id, report_id, source_ref)
VALUES (:source_uuid, :report_uuid, :source_ref)
ON CONFLICT (report_id, source_ref) DO NOTHING;

-- STEP 7: Insert Strict PII-Isolated Raw Intake (1:N Clustering Table)
INSERT INTO core.report_raw_intakes (
    id, report_id, is_primary, post_url, source_platform,
    taken_at, caption, thumbnail_bob, media_type, title, duration_seconds,
    uploader, uploader_id, channel, comments_jsonb,
    like_count, comment_count, followed_tags, looked_up, raw_metadata_jsonb,
    first_validation_matched, first_validation_reason,
    first_validation_evaluated_caption, first_validation_evaluated_thumbnail,
    first_validation_scores_jsonb
)
VALUES (
    :raw_intake_uuid, :report_uuid, TRUE, :post_url, :source_platform,
    :taken_at, :caption, :thumbnail_bob, :media_type, :title, :duration_seconds,
    :uploader, :uploader_id, :channel, :comments_jsonb,
    :like_count, :comment_count, :followed_tags, :looked_up, :raw_metadata_jsonb,
    :first_matched, :first_reason,
    :first_eval_caption, :first_eval_thumb,
    :first_scores_jsonb
);

-- STEP 8: Insert Curated Media Frames + OCR Transcripts
INSERT INTO core.report_frames (
    id, report_id, raw_intake_id, frame_order,
    frame_bob, is_thumbnail, is_pii_blurred, ocr_context
)
VALUES (
    :frame_uuid, :report_uuid, :raw_intake_uuid, :frame_order,
    :frame_bob, :is_thumbnail, FALSE, :ocr_context
);

-- STEP 9: Append Immutable Initial Gate Decision to core.audit_logs
INSERT INTO core.audit_logs (
    id, actor_role, actor_label, action,
    report_id, regency_id, reason, internal_only
)
VALUES (
    :audit_uuid, 'SYSTEM_GATE', 'Tiered Confidence Gate (Jev 1.14)',
    CASE :publishing_decision
        WHEN 'auto_publish'        THEN 'AUTO_PUBLISH'::core.audit_action
        WHEN 'human_verifier'      THEN 'QUEUE_VERIFIER'::core.audit_action
        WHEN 'needs_more_evidence' THEN 'QUEUE_NEEDS_EVIDENCE'::core.audit_action
        ELSE                            'REJECT'::core.audit_action
    END,
    :report_uuid, :regency_id, :decision_reason,
    (:publishing_decision = 'reject')
);

COMMIT;
```

### 7.3 Verifier Edit & Re-Upsert Flow (`/verifier/review/:report_id`)
When a `VERIFIER` edits `provinsi`, `regency`, `type`, `kecamatan`, `jalan`, `authorities[]`, `context`, or `sensitivity_tier` before executing **Approve & Publish**, **Move to Needs Evidence**, or **Reject**:
1. Re-run the exact same **Step 2A/2B/2C/5** upserts for any modified `provinsi`, `regency`/`type`, `kecamatan`, or `authorities[]`.
2. Update `core.reports` (`province_id`, `regency_id`, `kecamatan_id`, `jalan`, `context`, `sensitivity_tier`, `publishing_decision`, `decision_reason`, and set `published_at = NOW()` + `sla_deadline_at = NOW() + sla_hours_limit` if transitioning to `auto_publish`).
3. Append a `VERIFIER_APPROVE`, `VERIFIER_HOLD`, or `VERIFIER_REJECT` entry to `core.audit_logs` with `actor_user_id`, `regency_id`, and mandatory `reason`.

### 7.4 Future Multi-Post Clustering Flow (Pilar 2B)
When clustering identifies that a newly ingested `post_url` refers to an existing canonical `core.reports.id`:
1. Insert the new post into `core.report_raw_intakes` with `report_id = :existing_report_id` and `is_primary = FALSE`.
2. Insert any new distinct frames into `core.report_frames` linked to the new `raw_intake_id`.
3. Increment `core.reports.clustered_post_count = clustered_post_count + 1` and recalculate `priority_score` (boosting priority from unique citizen corroboration, never likes).

### 7.5 Admin Password Reset Flow (`/admin/authorities`)
Because auto-provisioned `OPD_RESPONDER` accounts are initialized with a randomly generated hashed password, an `ADMIN` sets/resets the agency's operational password in `/admin/authorities` via a single ACID transaction:

```sql
BEGIN;

-- 1. Update password hash on core.users (Argon2id / bcrypt computed in services/core)
UPDATE core.users
SET password_hash = :new_password_hash,
    updated_at    = NOW()
WHERE id = :target_user_id;

-- 2. Revoke all active sessions for the target user
UPDATE core.sessions
SET revoked_at = NOW()
WHERE user_id = :target_user_id
  AND revoked_at IS NULL;

-- 3. Record internal-only audit trail entry (never stores plaintext password)
INSERT INTO core.audit_logs (
    id, actor_role, actor_user_id, actor_label,
    action, reason, metadata_jsonb, internal_only
)
VALUES (
    :audit_uuid, 'ADMIN', :admin_user_id, :admin_display_label,
    'USER_PASSWORD_RESET', :reset_reason,
    jsonb_build_object('target_user_id', :target_user_id, 'authority_id', :authority_id),
    TRUE
);

COMMIT;
```

### 7.6 Async AI Reaction Quality Audit Loop (`ai.audit_authority_message` -> `core.audit_authority_message`)
When an `OPD_RESPONDER` submits a reply via `POST /api/v1/opd/cases/:id/responses` or `/resolve`:
1. `core-api` inserts a row into `core.official_responses` with `audit_status = 'pending'`, `requested_resolution = TRUE|FALSE`, and `is_resolution = FALSE`, returning `202 Accepted`.
2. `core-api` publishes an `AuditAuthorityMessageRequest` JSON payload to RabbitMQ (`exchange = ai`, `routing_key = audit_authority_message`).
3. `services/ai` (`audit_authority_message`) evaluates the response with Jev 1.14 and publishes an `AuditAuthorityMessageResult` JSON payload to RabbitMQ (`exchange = core`, `routing_key = audit_authority_message`).
4. `core-consumer` consumes `core.audit_authority_message` in a single transaction:
   - Updates `core.official_responses` (`audit_status`, `audit_is_substantive`, `audit_label`, `audit_missing_elements`, `audit_explanation`, `audit_model`, and `is_resolution = requested_resolution AND audit_is_substantive`).
   - Updates `core.reports.sla_status` (`resolved` + `resolved_at = NOW()` if resolved; `on_track` if substantive non-resolution; `normative` if non-substantive and not already overdue/resolved).
   - Appends an `OPD_RESOLVE` or `OPD_RESPONSE` entry to `core.audit_logs`.
   - `core.v_authority_scorecard` joins `core.official_responses` with `AND resp.audit_status = 'completed'` so in-flight `pending` responses never distort scorecard metrics.

---

## 8. Complete Field-to-Column & PII Visibility Traceability Matrix

### 8.1 From `services/ai/schemas.py` (`CoreReportPayload` via `second_validate.py`)

| Source Path (`CoreReportPayload`) | Target Column (`schema.table.column`) | Write Strategy | Visibility Tier |
| :--- | :--- | :--- | :--- |
| `validations.second.location.provinsi` | `core.provinces.name` & `.slug` -> `core.reports.province_id` | Dynamic Upsert (nullable FK if `""`; display metadata) | Public / OPD / Verifier (Editable) |
| `validations.second.location.regency` | `core.regencies.name` & `.slug` -> `core.reports.regency_id` | Dynamic Upsert (nullable FK if `""`) | Public / OPD / Verifier (Editable) |
| `validations.second.location.type` | `core.regencies.regency_type` (`KOTA` \| `KABUPATEN`) | ENUM + Prefix in `core.regencies.slug` | Public / OPD / Verifier (Editable) |
| `validations.second.location.kecamatan` | `core.kecamatans.name` & `.slug` -> `core.reports.kecamatan_id` | Dynamic Upsert (nullable FK if `""`) | Public / OPD / Verifier (Editable) |
| `validations.second.location.jalan` | `core.reports.jalan` | Direct Insert | Public / OPD / Verifier (Editable) |
| `validations.second.date` | `core.reports.incident_date` | Parsed `DATE` (nullable) | Public / OPD / Verifier (Editable) |
| `validations.second.context` | `core.reports.context` | Direct Insert (PII-redacted) | Public / OPD / Verifier (Editable) |
| `validations.second.category[]` | `core.report_categories.category` (+ `is_primary`) | ENUM Junction Insert | Public / OPD / Verifier (Editable) |
| `validations.second.authorities[].name` | `core.authorities.name` & `.slug` -> `core.report_authorities.authority_id` | Dynamic Upsert + `authority_regencies` | Public / OPD / Verifier (Editable) |
| `validations.second.authorities[].score` | `core.report_authorities.responsibility_score` | ENUM Insert | Public (`Utama`/`Pendukung`) / OPD / Verifier |
| `validations.second.authorities[].confidence` | `core.report_authorities.llm_confidence` | ENUM Insert | OPD / Verifier |
| `validations.second.authorities[].response` | `core.report_authorities.osint_detected_response` | Direct Insert | Public / OPD / Verifier |
| `validations.second.authorities[].source[]` | `core.report_authorities.osint_response_sources` | `TEXT[]` Insert | Public / OPD / Verifier |
| `validations.second.confidence` | `core.reports.confidence` | ENUM Insert | Public / OPD / Verifier |
| `validations.second.sources[]` | `core.report_sources.source_ref` | Child Table Insert | Public / OPD / Verifier |
| `validations.second.is_recent_incident` | `core.reports.is_recent_incident` | Direct Insert | OPD / Verifier |
| `validations.second.is_genuine_complaint` | `core.reports.is_genuine_complaint` | Direct Insert | OPD / Verifier |
| `validations.second.sensitivity_tier` | `core.reports.sensitivity_tier` | ENUM Insert | Public / OPD / Verifier (Editable) |
| `validations.second.priority_score` | `core.reports.priority_score` | Direct Insert | Public / OPD / Verifier |
| `validations.second.priority_breakdown.urgency_impact` | `core.reports.urgency_impact` | Direct Insert | Public / OPD / Verifier |
| `validations.second.priority_breakdown.evidence_completeness` | `core.reports.evidence_completeness` | Direct Insert | Public / OPD / Verifier |
| `validations.second.publishing_decision` | `core.reports.publishing_decision` & `.initial_publishing_decision` | ENUM Insert | Gate Routing / OPD / Verifier |
| `validations.second.decision_reason` | `core.reports.decision_reason` & `core.audit_logs.reason` | Direct Insert + Audit Append | Public (`/audit-log`) / OPD / Verifier |
| `validations.second.post_url` / `post.url` | `core.report_raw_intakes.post_url` | `UNIQUE` Insert | Verifier / Internal-Only (hidden on sensitive public cases) |
| `validations.second.source` / `post.source` | `core.reports.primary_source_platform` & `core.report_raw_intakes.source_platform` | Direct Insert | Public (platform badge) / OPD / Verifier |
| `post.taken_at` | `core.report_raw_intakes.taken_at` | Direct Insert | Verifier / Internal-Only |
| `post.caption` | `core.report_raw_intakes.caption` | Direct Insert | Verifier / Internal-Only |
| `post.thumbnail_bob` | `core.report_raw_intakes.thumbnail_bob` (+ `core.report_frames.frame_bob` where `is_thumbnail = TRUE`) | Direct Insert (BlockObject key) | Public (signed URL) / OPD / Verifier |
| `post.data.thumbnail_frames[].frame_bob` | `core.report_frames.frame_bob` | Child Table Insert | Public (signed/blurred URL) / OPD / Verifier |
| `post.data.thumbnail_frames[].context` | `core.report_frames.ocr_context` | Child Table Insert | **OPD / Verifier ONLY** (Omitted from Public) |
| `post.data.comments[]` (`post_id`, `text`, `author`, `author_id`, `timestamp`, `like_count`) | `core.report_raw_intakes.comments_jsonb` | JSONB Insert | **STRICT INTERNAL / VERIFIER ONLY (PII)** |
| `post.data.uploader`, `uploader_id`, `channel` | `core.report_raw_intakes.uploader`, `.uploader_id`, `.channel` | Direct Insert | **STRICT INTERNAL / VERIFIER ONLY (PII)** |
| `post.data.like_count`, `comment_count` | `core.report_raw_intakes.like_count`, `.comment_count` | Direct Insert | **VERIFIER ONLY** (Virality Contrast; never ranked) |
| `post.data.media_type`, `title`, `duration` | `core.report_raw_intakes.media_type`, `.title`, `.duration_seconds` | Direct Insert | Verifier / Internal-Only |
| `post.followed_tags[]`, `looked_up`, `metadata` | `core.report_raw_intakes.followed_tags`, `.looked_up`, `.raw_metadata_jsonb` | Direct / JSONB Insert | Internal-Only |
| `validations.first.matched`, `reason`, `evaluated_caption`, `evaluated_thumbnail`, `scores` | `core.report_raw_intakes.first_validation_*` & `.first_validation_scores_jsonb` | Direct / JSONB Insert | **VERIFIER ONLY** (2A Diagnostics) |
| `osint.model`, `agent`, `decision_model`, `executed_at`, `duration_seconds`, `images_inspected`, `comments_inspected` | `core.reports.osint_model`, `.osint_agent`, `.decision_model`, `.osint_executed_at`, `.osint_duration_seconds`, `.osint_images_inspected`, `.osint_comments_inspected` | Direct Insert | Public (compact stamp: `executed_at`, `images_inspected`) / OPD / Verifier (full) |

### 8.2 Additional Operational Data (from `apps/web` & `docs/sitemap.md`, not in `second_validate.py`)

| Prototype Interface (`apps/web/src/types/core.ts` / `coreStore.tsx`) | Target Column (`schema.table.column`) | Write Path | Visibility Tier |
| :--- | :--- | :--- | :--- |
| `CoreCaseRecord.report_id` | `core.reports.public_id` (backed by UUIDv7 `id`) | Generated on ingest (`rep_...`) | Public / OPD / Verifier |
| `CoreCaseRecord.regency_slug`, `kecamatan_slug` | Joined from `core.regencies.slug`, `core.kecamatans.slug` | Upsert reference | Public / OPD / Verifier |
| `CoreCaseRecord.frame_media_urls[]` | Resolved at API read time from `core.report_frames.frame_bob` | Computed signed/proxied URL | Public / OPD / Verifier |
| `CoreCaseRecord.sla_status`, `sla_deadline_at`, `sla_hours_limit` | `core.reports.sla_status`, `.sla_deadline_at`, `.sla_hours_limit`, `.sla_escalated_at`, `.resolved_at` | Computed on publish + SLA Worker + OPD Response + Dispute | Public / OPD / Verifier |
| `CoreCaseRecord.missing_evidence_hints[]` | `core.reports.missing_evidence_hints` | Derived on ingest / verifier hold | Public (`/needs-evidence`) / Verifier |
| `OfficialResponseEntry.*` + `ReactionAuditResult.*` | `core.official_responses.*` (`message`, `audit_is_substantive`, `audit_label`, `audit_missing_elements`, `audit_explanation`, `audit_model`, `proof_of_action_note`, `proof_of_action_media_bob`, `procedural_status`, `registration_number`, `is_resolution`, `created_at`) | `POST /api/v1/opd/cases/:id/responses` & `/resolve` | Public / OPD / Verifier |
| `CitizenContribution.*` | `core.citizen_contributions.*` (`type`, `status`, `jalan_landmark`, `observed_date`, `note`, `attachment_bob`, `attachment_label`, `ai_validation_jsonb`, `reviewed_by_user_id`, `reviewed_at`, `reviewer_reason`, `created_at`) | `POST /api/v1/reports/:id/evidence`, `/dispute`, `/needs-evidence/:id/contribute` + Verifier review | Verifier (pending) / Approved evidence merged to thread |
| `AuditLogEntry.*` | `core.audit_logs.*` (`occurred_at`, `actor_role`, `actor_user_id`, `actor_label`, `action`, `report_id`, `regency_id`, `reason`, `metadata_jsonb`, `internal_only`) | Append-only on every gate, verifier, OPD, contribution, & SLA event | Public (`internal_only = FALSE`) / Verifier (all) |
| `AuthorityScorecardRow.*` | `core.v_authority_scorecard.*` (`authority_slug`, `authority_name`, `regency_slugs`, `regency_names`, `total_cases`, `substantive_count`, `normative_count`, `overdue_count`, `resolved_count`, `disputed_count`, `substantive_rate`, `median_response_hours`) | Real-time SQL `VIEW` | Public (`/scorecard*`) / OPD (`/opd/sla`) |
| `ActiveSession` (`role`, `authorityName`, `authoritySlug`, `actorLabel`) | `core.users` JOIN `core.authorities` + `core.sessions` | `POST /api/v1/auth/login` & `/logout` | Authenticated Operator Only |
| SLA Auto-Escalation History (`/opd/sla`) | `core.sla_escalations.*` | Background SLA Worker & Dispute Approval | OPD / Verifier |

### 8.3 From `services/ai/data/validation.sqlite3` (`ai` Schema)

| SQLite Column (`validated_posts`) | PostgreSQL Target (`ai.validated_posts`) | Correlation to `core` Schema |
| :--- | :--- | :--- |
| `url` (PK) | `ai.validated_posts.url` (PK) | Logical 1:1 match with `core.report_raw_intakes.post_url` |
| `source` | `ai.validated_posts.source` | Copied to `core.reports.primary_source_platform` & `core.report_raw_intakes.source_platform` |
| `status` | `ai.validated_posts.status` | 2B status mirrors `core.reports.initial_publishing_decision` |
| `stage` | `ai.validated_posts.stage` | Pipeline stage (`first_validate` -> `second_validate`) |
| `thumbnail_bob` | `ai.validated_posts.thumbnail_bob` | Copied to `core.report_raw_intakes.thumbnail_bob` |
| `reason` | `ai.validated_posts.reason` | 2B reason copied to `core.reports.decision_reason` |
| `scores_json` | `ai.validated_posts.scores_json` (`JSONB`) | 2A scores unpacked into `core.report_raw_intakes.first_validation_scores_jsonb` |
| `payload_json` | `ai.validated_posts.payload_json` (`JSONB`) | Full 2B `CoreReportPayload` unpacked into `core.*` tables via `core.report` |
| `created_at`, `updated_at` | `ai.validated_posts.created_at`, `.updated_at` (`TIMESTAMPTZ`) | Pipeline audit timestamps |

---

## 9. Query Patterns, Indexing & Security Guardrails

### 9.1 Route-to-Index Coverage (`docs/sitemap.md`)

| Frontend Route / Worker | Primary Query Pattern | Supporting Index / Object |
| :--- | :--- | :--- |
| `/` | Top active reports sorted by `priority_score DESC` | `idx_reports_public_priority` |
| `/r/:regency` & `/r/:regency/:kecamatan_name` | Filter published reports by `(regency_id, kecamatan_id)` + optional `category` / `jalan`, sorted by `priority_score DESC` | `idx_reports_public_region_priority`, `idx_report_categories_category` |
| `/reports/:report_id` | Point lookup by `public_id` + children (`categories`, `authorities`, `sources`, `frames` excluding `ocr_context`, `official_responses`) | `core.reports(public_id)` UNIQUE, `idx_report_frames_report_id`, `idx_official_responses_report_id` |
| `/needs-evidence` & `/r/:regency/needs-evidence` | Queue of `publishing_decision = 'needs_more_evidence'` | `idx_reports_needs_evidence_queue` |
| `/scorecard` & `/r/:regency/scorecard` | Aggregate authority accountability metrics (optional `:regency = ANY(regency_slugs)`) | `core.v_authority_scorecard`, `idx_authority_regencies_regency_id` |
| `/audit-log` & `/r/:regency/audit-log` | Append-only governance entries where `internal_only = FALSE` | `idx_audit_logs_public_feed`, `idx_audit_logs_public_regency_feed` |
| `/opd` & `/opd/cases/:report_id` | Published reports assigned to authenticated user's `authority_id`, ordered by SLA urgency + `priority_score` | `idx_report_authorities_authority_id`, `idx_reports_public_priority` |
| `/verifier` & `/verifier/review/:report_id` | `publishing_decision = 'human_verifier'` + full join to `core.report_raw_intakes` | `idx_reports_verifier_queue`, `idx_report_raw_intakes_report_id` |
| `/verifier/contributions` | Pending citizen evidence & disputes | `idx_citizen_contributions_verifier_queue` |
| `/admin/authorities` | List authorities joined with their provisioned `OPD_RESPONDER` accounts (`core.users`) & revoke sessions on password reset | `idx_users_authority_id`, `idx_sessions_user_active` |
| Background SLA Clock Worker | Periodic sweep where `sla_deadline_at <= NOW()` on active tickets | `idx_reports_sla_worker` |

### 9.2 Database-Level Security & Governance Guardrails

1. **Least-Privilege PostgreSQL Roles**:
   - `eval_ai_worker`: `USAGE, SELECT, INSERT, UPDATE` on `ai.*` only; **zero** grants on `core.*`.
   - `eval_core_public_ro` (optional read pool for public API endpoints): `SELECT` on `core.provinces`, `core.regencies`, `core.kecamatans`, `core.authorities`, `core.authority_regencies`, `core.reports`, `core.report_categories`, `core.report_authorities`, `core.report_sources`, `core.official_responses`, `core.v_authority_scorecard`, and column-restricted `SELECT (id, report_id, frame_order, frame_bob, is_thumbnail, is_pii_blurred, created_at)` on `core.report_frames`. **Explicitly `REVOKE ALL` on `core.report_raw_intakes`, `core.users`, and `core.sessions`.**
   - `eval_core_app`: Full operational access on `core.*`, **except** `UPDATE`/`DELETE` on `core.audit_logs` is blocked both by `REVOKE UPDATE, DELETE ON core.audit_logs` and by the `trg_audit_logs_immutable` trigger.
2. **Preventing OPD Censorship**:
   - `services/core` enforces at both API and repository layers that `OPD_RESPONDER` sessions can only `INSERT` into `core.official_responses` (for reports linked via `core.report_authorities`) and update SLA status via response/resolution transitions — they can never `DELETE` reports, modify `publishing_decision`, or alter `core.audit_logs`.
3. **Reserved Slug Safety**:
   - `chk_kecamatans_reserved_subpaths` guarantees no upserted kecamatan slug can hijack `/r/:regency/needs-evidence`, `/r/:regency/scorecard`, or `/r/:regency/audit-log`.
