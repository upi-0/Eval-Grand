// ============================================================================
// Controlled Vocabularies (aligned with services/core/src/lib/schemas.ts)
// ============================================================================

export type RegencyType = 'KOTA' | 'KABUPATEN';
export type ConfidenceLevel = 'low' | 'medium' | 'high';

export type IncidentCategory =
  | 'Bencana Alam'
  | 'Tanah Longsor'
  | 'Banjir'
  | 'Kerusakan Infrastruktur'
  | 'Kecelakaan'
  | 'Kriminalitas'
  | 'Sosial'
  | 'Lingkungan'
  | 'Lainnya';

export type SensitivityTier = 'public_service' | 'sensitive_legal' | 'needs_evidence';

export type PublishingDecision =
  | 'auto_publish'
  | 'human_verifier'
  | 'needs_more_evidence'
  | 'reject';

export type SlaStatus =
  | 'on_track'
  | 'approaching'
  | 'normative'
  | 'overdue'
  | 'resolved'
  | 'disputed';

export type ResponseAuditStatus = 'pending' | 'completed' | 'failed';

export type AuthRole = 'OPD_RESPONDER' | 'VERIFIER' | 'ADMIN';
export type UserRole = 'PUBLIC' | AuthRole;

// ============================================================================
// Common Error Envelope
// ============================================================================

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

// ============================================================================
// Auth (/api/v1/auth/*)
// ============================================================================

export interface AuthUser {
  id: string;
  email: string;
  role: AuthRole;
  display_label: string;
  authority_id: string | null;
  authority_slug: string | null;
  authority_name: string | null;
}

export interface LoginResponse {
  token: string;
  expires_at: string;
  user: AuthUser;
}

export interface AuthMeResponse {
  user: AuthUser;
}

// ============================================================================
// Public Reports & Geography (/api/v1/*)
// ============================================================================

export interface PublicReportLocation {
  provinsi: string;
  regency: string;
  regency_display: string;
  regency_slug: string | null;
  type: RegencyType | null;
  kecamatan: string;
  kecamatan_slug?: string | null;
  jalan: string;
}

export interface PublicReportAuthority {
  id: string;
  slug: string;
  name: string;
  authority_type: string;
  responsibility_score: ConfidenceLevel;
  osint_detected_response: string | null;
  osint_response_sources: string[];
}

export interface PublicReportFrame {
  id: string;
  frame_order: number;
  frame_bob: string;
  url: string | null;
  is_thumbnail?: boolean;
  is_pii_blurred?: boolean;
  ocr_context?: string | null;
}

export interface OfficialResponseItem {
  id: string;
  authority_id: string;
  authority_slug?: string | null;
  authority_name?: string | null;
  message: string;
  audit_status: ResponseAuditStatus;
  audit_is_substantive: boolean | null;
  audit_label: string | null;
  audit_missing_elements: string[];
  audit_explanation: string | null;
  proof_of_action_note: string | null;
  proof_of_action_media_url?: string | null;
  proof_of_action_media_bob?: string | null;
  procedural_status: string | null;
  registration_number: string | null;
  is_resolution: boolean;
  created_at: string;
}

/**
 * Raw Drizzle shape returned by GET /api/v1/opd/cases/:id and POST /responses|/resolve
 * (camelCase columns + resolved proof_of_action_media_url).
 */
export interface OpdOfficialResponseItem {
  id: string;
  reportId: string;
  authorityId: string;
  responderUserId: string | null;
  message: string;
  auditStatus: ResponseAuditStatus;
  auditIsSubstantive: boolean | null;
  auditLabel: string | null;
  auditMissingElements: string[];
  auditExplanation: string | null;
  proofOfActionNote: string | null;
  proofOfActionMediaBob: string | null;
  proof_of_action_media_url?: string | null;
  proceduralStatus: string | null;
  registrationNumber: string | null;
  isResolution: boolean;
  createdAt: string;
}

export interface PublicReport {
  id: string;
  report_id: string;
  public_id: string;
  location: PublicReportLocation;
  incident_date: string | null;
  context: string;
  categories: IncidentCategory[];
  confidence: ConfidenceLevel;
  sensitivity_tier: SensitivityTier;
  priority_score: number;
  urgency_impact: number | null;
  evidence_completeness: number | null;
  clustered_post_count: number;
  publishing_decision: PublishingDecision;
  decision_reason: string;
  published_at: string | null;
  primary_source_platform: string | null;
  sla_status: SlaStatus;
  sla_hours_limit: number;
  sla_deadline_at: string | null;
  sla_escalated_at: string | null;
  resolved_at: string | null;
  missing_evidence_hints: string[];
  osint: {
    executed_at: string;
    images_inspected: number;
  };
  authorities: PublicReportAuthority[];
  sources: string[];
  frames: PublicReportFrame[];
  frame_media_urls: string[];
  official_responses: OfficialResponseItem[];
  created_at: string;
}

export interface OverviewStats {
  publishedTotal: number;
  needsEvidenceTotal: number;
  overdueTotal: number;
  resolvedTotal: number;
}

export interface OverviewResponse {
  stats: OverviewStats;
  top_reports: PublicReport[];
}

export interface RegencyListItem {
  id: string;
  slug: string;
  name: string;
  display_name: string;
  regency_type: RegencyType | null;
  is_pilot: boolean;
  province: string;
  published_count: number;
}

export interface RegencyDetailResponse {
  regency: {
    id: string;
    slug: string;
    name: string;
    display_name: string;
    regency_type: RegencyType | null;
    is_pilot: boolean;
  };
  kecamatans: Array<{
    id: string;
    slug: string;
    name: string;
  }>;
}

export interface KecamatanListItem {
  id: string;
  slug: string;
  name: string;
  publishedCount: number;
}

export interface KecamatanReportsResponse {
  regency: {
    slug: string;
    name: string;
    display_name: string;
  };
  kecamatan: {
    id: string;
    slug: string;
    name: string;
  };
  reports: PublicReport[];
}

export interface ReportListResponse {
  items: PublicReport[];
  total: number;
}

export interface ReportDetailResponse {
  report: PublicReport;
}

export interface NeedsEvidenceItemResponse {
  item: PublicReport;
}

export interface ReportTimelineEvent {
  id: string;
  occurred_at: string;
  actor_role: string;
  actor_label: string;
  action: string;
  reason: string;
  metadata: Record<string, unknown> | null;
}

export interface ReportTimelineResponse {
  report_id: string;
  events: ReportTimelineEvent[];
}

export interface CitizenContributionRecord {
  id: string;
  reportId: string;
  type: 'evidence' | 'dispute' | 'needs_evidence_contribute';
  status: 'pending' | 'approved' | 'rejected';
  jalanLandmark: string | null;
  observedDate: string | null;
  note: string;
  attachmentBob: string | null;
  attachmentLabel: string | null;
  createdAt: string;
  reviewedAt?: string | null;
  reviewerReason?: string | null;
}

// ============================================================================
// Scorecard & Audit Log
// ============================================================================

export interface ScorecardAuthority {
  authority_id: string;
  authority_slug: string;
  authority_name: string;
  authority_type: string;
  regency_slugs: string[];
  regency_names: string[];
  total_cases: number;
  substantive_count: number;
  normative_count: number;
  overdue_count: number;
  resolved_count: number;
  disputed_count: number;
  substantive_rate: number;
  median_response_hours: number | null;
}

export interface AuditLogItem {
  id: string;
  occurred_at: string;
  actor_role: string;
  actor_label: string;
  action: string;
  report_id: string | null;
  report_public_id?: string | null;
  regency_id: string | null;
  regency_slug?: string | null;
  regency_name?: string | null;
  reason: string;
  metadata: Record<string, unknown> | null;
  internal_only?: boolean;
}

/**
 * Raw Drizzle shape returned by GET /api/v1/verifier/audit-log
 * (camelCase columns + additive report_public_id, regency_slug, regency_name).
 */
export interface VerifierAuditLogItem {
  id: string;
  occurredAt: string;
  actorRole: string;
  actorUserId: string | null;
  actorLabel: string;
  action: string;
  reportId: string | null;
  regencyId: string | null;
  reason: string;
  metadataJsonb: Record<string, unknown> | null;
  internalOnly: boolean;
  report_public_id?: string | null;
  regency_slug?: string | null;
  regency_name?: string | null;
}

// ============================================================================
// OPD Workspace (/api/v1/opd/*)
// ============================================================================

export interface OpdScorecardSummary {
  authorityId?: string;
  authority_id?: string;
  authoritySlug?: string;
  authority_slug?: string;
  authorityName?: string;
  authority_name?: string;
  totalCases?: number;
  total_cases?: number;
  substantiveCount?: number;
  substantive_count?: number;
  normativeCount?: number;
  normative_count?: number;
  overdueCount?: number;
  overdue_count?: number;
  resolvedCount?: number;
  resolved_count?: number;
  disputedCount?: number;
  disputed_count?: number;
  substantiveRate?: number | string;
  substantive_rate?: number;
  medianResponseHours?: number | string | null;
  median_response_hours?: number | null;
}

export interface OpdSummaryResponse {
  authority_id: string;
  authority_name: string | null;
  authority_slug: string | null;
  pending_audits: number;
  scorecard: OpdScorecardSummary | null;
}

export interface OpdCaseListItem {
  id: string;
  public_id: string;
  context: string;
  jalan: string;
  sensitivity_tier: SensitivityTier;
  priority_score: number;
  sla_status: SlaStatus;
  sla_deadline_at: string | null;
  sla_hours_limit?: number;
  regency_display?: string | null;
  regency_slug?: string | null;
  kecamatan?: string | null;
  categories?: IncidentCategory[];
  responsibility_score: ConfidenceLevel;
  llm_confidence: ConfidenceLevel;
  created_at: string;
}

export interface OpdCaseFrame {
  id: string;
  frame_order: number;
  frame_bob: string;
  url: string | null;
  ocr_context: string | null;
}

export interface OpdCaseDetail {
  id: string;
  public_id: string;
  context: string;
  jalan: string;
  incident_date: string | null;
  sensitivity_tier: SensitivityTier;
  priority_score: number;
  sla_status: SlaStatus;
  sla_deadline_at: string | null;
  sla_hours_limit?: number;
  responsibility_score: ConfidenceLevel;
  llm_confidence: ConfidenceLevel;
  location?: PublicReportLocation;
  categories?: IncidentCategory[];
  authorities?: PublicReportAuthority[];
  frames: OpdCaseFrame[];
  official_responses: OpdOfficialResponseItem[];
}

export interface OpdSlaActiveCase {
  id: string;
  publicId: string;
  slaStatus: SlaStatus;
  slaDeadlineAt: string | null;
  priorityScore: string | number;
}

export interface OpdSlaResponse {
  scorecard: OpdScorecardSummary | null;
  active_cases: OpdSlaActiveCase[];
}

export interface OpdEscalationItem {
  id: string;
  reportId: string;
  authorityId: string;
  escalationLevel: number;
  reason: string;
  escalatedAt: string;
}

// ============================================================================
// Verifier Workspace (/api/v1/verifier/*)
// ============================================================================

export interface VerifierQueueItem {
  id: string;
  publicId: string;
  context: string;
  jalan: string;
  incidentDate: string | null;
  confidence: ConfidenceLevel;
  sensitivityTier: SensitivityTier;
  priorityScore: string | number;
  publishingDecision: PublishingDecision;
  decisionReason: string;
  slaStatus: SlaStatus;
  slaDeadlineAt: string | null;
  createdAt: string;
  location?: PublicReportLocation;
  categories?: IncidentCategory[];
  authorities?: PublicReportAuthority[];
}

export interface VerifierRawIntake {
  id: string;
  reportId: string;
  isPrimary?: boolean;
  postUrl: string;
  sourcePlatform: string;
  takenAt: string | null;
  caption: string | null;
  thumbnailBob: string | null;
  mediaType: string | null;
  title?: string | null;
  durationSeconds?: string | number | null;
  uploader: string | null;
  uploaderId: string | null;
  channel: string | null;
  commentsJsonb?: unknown[];
  likeCount: number | null;
  commentCount: number | null;
  followedTags?: string[];
  lookedUp?: boolean;
  rawMetadataJsonb: Record<string, unknown> | null;
  firstValidationMatched: boolean | null;
  firstValidationReason: string | null;
  firstValidationEvaluatedCaption?: boolean | null;
  firstValidationEvaluatedThumbnail?: boolean | null;
  firstValidationScoresJsonb: Record<string, unknown> | null;
  ingestedAt: string;
}

export interface VerifierQueueFrame {
  id: string;
  reportId: string;
  frameOrder: number;
  frameBob: string;
  url: string | null;
  ocrContext: string | null;
  isThumbnail: boolean;
  isPiiBlurred: boolean;
}

export interface VerifierQueueDetail {
  report: VerifierQueueItem;
  raw_intakes: VerifierRawIntake[];
  frames: VerifierQueueFrame[];
}

export interface VerifierContributionItem {
  id: string;
  reportId: string;
  report_public_id?: string | null;
  type: 'evidence' | 'dispute' | 'needs_evidence_contribute';
  status: 'pending' | 'approved' | 'rejected';
  jalanLandmark: string | null;
  observedDate: string | null;
  note: string;
  attachmentBob: string | null;
  attachmentLabel: string | null;
  attachment_url?: string | null;
  createdAt: string;
  reviewedAt?: string | null;
  reviewerReason?: string | null;
}

export interface VerifierEditReportPayload {
  provinsi?: string;
  regency?: string;
  type?: RegencyType | null;
  kecamatan?: string;
  jalan?: string;
  context?: string;
  sensitivity_tier?: SensitivityTier;
  authorities?: Array<{
    name: string;
    score?: ConfidenceLevel;
    confidence?: ConfidenceLevel;
  }>;
}

// ============================================================================
// Admin Console (/api/v1/admin/*)
// ============================================================================

export interface AdminResponderUser {
  id: string;
  email: string;
  display_label: string;
  role: AuthRole;
  is_active: boolean;
  last_login_at: string | null;
}

export interface AdminAuthorityWithUsers {
  id: string;
  slug: string;
  name: string;
  authority_type: string;
  is_active: boolean;
  created_at: string;
  responders: AdminResponderUser[];
}

export interface AdminPasswordResetResponse {
  status: 'password_reset';
  user_id: string;
  email: string;
  revoked_sessions: number;
}

export type CrawlerTarget = 'instagram.com';

export interface AdminCrawlerTriggerPayload {
  target: CrawlerTarget;
  tags: string[];
  note?: string;
}

export interface AdminCrawlerTriggerItem {
  id: string;
  target: CrawlerTarget;
  tags: string[];
  exchange: string;
  routing_key: string;
  note: string | null;
  triggered_by: string;
  triggered_at: string;
}

export interface AdminCrawlerTriggerResponse {
  status: 'queued';
  trigger: AdminCrawlerTriggerItem;
}
