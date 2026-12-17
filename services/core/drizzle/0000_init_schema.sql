CREATE SCHEMA "ai";
--> statement-breakpoint
CREATE SCHEMA "core";
--> statement-breakpoint
CREATE TYPE "core"."audit_action" AS ENUM('AI_FIRST_VALIDATE_MATCHED', 'AI_FIRST_VALIDATE_REJECTED', 'AUTO_PUBLISH', 'QUEUE_VERIFIER', 'QUEUE_NEEDS_EVIDENCE', 'REJECT', 'VERIFIER_APPROVE', 'VERIFIER_HOLD', 'VERIFIER_REJECT', 'OPD_RESPONSE', 'OPD_RESOLVE', 'SLA_OVERDUE_ESCALATION', 'CONTRIBUTION_APPROVED', 'CONTRIBUTION_REJECTED', 'SLA_REOPENED_DISPUTE', 'USER_PASSWORD_RESET');--> statement-breakpoint
CREATE TYPE "core"."audit_actor_role" AS ENUM('SYSTEM_GATE', 'VERIFIER', 'OPD_RESPONDER', 'SLA_WORKER', 'ADMIN');--> statement-breakpoint
CREATE TYPE "core"."confidence_level" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "core"."contribution_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "core"."contribution_type" AS ENUM('evidence', 'dispute', 'needs_evidence_contribute');--> statement-breakpoint
CREATE TYPE "core"."escalation_reason" AS ENUM('sla_overdue', 'citizen_dispute_reopen');--> statement-breakpoint
CREATE TYPE "core"."incident_category" AS ENUM('Bencana Alam', 'Tanah Longsor', 'Banjir', 'Kerusakan Infrastruktur', 'Kecelakaan', 'Kriminalitas', 'Sosial', 'Lingkungan', 'Lainnya');--> statement-breakpoint
CREATE TYPE "core"."publishing_decision" AS ENUM('auto_publish', 'human_verifier', 'needs_more_evidence', 'reject');--> statement-breakpoint
CREATE TYPE "core"."regency_type" AS ENUM('KOTA', 'KABUPATEN');--> statement-breakpoint
CREATE TYPE "core"."response_audit_status" AS ENUM('pending', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "core"."sensitivity_tier" AS ENUM('public_service', 'sensitive_legal', 'needs_evidence');--> statement-breakpoint
CREATE TYPE "core"."sla_status" AS ENUM('on_track', 'approaching', 'normative', 'overdue', 'resolved', 'disputed');--> statement-breakpoint
CREATE TYPE "core"."user_role" AS ENUM('OPD_RESPONDER', 'VERIFIER', 'ADMIN');--> statement-breakpoint
CREATE TABLE "core"."authorities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"authority_type" text DEFAULT 'opd' NOT NULL,
	"escalation_contact" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "authorities_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_authorities_slug_nonempty" CHECK (char_length(trim("core"."authorities"."slug")) > 0),
	CONSTRAINT "chk_authorities_type" CHECK ("core"."authorities"."authority_type" IN ('opd', 'aph', 'vertical_agency', 'other'))
);
--> statement-breakpoint
CREATE TABLE "core"."authority_regencies" (
	"authority_id" uuid NOT NULL,
	"regency_id" uuid NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "authority_regencies_authority_id_regency_id_pk" PRIMARY KEY("authority_id","regency_id")
);
--> statement-breakpoint
CREATE TABLE "core"."kecamatans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"regency_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_kecamatans_regency_slug" UNIQUE("regency_id","slug"),
	CONSTRAINT "chk_kecamatans_slug_nonempty" CHECK (char_length(trim("core"."kecamatans"."slug")) > 0),
	CONSTRAINT "chk_kecamatans_reserved_subpaths" CHECK ("core"."kecamatans"."slug" NOT IN ('needs-evidence', 'scorecard', 'audit-log'))
);
--> statement-breakpoint
CREATE TABLE "core"."provinces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provinces_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_provinces_slug_nonempty" CHECK (char_length(trim("core"."provinces"."slug")) > 0),
	CONSTRAINT "chk_provinces_name_nonempty" CHECK (char_length(trim("core"."provinces"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "core"."regencies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"province_id" uuid,
	"regency_type" "core"."regency_type" NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"is_pilot" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regencies_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_regencies_slug_nonempty" CHECK (char_length(trim("core"."regencies"."slug")) > 0),
	CONSTRAINT "chk_regencies_name_nonempty" CHECK (char_length(trim("core"."regencies"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "core"."report_authorities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"report_id" uuid NOT NULL,
	"authority_id" uuid NOT NULL,
	"responsibility_score" "core"."confidence_level" NOT NULL,
	"llm_confidence" "core"."confidence_level" NOT NULL,
	"osint_detected_response" text,
	"osint_response_sources" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_report_authorities" UNIQUE("report_id","authority_id")
);
--> statement-breakpoint
CREATE TABLE "core"."report_categories" (
	"report_id" uuid NOT NULL,
	"category" "core"."incident_category" NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	CONSTRAINT "report_categories_report_id_category_pk" PRIMARY KEY("report_id","category")
);
--> statement-breakpoint
CREATE TABLE "core"."report_frames" (
	"id" uuid PRIMARY KEY NOT NULL,
	"report_id" uuid NOT NULL,
	"raw_intake_id" uuid,
	"frame_order" smallint DEFAULT 0 NOT NULL,
	"frame_bob" text NOT NULL,
	"is_thumbnail" boolean DEFAULT false NOT NULL,
	"is_pii_blurred" boolean DEFAULT false NOT NULL,
	"ocr_context" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_report_frames_order" CHECK ("core"."report_frames"."frame_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "core"."report_raw_intakes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"report_id" uuid NOT NULL,
	"is_primary" boolean DEFAULT true NOT NULL,
	"post_url" text NOT NULL,
	"source_platform" text NOT NULL,
	"taken_at" timestamp with time zone,
	"caption" text,
	"thumbnail_bob" text,
	"media_type" text,
	"title" text,
	"duration_seconds" numeric(8, 2),
	"uploader" text,
	"uploader_id" text,
	"channel" text,
	"comments_jsonb" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"like_count" integer,
	"comment_count" integer,
	"followed_tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"looked_up" boolean DEFAULT false NOT NULL,
	"raw_metadata_jsonb" jsonb,
	"first_validation_matched" boolean,
	"first_validation_reason" text,
	"first_validation_evaluated_caption" boolean,
	"first_validation_evaluated_thumbnail" boolean,
	"first_validation_scores_jsonb" jsonb,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_raw_intakes_post_url_unique" UNIQUE("post_url")
);
--> statement-breakpoint
CREATE TABLE "core"."report_sources" (
	"id" uuid PRIMARY KEY NOT NULL,
	"report_id" uuid NOT NULL,
	"source_ref" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_report_sources" UNIQUE("report_id","source_ref")
);
--> statement-breakpoint
CREATE TABLE "core"."reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"province_id" uuid,
	"regency_id" uuid,
	"kecamatan_id" uuid,
	"jalan" text DEFAULT '' NOT NULL,
	"incident_date" date,
	"context" text NOT NULL,
	"confidence" "core"."confidence_level" NOT NULL,
	"is_recent_incident" boolean NOT NULL,
	"is_genuine_complaint" boolean NOT NULL,
	"sensitivity_tier" "core"."sensitivity_tier" NOT NULL,
	"priority_score" numeric(5, 4) DEFAULT '0.0000' NOT NULL,
	"urgency_impact" numeric(5, 4),
	"evidence_completeness" numeric(5, 4),
	"clustered_post_count" integer DEFAULT 1 NOT NULL,
	"publishing_decision" "core"."publishing_decision" NOT NULL,
	"initial_publishing_decision" "core"."publishing_decision" NOT NULL,
	"decision_reason" text DEFAULT '' NOT NULL,
	"published_at" timestamp with time zone,
	"primary_source_platform" text DEFAULT 'unknown' NOT NULL,
	"sla_status" "core"."sla_status" DEFAULT 'on_track' NOT NULL,
	"sla_hours_limit" smallint DEFAULT 48 NOT NULL,
	"sla_deadline_at" timestamp with time zone,
	"sla_escalated_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"missing_evidence_hints" text[] DEFAULT '{}'::text[] NOT NULL,
	"osint_model" text,
	"osint_agent" text,
	"decision_model" text,
	"osint_executed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"osint_duration_seconds" numeric(8, 3) DEFAULT '0.000' NOT NULL,
	"osint_images_inspected" smallint DEFAULT 0 NOT NULL,
	"osint_comments_inspected" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reports_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "chk_reports_priority_range" CHECK ("core"."reports"."priority_score" >= 0 AND "core"."reports"."priority_score" <= 1),
	CONSTRAINT "chk_reports_urgency_range" CHECK ("core"."reports"."urgency_impact" IS NULL OR ("core"."reports"."urgency_impact" >= 0 AND "core"."reports"."urgency_impact" <= 1)),
	CONSTRAINT "chk_reports_evidence_range" CHECK ("core"."reports"."evidence_completeness" IS NULL OR ("core"."reports"."evidence_completeness" >= 0 AND "core"."reports"."evidence_completeness" <= 1)),
	CONSTRAINT "chk_reports_cluster_count" CHECK ("core"."reports"."clustered_post_count" >= 1),
	CONSTRAINT "chk_reports_sla_hours" CHECK ("core"."reports"."sla_hours_limit" > 0)
);
--> statement-breakpoint
CREATE TABLE "core"."audit_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_role" "core"."audit_actor_role" NOT NULL,
	"actor_user_id" uuid,
	"actor_label" text NOT NULL,
	"action" "core"."audit_action" NOT NULL,
	"report_id" uuid,
	"regency_id" uuid,
	"reason" text NOT NULL,
	"metadata_jsonb" jsonb,
	"internal_only" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."citizen_contributions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"report_id" uuid NOT NULL,
	"type" "core"."contribution_type" NOT NULL,
	"status" "core"."contribution_status" DEFAULT 'pending' NOT NULL,
	"jalan_landmark" text,
	"observed_date" date,
	"note" text NOT NULL,
	"attachment_bob" text,
	"attachment_label" text,
	"ai_validation_jsonb" jsonb,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"reviewer_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_citizen_contributions_note_len" CHECK (char_length(trim("core"."citizen_contributions"."note")) >= 10)
);
--> statement-breakpoint
CREATE TABLE "core"."official_responses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"report_id" uuid NOT NULL,
	"authority_id" uuid NOT NULL,
	"responder_user_id" uuid,
	"message" text NOT NULL,
	"audit_status" "core"."response_audit_status" DEFAULT 'pending' NOT NULL,
	"audit_is_substantive" boolean,
	"audit_label" text,
	"audit_missing_elements" text[] DEFAULT '{}'::text[] NOT NULL,
	"audit_explanation" text,
	"audit_model" text,
	"proof_of_action_note" text,
	"proof_of_action_media_bob" text,
	"procedural_status" text,
	"registration_number" text,
	"requested_resolution" boolean DEFAULT false NOT NULL,
	"is_resolution" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_official_responses_completed_audit" CHECK ("core"."official_responses"."audit_status" <> 'completed' OR ("core"."official_responses"."audit_is_substantive" IS NOT NULL AND "core"."official_responses"."audit_label" IS NOT NULL AND "core"."official_responses"."audit_explanation" IS NOT NULL)),
	CONSTRAINT "chk_official_responses_resolution_substantive" CHECK (NOT "core"."official_responses"."is_resolution" OR ("core"."official_responses"."audit_status" = 'completed' AND "core"."official_responses"."audit_is_substantive" IS TRUE))
);
--> statement-breakpoint
CREATE TABLE "core"."sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"user_agent" text,
	"ip_address" "inet",
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "core"."sla_escalations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"report_id" uuid NOT NULL,
	"authority_id" uuid,
	"reason" "core"."escalation_reason" NOT NULL,
	"escalation_level" smallint DEFAULT 1 NOT NULL,
	"previous_deadline_at" timestamp with time zone,
	"new_deadline_at" timestamp with time zone,
	"notified_target" text,
	"escalated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_sla_escalations_level" CHECK ("core"."sla_escalations"."escalation_level" >= 1)
);
--> statement-breakpoint
CREATE TABLE "core"."users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "core"."user_role" NOT NULL,
	"display_label" text NOT NULL,
	"authority_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "chk_users_role_authority_scope" CHECK (("core"."users"."role" = 'OPD_RESPONDER' AND "core"."users"."authority_id" IS NOT NULL) OR ("core"."users"."role" IN ('VERIFIER', 'ADMIN') AND "core"."users"."authority_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "ai"."validated_posts" (
	"url" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"status" text NOT NULL,
	"stage" text NOT NULL,
	"thumbnail_bob" text,
	"reason" text DEFAULT '' NOT NULL,
	"scores_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_ai_validated_posts_stage" CHECK ("ai"."validated_posts"."stage" IN ('first_validate', 'second_validate')),
	CONSTRAINT "chk_ai_validated_posts_stage_status" CHECK (("ai"."validated_posts"."stage" = 'first_validate' AND "ai"."validated_posts"."status" IN ('matched', 'rejected')) OR ("ai"."validated_posts"."stage" = 'second_validate' AND "ai"."validated_posts"."status" IN ('auto_publish', 'human_verifier', 'needs_more_evidence', 'reject')))
);
--> statement-breakpoint
ALTER TABLE "core"."authority_regencies" ADD CONSTRAINT "authority_regencies_authority_id_authorities_id_fk" FOREIGN KEY ("authority_id") REFERENCES "core"."authorities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."authority_regencies" ADD CONSTRAINT "authority_regencies_regency_id_regencies_id_fk" FOREIGN KEY ("regency_id") REFERENCES "core"."regencies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."kecamatans" ADD CONSTRAINT "kecamatans_regency_id_regencies_id_fk" FOREIGN KEY ("regency_id") REFERENCES "core"."regencies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."regencies" ADD CONSTRAINT "regencies_province_id_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "core"."provinces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."report_authorities" ADD CONSTRAINT "report_authorities_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "core"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."report_authorities" ADD CONSTRAINT "report_authorities_authority_id_authorities_id_fk" FOREIGN KEY ("authority_id") REFERENCES "core"."authorities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."report_categories" ADD CONSTRAINT "report_categories_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "core"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."report_frames" ADD CONSTRAINT "report_frames_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "core"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."report_frames" ADD CONSTRAINT "report_frames_raw_intake_id_report_raw_intakes_id_fk" FOREIGN KEY ("raw_intake_id") REFERENCES "core"."report_raw_intakes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."report_raw_intakes" ADD CONSTRAINT "report_raw_intakes_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "core"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."report_sources" ADD CONSTRAINT "report_sources_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "core"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."reports" ADD CONSTRAINT "reports_province_id_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "core"."provinces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."reports" ADD CONSTRAINT "reports_regency_id_regencies_id_fk" FOREIGN KEY ("regency_id") REFERENCES "core"."regencies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."reports" ADD CONSTRAINT "reports_kecamatan_id_kecamatans_id_fk" FOREIGN KEY ("kecamatan_id") REFERENCES "core"."kecamatans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "core"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."audit_logs" ADD CONSTRAINT "audit_logs_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "core"."reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."audit_logs" ADD CONSTRAINT "audit_logs_regency_id_regencies_id_fk" FOREIGN KEY ("regency_id") REFERENCES "core"."regencies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."citizen_contributions" ADD CONSTRAINT "citizen_contributions_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "core"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."citizen_contributions" ADD CONSTRAINT "citizen_contributions_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "core"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."official_responses" ADD CONSTRAINT "official_responses_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "core"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."official_responses" ADD CONSTRAINT "official_responses_authority_id_authorities_id_fk" FOREIGN KEY ("authority_id") REFERENCES "core"."authorities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."official_responses" ADD CONSTRAINT "official_responses_responder_user_id_users_id_fk" FOREIGN KEY ("responder_user_id") REFERENCES "core"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "core"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."sla_escalations" ADD CONSTRAINT "sla_escalations_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "core"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."sla_escalations" ADD CONSTRAINT "sla_escalations_authority_id_authorities_id_fk" FOREIGN KEY ("authority_id") REFERENCES "core"."authorities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."users" ADD CONSTRAINT "users_authority_id_authorities_id_fk" FOREIGN KEY ("authority_id") REFERENCES "core"."authorities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_authority_regencies_regency_id" ON "core"."authority_regencies" USING btree ("regency_id");--> statement-breakpoint
CREATE INDEX "idx_kecamatans_regency_id" ON "core"."kecamatans" USING btree ("regency_id");--> statement-breakpoint
CREATE INDEX "idx_regencies_province_id" ON "core"."regencies" USING btree ("province_id");--> statement-breakpoint
CREATE INDEX "idx_report_authorities_authority_id" ON "core"."report_authorities" USING btree ("authority_id","report_id");--> statement-breakpoint
CREATE INDEX "idx_report_categories_category" ON "core"."report_categories" USING btree ("category","report_id");--> statement-breakpoint
CREATE INDEX "idx_report_frames_report_id" ON "core"."report_frames" USING btree ("report_id","frame_order");--> statement-breakpoint
CREATE INDEX "idx_report_raw_intakes_report_id" ON "core"."report_raw_intakes" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX "idx_reports_public_priority" ON "core"."reports" USING btree ("priority_score" desc,"published_at" desc) WHERE "core"."reports"."publishing_decision" = 'auto_publish';--> statement-breakpoint
CREATE INDEX "idx_reports_public_region_priority" ON "core"."reports" USING btree ("regency_id","kecamatan_id","priority_score" desc) WHERE "core"."reports"."publishing_decision" = 'auto_publish';--> statement-breakpoint
CREATE INDEX "idx_reports_verifier_queue" ON "core"."reports" USING btree ("sensitivity_tier","priority_score" desc,"created_at") WHERE "core"."reports"."publishing_decision" = 'human_verifier';--> statement-breakpoint
CREATE INDEX "idx_reports_needs_evidence_queue" ON "core"."reports" USING btree ("regency_id","created_at" desc) WHERE "core"."reports"."publishing_decision" = 'needs_more_evidence';--> statement-breakpoint
CREATE INDEX "idx_reports_sla_worker" ON "core"."reports" USING btree ("sla_deadline_at") WHERE "core"."reports"."publishing_decision" = 'auto_publish' AND "core"."reports"."sla_status" IN ('on_track', 'approaching', 'normative', 'disputed');--> statement-breakpoint
CREATE INDEX "idx_audit_logs_public_feed" ON "core"."audit_logs" USING btree ("occurred_at" desc) WHERE "core"."audit_logs"."internal_only" = FALSE;--> statement-breakpoint
CREATE INDEX "idx_audit_logs_public_regency_feed" ON "core"."audit_logs" USING btree ("regency_id","occurred_at" desc) WHERE "core"."audit_logs"."internal_only" = FALSE;--> statement-breakpoint
CREATE INDEX "idx_audit_logs_verifier_feed" ON "core"."audit_logs" USING btree ("action","occurred_at" desc);--> statement-breakpoint
CREATE INDEX "idx_audit_logs_report_id" ON "core"."audit_logs" USING btree ("report_id","occurred_at" desc);--> statement-breakpoint
CREATE INDEX "idx_citizen_contributions_verifier_queue" ON "core"."citizen_contributions" USING btree ("status","type","created_at") WHERE "core"."citizen_contributions"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "idx_citizen_contributions_report_id" ON "core"."citizen_contributions" USING btree ("report_id","created_at" desc);--> statement-breakpoint
CREATE INDEX "idx_official_responses_report_id" ON "core"."official_responses" USING btree ("report_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_official_responses_authority_id" ON "core"."official_responses" USING btree ("authority_id","created_at" desc);--> statement-breakpoint
CREATE INDEX "idx_sessions_user_active" ON "core"."sessions" USING btree ("user_id","expires_at" desc) WHERE "core"."sessions"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_sla_escalations_report_id" ON "core"."sla_escalations" USING btree ("report_id","escalated_at" desc);--> statement-breakpoint
CREATE INDEX "idx_sla_escalations_authority_id" ON "core"."sla_escalations" USING btree ("authority_id","escalated_at" desc);--> statement-breakpoint
CREATE INDEX "idx_users_authority_id" ON "core"."users" USING btree ("authority_id") WHERE "core"."users"."authority_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_ai_validated_posts_status" ON "ai"."validated_posts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_ai_validated_posts_stage_status" ON "ai"."validated_posts" USING btree ("stage","status","updated_at" desc);