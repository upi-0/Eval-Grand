import { desc, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  inet,
  jsonb,
  numeric,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  auditActionEnum,
  auditActorRoleEnum,
  contributionStatusEnum,
  contributionTypeEnum,
  coreSchema,
  escalationReasonEnum,
  responseAuditStatusEnum,
  userRoleEnum,
} from './enums.js';
import { authorities, regencies } from './master.js';
import { reports } from './reports.js';

export const users = coreSchema.table(
  'users',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    role: userRoleEnum('role').notNull(),
    displayLabel: text('display_label').notNull(),
    authorityId: uuid('authority_id').references(() => authorities.id, {
      onDelete: 'restrict',
    }),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_users_authority_id')
      .on(table.authorityId)
      .where(sql`${table.authorityId} IS NOT NULL`),
    check(
      'chk_users_role_authority_scope',
      sql`(${table.role} = 'OPD_RESPONDER' AND ${table.authorityId} IS NOT NULL) OR (${table.role} IN ('VERIFIER', 'ADMIN') AND ${table.authorityId} IS NULL)`,
    ),
  ],
);

export const sessions = coreSchema.table(
  'sessions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    userAgent: text('user_agent'),
    ipAddress: inet('ip_address'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_sessions_user_active')
      .on(table.userId, desc(table.expiresAt))
      .where(sql`${table.revokedAt} IS NULL`),
  ],
);

export const officialResponses = coreSchema.table(
  'official_responses',
  {
    id: uuid('id').primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    authorityId: uuid('authority_id')
      .notNull()
      .references(() => authorities.id, { onDelete: 'restrict' }),
    responderUserId: uuid('responder_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    message: text('message').notNull(),

    // Pilar 4 Async AI Reaction Quality Audit
    auditStatus: responseAuditStatusEnum('audit_status').notNull().default('pending'),
    auditIsSubstantive: boolean('audit_is_substantive'),
    auditLabel: text('audit_label'),
    auditMissingElements: text('audit_missing_elements')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    auditExplanation: text('audit_explanation'),
    auditModel: text('audit_model'),

    // Closure / Proof-of-Action (public_service) & Due Process (sensitive_legal)
    proofOfActionNote: text('proof_of_action_note'),
    proofOfActionMediaBob: text('proof_of_action_media_bob'),
    proceduralStatus: text('procedural_status'),
    registrationNumber: text('registration_number'),
    requestedResolution: boolean('requested_resolution').notNull().default(false),
    isResolution: boolean('is_resolution').notNull().default(false),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_official_responses_report_id').on(table.reportId, table.createdAt),
    index('idx_official_responses_authority_id').on(table.authorityId, desc(table.createdAt)),
    check(
      'chk_official_responses_completed_audit',
      sql`${table.auditStatus} <> 'completed' OR (${table.auditIsSubstantive} IS NOT NULL AND ${table.auditLabel} IS NOT NULL AND ${table.auditExplanation} IS NOT NULL)`,
    ),
    check(
      'chk_official_responses_resolution_substantive',
      sql`NOT ${table.isResolution} OR (${table.auditStatus} = 'completed' AND ${table.auditIsSubstantive} IS TRUE)`,
    ),
  ],
);

export const citizenContributions = coreSchema.table(
  'citizen_contributions',
  {
    id: uuid('id').primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    type: contributionTypeEnum('type').notNull(),
    status: contributionStatusEnum('status').notNull().default('pending'),
    jalanLandmark: text('jalan_landmark'),
    observedDate: date('observed_date'),
    note: text('note').notNull(),
    attachmentBob: text('attachment_bob'),
    attachmentLabel: text('attachment_label'),
    aiValidationJsonb: jsonb('ai_validation_jsonb'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewerReason: text('reviewer_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_citizen_contributions_verifier_queue')
      .on(table.status, table.type, table.createdAt)
      .where(sql`${table.status} = 'pending'`),
    index('idx_citizen_contributions_report_id').on(table.reportId, desc(table.createdAt)),
    check('chk_citizen_contributions_note_len', sql`char_length(trim(${table.note})) >= 10`),
  ],
);

export const slaEscalations = coreSchema.table(
  'sla_escalations',
  {
    id: uuid('id').primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    authorityId: uuid('authority_id').references(() => authorities.id, {
      onDelete: 'set null',
    }),
    reason: escalationReasonEnum('reason').notNull(),
    escalationLevel: smallint('escalation_level').notNull().default(1),
    previousDeadlineAt: timestamp('previous_deadline_at', { withTimezone: true }),
    newDeadlineAt: timestamp('new_deadline_at', { withTimezone: true }),
    notifiedTarget: text('notified_target'),
    escalatedAt: timestamp('escalated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_sla_escalations_report_id').on(table.reportId, desc(table.escalatedAt)),
    index('idx_sla_escalations_authority_id').on(table.authorityId, desc(table.escalatedAt)),
    check('chk_sla_escalations_level', sql`${table.escalationLevel} >= 1`),
  ],
);

export const auditLogs = coreSchema.table(
  'audit_logs',
  {
    id: uuid('id').primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    actorRole: auditActorRoleEnum('actor_role').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorLabel: text('actor_label').notNull(),
    action: auditActionEnum('action').notNull(),
    reportId: uuid('report_id').references(() => reports.id, {
      onDelete: 'set null',
    }),
    regencyId: uuid('regency_id').references(() => regencies.id, {
      onDelete: 'set null',
    }),
    reason: text('reason').notNull(),
    metadataJsonb: jsonb('metadata_jsonb'),
    internalOnly: boolean('internal_only').notNull().default(false),
  },
  (table) => [
    index('idx_audit_logs_public_feed')
      .on(desc(table.occurredAt))
      .where(sql`${table.internalOnly} = FALSE`),
    index('idx_audit_logs_public_regency_feed')
      .on(table.regencyId, desc(table.occurredAt))
      .where(sql`${table.internalOnly} = FALSE`),
    index('idx_audit_logs_verifier_feed').on(table.action, desc(table.occurredAt)),
    index('idx_audit_logs_report_id').on(table.reportId, desc(table.occurredAt)),
  ],
);

export const vAuthorityScorecard = coreSchema
  .view('v_authority_scorecard', {
    authorityId: uuid('authority_id').notNull(),
    authoritySlug: text('authority_slug').notNull(),
    authorityName: text('authority_name').notNull(),
    authorityType: text('authority_type').notNull(),
    regencySlugs: text('regency_slugs').array().notNull(),
    regencyNames: text('regency_names').array().notNull(),
    totalCases: bigint('total_cases', { mode: 'number' }).notNull(),
    substantiveCount: bigint('substantive_count', { mode: 'number' }).notNull(),
    normativeCount: bigint('normative_count', { mode: 'number' }).notNull(),
    overdueCount: bigint('overdue_count', { mode: 'number' }).notNull(),
    resolvedCount: bigint('resolved_count', { mode: 'number' }).notNull(),
    disputedCount: bigint('disputed_count', { mode: 'number' }).notNull(),
    substantiveRate: numeric('substantive_rate', { precision: 5, scale: 2 }).notNull(),
    medianResponseHours: numeric('median_response_hours', { precision: 8, scale: 2 }),
  })
  .existing();
