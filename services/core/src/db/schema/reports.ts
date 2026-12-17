import { desc, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  confidenceLevelEnum,
  coreSchema,
  incidentCategoryEnum,
  publishingDecisionEnum,
  sensitivityTierEnum,
  slaStatusEnum,
} from './enums.js';
import { authorities, kecamatans, provinces, regencies } from './master.js';

export const reports = coreSchema.table(
  'reports',
  {
    id: uuid('id').primaryKey(),
    publicId: text('public_id').notNull().unique(),

    // Upserted Location Hierarchy
    provinceId: uuid('province_id').references(() => provinces.id, {
      onDelete: 'set null',
    }),
    regencyId: uuid('regency_id').references(() => regencies.id, {
      onDelete: 'set null',
    }),
    kecamatanId: uuid('kecamatan_id').references(() => kecamatans.id, {
      onDelete: 'set null',
    }),
    jalan: text('jalan').notNull().default(''),

    // Verified 2B Content (PII-Redacted)
    incidentDate: date('incident_date'),
    context: text('context').notNull(),
    confidence: confidenceLevelEnum('confidence').notNull(),
    isRecentIncident: boolean('is_recent_incident').notNull(),
    isGenuineComplaint: boolean('is_genuine_complaint').notNull(),
    sensitivityTier: sensitivityTierEnum('sensitivity_tier').notNull(),

    // Non-Viral Priority Scoring (Jev 1.14) + Clustering Count
    priorityScore: numeric('priority_score', { precision: 5, scale: 4 })
      .notNull()
      .default('0.0000'),
    urgencyImpact: numeric('urgency_impact', { precision: 5, scale: 4 }),
    evidenceCompleteness: numeric('evidence_completeness', { precision: 5, scale: 4 }),
    clusteredPostCount: integer('clustered_post_count').notNull().default(1),

    // Tiered Confidence Publishing Gate
    publishingDecision: publishingDecisionEnum('publishing_decision').notNull(),
    initialPublishingDecision: publishingDecisionEnum('initial_publishing_decision').notNull(),
    decisionReason: text('decision_reason').notNull().default(''),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    primarySourcePlatform: text('primary_source_platform').notNull().default('unknown'),

    // Public SLA Clock State
    slaStatus: slaStatusEnum('sla_status').notNull().default('on_track'),
    slaHoursLimit: smallint('sla_hours_limit').notNull().default(48),
    slaDeadlineAt: timestamp('sla_deadline_at', { withTimezone: true }),
    slaEscalatedAt: timestamp('sla_escalated_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),

    // Needs Evidence Cue Hints
    missingEvidenceHints: text('missing_evidence_hints')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),

    // OSINT 2B Execution Telemetry (Non-PII)
    osintModel: text('osint_model'),
    osintAgent: text('osint_agent'),
    decisionModel: text('decision_model'),
    osintExecutedAt: timestamp('osint_executed_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    osintDurationSeconds: numeric('osint_duration_seconds', { precision: 8, scale: 3 })
      .notNull()
      .default('0.000'),
    osintImagesInspected: smallint('osint_images_inspected').notNull().default(0),
    osintCommentsInspected: smallint('osint_comments_inspected').notNull().default(0),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_reports_public_priority')
      .on(desc(table.priorityScore), desc(table.publishedAt))
      .where(sql`${table.publishingDecision} = 'auto_publish'`),
    index('idx_reports_public_region_priority')
      .on(table.regencyId, table.kecamatanId, desc(table.priorityScore))
      .where(sql`${table.publishingDecision} = 'auto_publish'`),
    index('idx_reports_verifier_queue')
      .on(table.sensitivityTier, desc(table.priorityScore), table.createdAt)
      .where(sql`${table.publishingDecision} = 'human_verifier'`),
    index('idx_reports_needs_evidence_queue')
      .on(table.regencyId, desc(table.createdAt))
      .where(sql`${table.publishingDecision} = 'needs_more_evidence'`),
    index('idx_reports_sla_worker')
      .on(table.slaDeadlineAt)
      .where(
        sql`${table.publishingDecision} = 'auto_publish' AND ${table.slaStatus} IN ('on_track', 'approaching', 'normative', 'disputed')`,
      ),
    check(
      'chk_reports_priority_range',
      sql`${table.priorityScore} >= 0 AND ${table.priorityScore} <= 1`,
    ),
    check(
      'chk_reports_urgency_range',
      sql`${table.urgencyImpact} IS NULL OR (${table.urgencyImpact} >= 0 AND ${table.urgencyImpact} <= 1)`,
    ),
    check(
      'chk_reports_evidence_range',
      sql`${table.evidenceCompleteness} IS NULL OR (${table.evidenceCompleteness} >= 0 AND ${table.evidenceCompleteness} <= 1)`,
    ),
    check('chk_reports_cluster_count', sql`${table.clusteredPostCount} >= 1`),
    check('chk_reports_sla_hours', sql`${table.slaHoursLimit} > 0`),
  ],
);

export const reportCategories = coreSchema.table(
  'report_categories',
  {
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    category: incidentCategoryEnum('category').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.reportId, table.category] }),
    index('idx_report_categories_category').on(table.category, table.reportId),
  ],
);

export const reportAuthorities = coreSchema.table(
  'report_authorities',
  {
    id: uuid('id').primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    authorityId: uuid('authority_id')
      .notNull()
      .references(() => authorities.id, { onDelete: 'restrict' }),
    responsibilityScore: confidenceLevelEnum('responsibility_score').notNull(),
    llmConfidence: confidenceLevelEnum('llm_confidence').notNull(),
    osintDetectedResponse: text('osint_detected_response'),
    osintResponseSources: text('osint_response_sources')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_report_authorities').on(table.reportId, table.authorityId),
    index('idx_report_authorities_authority_id').on(table.authorityId, table.reportId),
  ],
);

export const reportSources = coreSchema.table(
  'report_sources',
  {
    id: uuid('id').primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    sourceRef: text('source_ref').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('uq_report_sources').on(table.reportId, table.sourceRef)],
);

export const reportRawIntakes = coreSchema.table(
  'report_raw_intakes',
  {
    id: uuid('id').primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    isPrimary: boolean('is_primary').notNull().default(true),

    // Canonical Social Media Post Provenance
    postUrl: text('post_url').notNull().unique(),
    sourcePlatform: text('source_platform').notNull(),
    takenAt: timestamp('taken_at', { withTimezone: true }),
    caption: text('caption'),
    thumbnailBob: text('thumbnail_bob'),
    mediaType: text('media_type'),
    title: text('title'),
    durationSeconds: numeric('duration_seconds', { precision: 8, scale: 2 }),

    // STRICT INTERNAL PII (NEVER EXPOSED TO PUBLIC OR OPD)
    uploader: text('uploader'),
    uploaderId: text('uploader_id'),
    channel: text('channel'),
    commentsJsonb: jsonb('comments_jsonb').notNull().default(sql`'[]'::jsonb`),

    // VIRALITY METRICS (VERIFIER CONTRAST ONLY — EXCLUDED FROM RANKING)
    likeCount: integer('like_count'),
    commentCount: integer('comment_count'),

    // Raw Crawler Metadata & 2A First Validate Diagnostics (VERIFIER ONLY)
    followedTags: text('followed_tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    lookedUp: boolean('looked_up').notNull().default(false),
    rawMetadataJsonb: jsonb('raw_metadata_jsonb'),
    firstValidationMatched: boolean('first_validation_matched'),
    firstValidationReason: text('first_validation_reason'),
    firstValidationEvaluatedCaption: boolean('first_validation_evaluated_caption'),
    firstValidationEvaluatedThumbnail: boolean('first_validation_evaluated_thumbnail'),
    firstValidationScoresJsonb: jsonb('first_validation_scores_jsonb'),

    ingestedAt: timestamp('ingested_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_report_raw_intakes_report_id').on(table.reportId)],
);

export const reportFrames = coreSchema.table(
  'report_frames',
  {
    id: uuid('id').primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    rawIntakeId: uuid('raw_intake_id').references(() => reportRawIntakes.id, {
      onDelete: 'set null',
    }),
    frameOrder: smallint('frame_order').notNull().default(0),
    frameBob: text('frame_bob').notNull(),
    isThumbnail: boolean('is_thumbnail').notNull().default(false),
    isPiiBlurred: boolean('is_pii_blurred').notNull().default(false),
    ocrContext: text('ocr_context'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_report_frames_report_id').on(table.reportId, table.frameOrder),
    check('chk_report_frames_order', sql`${table.frameOrder} >= 0`),
  ],
);
