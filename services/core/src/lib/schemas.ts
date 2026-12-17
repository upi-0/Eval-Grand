import { z } from 'zod';

// ============================================================================
// Controlled Vocabularies
// ============================================================================

export const RegencyTypeSchema = z.enum(['KOTA', 'KABUPATEN']);
export const ConfidenceLevelSchema = z.enum(['low', 'medium', 'high']);
export const IncidentCategorySchema = z.enum([
  'Bencana Alam',
  'Tanah Longsor',
  'Banjir',
  'Kerusakan Infrastruktur',
  'Kecelakaan',
  'Kriminalitas',
  'Sosial',
  'Lingkungan',
  'Lainnya',
]);
export const SensitivityTierSchema = z.enum([
  'public_service',
  'sensitive_legal',
  'needs_evidence',
]);
export const PublishingDecisionSchema = z.enum([
  'auto_publish',
  'human_verifier',
  'needs_more_evidence',
  'reject',
]);
export const SlaStatusSchema = z.enum([
  'on_track',
  'approaching',
  'normative',
  'overdue',
  'resolved',
  'disputed',
]);
export const ResponseAuditStatusSchema = z.enum(['pending', 'completed', 'failed']);

// ============================================================================
// CoreReportPayload (2B -> core.report)
// ============================================================================

export const ThumbnailFramePayloadSchema = z.object({
  frame_bob: z.string(),
  context: z.string().nullable().optional(),
});

export const PostCommentPayloadSchema = z
  .object({
    post_id: z.union([z.string(), z.number()]).nullable().optional(),
    text: z.string().nullable().optional(),
    author: z.string().nullable().optional(),
    author_id: z.union([z.string(), z.number()]).nullable().optional(),
    timestamp: z.union([z.string(), z.number()]).nullable().optional(),
    like_count: z.number().nullable().optional(),
  })
  .passthrough();

const nullableStringArray = z
  .array(z.string())
  .nullable()
  .optional()
  .transform((v) => v ?? []);

export const PostDataPayloadSchema = z
  .object({
    thumbnail_frames: z
      .array(ThumbnailFramePayloadSchema)
      .nullable()
      .optional()
      .transform((v) => v ?? []),
    comments: z
      .array(PostCommentPayloadSchema)
      .nullable()
      .optional()
      .transform((v) => v ?? []),
    uploader: z.string().nullable().optional(),
    uploader_id: z.union([z.string(), z.number()]).nullable().optional(),
    channel: z.string().nullable().optional(),
    media_type: z.string().nullable().optional(),
    like_count: z.number().nullable().optional(),
    comment_count: z.number().nullable().optional(),
    title: z.string().nullable().optional(),
    duration: z.number().nullable().optional(),
  })
  .passthrough();

export const PostPayloadSchema = z
  .object({
    source: z.string(),
    url: z.string().min(1),
    taken_at: z.string().nullable().optional(),
    caption: z.string().nullable().optional(),
    thumbnail_bob: z.string().nullable().optional(),
    data: PostDataPayloadSchema.nullable().optional(),
    metadata: z.record(z.unknown()).nullable().optional(),
    followed_tags: nullableStringArray,
    looked_up: z
      .boolean()
      .nullable()
      .optional()
      .transform((v) => v ?? false),
  })
  .passthrough();

export const FirstValidateScoresSchema = z
  .object({
    thumbnail_matches_caption: z.number().nullable().optional(),
    thumbnail_actionable: z.number().nullable().optional(),
    caption_actionable: z.number().nullable().optional(),
    caption_has_context_and_location: z.number().nullable().optional(),
    complaint_category: z.string().nullable().optional(),
    complaint_category_confidence: z.number().nullable().optional(),
    complaint_category_probabilities: z.record(z.number()).nullable().optional(),
  })
  .passthrough();

export const FirstValidationPayloadSchema = z
  .object({
    matched: z.boolean(),
    reason: z.string().default(''),
    evaluated_caption: z.boolean().optional(),
    evaluated_thumbnail: z.boolean().optional(),
    scores: FirstValidateScoresSchema.nullable().optional(),
  })
  .passthrough();

export const LocationPayloadSchema = z.object({
  provinsi: z.string().default(''),
  regency: z.string().default(''),
  type: RegencyTypeSchema.nullable().optional().default(null),
  kecamatan: z.string().default(''),
  jalan: z.string().default(''),
});

export const AuthorityPayloadSchema = z.object({
  name: z.string(),
  score: ConfidenceLevelSchema,
  confidence: ConfidenceLevelSchema,
  response: z.string().nullable().optional().default(null),
  source: z.array(z.string()).default([]),
});

export const PriorityBreakdownSchema = z.object({
  urgency_impact: z.number().min(0).max(1),
  evidence_completeness: z.number().min(0).max(1),
  priority_score: z.number().min(0).max(1),
});

export const SecondValidationPayloadSchema = z
  .object({
    date: z.string().nullable().optional().default(''),
    location: LocationPayloadSchema,
    authorities: z.array(AuthorityPayloadSchema).default([]),
    context: z.string(),
    category: z.array(IncidentCategorySchema).min(1),
    confidence: ConfidenceLevelSchema,
    sources: z.array(z.string()).default([]),
    is_recent_incident: z.boolean(),
    is_genuine_complaint: z.boolean(),
    sensitivity_tier: SensitivityTierSchema,
    post_url: z.string().optional(),
    source: z.string().optional(),
    priority_score: z.number().min(0).max(1).default(0),
    priority_breakdown: PriorityBreakdownSchema.nullable().optional(),
    publishing_decision: PublishingDecisionSchema,
    decision_reason: z.string().default(''),
  })
  .passthrough();

export const OsintMetaPayloadSchema = z
  .object({
    model: z.string().nullable().optional(),
    agent: z.string().nullable().optional(),
    decision_model: z.string().nullable().optional(),
    executed_at: z.string().nullable().optional(),
    duration_seconds: z.number().nonnegative().default(0),
    images_inspected: z.number().int().nonnegative().default(0),
    comments_inspected: z.number().int().nonnegative().default(0),
  })
  .passthrough();

export const CoreReportPayloadSchema = z.object({
  post: PostPayloadSchema,
  validations: z.object({
    first: FirstValidationPayloadSchema.nullable().optional(),
    second: SecondValidationPayloadSchema,
  }),
  osint: OsintMetaPayloadSchema.nullable().optional(),
});

export type CoreReportPayload = z.infer<typeof CoreReportPayloadSchema>;

// ============================================================================
// Contract B: Async OPD Reaction Quality Audit (RMQ)
// ============================================================================

export const AuditAuthorityMessageRequestSchema = z.object({
  response_id: z.string().uuid(),
  report_id: z.string().uuid(),
  public_id: z.string().min(1),
  authority_id: z.string().uuid(),
  authority_name: z.string().min(1),
  sensitivity_tier: SensitivityTierSchema,
  report_context: z.string(),
  message: z.string().min(1),
  proof_of_action_note: z.string().nullable().optional().default(null),
  proof_of_action_media_bob: z.string().nullable().optional().default(null),
  procedural_status: z.string().nullable().optional().default(null),
  registration_number: z.string().nullable().optional().default(null),
  requested_resolution: z.boolean().default(false),
});

export type AuditAuthorityMessageRequest = z.infer<
  typeof AuditAuthorityMessageRequestSchema
>;

export const AuditAuthorityMessageResultSchema = z.object({
  response_id: z.string().uuid(),
  report_id: z.string().uuid(),
  authority_id: z.string().uuid(),
  requested_resolution: z.boolean().default(false),
  audit_status: z.enum(['completed', 'failed']),
  audit_is_substantive: z.boolean().nullable().optional().default(null),
  audit_label: z.string().nullable().optional().default(null),
  audit_missing_elements: z.array(z.string()).default([]),
  audit_explanation: z.string().nullable().optional().default(null),
  audit_model: z.string().nullable().optional().default(null),
  scores: z.record(z.unknown()).nullable().optional().default(null),
});

export type AuditAuthorityMessageResult = z.infer<
  typeof AuditAuthorityMessageResultSchema
>;

// ============================================================================
// Contract A: Internal AI Storage HTTP CRUD (/api/v1/internal/ai/validated-posts*)
// ============================================================================

export const InternalFirstValidatePutSchema = z.object({
  url: z.string().min(1),
  source: z.string().min(1),
  status: z.enum(['matched', 'rejected']),
  thumbnail_bob: z.string().nullable().optional().default(null),
  reason: z.string().default(''),
  complaint_category: z.string().nullable().optional().default(null),
  scores: z.record(z.unknown()).default({}),
  payload: z.record(z.unknown()).default({}),
});

export type InternalFirstValidatePut = z.infer<
  typeof InternalFirstValidatePutSchema
>;

export const InternalSecondValidatePatchSchema = z.object({
  url: z.string().min(1),
  status: PublishingDecisionSchema,
  scores_or_result: z.record(z.unknown()).default({}),
  payload: z.record(z.unknown()).nullable().optional(),
  reason: z.string().nullable().optional(),
  source: z.string().nullable().optional(),
  thumbnail_bob: z.string().nullable().optional(),
});

export type InternalSecondValidatePatch = z.infer<
  typeof InternalSecondValidatePatchSchema
>;

// ============================================================================
// Common API Request Schemas
// ============================================================================

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const AdminPasswordResetSchema = z.object({
  password: z.string().min(8),
  reason: z.string().trim().min(5).default('Reset password operasional oleh Admin'),
});

export const CrawlerTargetSchema = z.enum(['instagram.com']);
export type CrawlerTarget = z.infer<typeof CrawlerTargetSchema>;

const DEFAULT_CRAWLER_TRIGGER_NOTE =
  'Pemicuan crawler manual melalui Konsol Admin';

export const AdminCrawlerTriggerSchema = z.object({
  target: CrawlerTargetSchema.default('instagram.com'),
  tags: z.array(z.string()).transform((rawTags, ctx) => {
    const seen = new Set<string>();
    const normalized: string[] = [];

    for (const raw of rawTags) {
      const cleaned = raw.trim().replace(/^#+/, '');
      if (cleaned.length === 0) {
        continue;
      }
      if (/[\s\u0000-\u001F\u007F]/.test(cleaned)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Tag "${cleaned}" tidak boleh mengandung spasi atau karakter kontrol`,
        });
        return z.NEVER;
      }
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        normalized.push(cleaned);
      }
    }

    if (normalized.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Minimal 1 tag wajib diisi',
      });
      return z.NEVER;
    }

    if (normalized.length > 30) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Maksimal 30 tag per pemicuan crawler',
      });
      return z.NEVER;
    }

    return normalized;
  }),
  note: z
    .string()
    .trim()
    .max(200, 'Catatan maksimal 200 karakter')
    .optional()
    .transform((val) =>
      val && val.length > 0 ? val : DEFAULT_CRAWLER_TRIGGER_NOTE,
    ),
});

export type AdminCrawlerTriggerInput = z.infer<typeof AdminCrawlerTriggerSchema>;

export const CitizenContributionRequestSchema = z.object({
  jalan_landmark: z.string().trim().max(255).nullable().optional(),
  observed_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD')
    .nullable()
    .optional(),
  note: z.string().trim().min(10, 'Catatan minimal 10 karakter'),
  attachment_bob: z.string().nullable().optional(),
  attachment_label: z.string().nullable().optional(),
});

export const OpdResponseRequestSchema = z.object({
  message: z.string().trim().min(10, 'Tanggapan minimal 10 karakter'),
  proof_of_action_note: z.string().trim().nullable().optional(),
  proof_of_action_media_bob: z.string().nullable().optional(),
  procedural_status: z.string().trim().nullable().optional(),
  registration_number: z.string().trim().nullable().optional(),
});

export const VerifierEditReportSchema = z.object({
  provinsi: z.string().optional(),
  regency: z.string().optional(),
  type: RegencyTypeSchema.nullable().optional(),
  kecamatan: z.string().optional(),
  jalan: z.string().optional(),
  context: z.string().min(10).optional(),
  sensitivity_tier: SensitivityTierSchema.optional(),
  authorities: z
    .array(
      z.object({
        name: z.string().min(1),
        score: ConfidenceLevelSchema.default('medium'),
        confidence: ConfidenceLevelSchema.default('medium'),
      }),
    )
    .optional(),
});

export const VerifierDecisionSchema = z.object({
  decision: z.enum(['approve', 'hold', 'reject']),
  reason: z.string().trim().min(5, 'Alasan keputusan wajib diisi'),
});

export const VerifierContributionDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(5, 'Alasan moderasi wajib diisi'),
});
