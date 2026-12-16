export type ConfidenceLevel = 'low' | 'medium' | 'high';
export type RegencyType = 'KOTA' | 'KABUPATEN';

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

export type SlaStatus = 'on_track' | 'approaching' | 'normative' | 'overdue' | 'resolved' | 'disputed';

export type UserRole = 'PUBLIC' | 'OPD_RESPONDER' | 'VERIFIER';

export interface PostCommentPayload {
  post_id?: string | null;
  text?: string | null;
  author?: string | null;
  author_id?: string | null;
  timestamp?: string | null;
  like_count?: number | null;
}

export interface PostFramePayload {
  frame_bob?: string | null;
  context?: string | null;
}

export interface PostDataPayload {
  thumbnail_frames?: PostFramePayload[] | null;
  comments?: PostCommentPayload[] | null;
  uploader?: string | null;
  uploader_id?: string | null;
  channel?: string | null;
  media_type?: string | null;
  like_count?: number | null;
  comment_count?: number | null;
  title?: string | null;
  duration?: number | null;
}

export interface PostPayload {
  source?: string | null;
  url?: string | null;
  taken_at?: string | null;
  caption?: string | null;
  thumbnail_bob?: string | null;
  data?: PostDataPayload | null;
  metadata?: Record<string, unknown> | null;
  followed_tags?: string[] | null;
  looked_up?: boolean;
}

export interface FirstValidateScores {
  thumbnail_matches_caption?: number | null;
  thumbnail_actionable?: number | null;
  caption_actionable?: number | null;
  caption_has_context_and_location?: number | null;
  complaint_category?: string | null;
  complaint_category_confidence?: number | null;
  complaint_category_probabilities?: Record<string, number>;
}

export interface FirstValidationSummary {
  matched: boolean;
  reason: string;
  evaluated_caption: boolean;
  evaluated_thumbnail: boolean;
  scores: FirstValidateScores;
}

export interface LocationInfo {
  provinsi: string;
  regency: string;
  type: RegencyType | null;
  kecamatan: string;
  jalan: string;
}

export interface AuthorityInfo {
  name: string;
  score: ConfidenceLevel;
  confidence: ConfidenceLevel;
  response?: string | null;
  source: string[];
}

export interface SecondValidatePriorityScores {
  urgency_impact?: number | null;
  evidence_completeness?: number | null;
  priority_score: number;
}

export interface SecondValidateResult {
  date: string;
  location: LocationInfo;
  authorities: AuthorityInfo[];
  context: string;
  category: IncidentCategory[];
  confidence: ConfidenceLevel;
  sources: string[];
  is_recent_incident: boolean;
  is_genuine_complaint: boolean;
  sensitivity_tier: SensitivityTier;
  post_url: string;
  source: string;
  priority_score: number;
  priority_breakdown: SecondValidatePriorityScores;
  publishing_decision: PublishingDecision;
  decision_reason: string;
}

export interface OsintMetadata {
  model?: string | null;
  agent?: string | null;
  decision_model?: string | null;
  executed_at: string;
  duration_seconds: number;
  images_inspected: number;
  comments_inspected: number;
}

export interface CoreReportPayload {
  post: PostPayload;
  validations: {
    first?: FirstValidationSummary | null;
    second: SecondValidateResult;
  };
  osint: OsintMetadata;
}

export interface ReactionAuditResult {
  is_substantive: boolean;
  label: 'Respon Substantif Terverifikasi' | 'Respon Normatif — Butuh Rencana Aksi';
  missing_elements: string[];
  explanation: string;
}

export interface OfficialResponseEntry {
  id: string;
  authority_name: string;
  authority_slug: string;
  message: string;
  created_at: string;
  audit: ReactionAuditResult;
  proof_of_action_note?: string;
  proof_of_action_media?: string;
  procedural_status?: string;
  registration_number?: string;
  is_resolution?: boolean;
}

export interface CitizenContribution {
  id: string;
  report_id: string;
  type: 'evidence' | 'dispute' | 'needs_evidence_contribute';
  status: 'pending' | 'approved' | 'rejected';
  jalan_landmark?: string;
  observed_date?: string;
  note: string;
  attachment_label?: string;
  created_at: string;
  reviewed_at?: string;
  reviewer_reason?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor_role: 'SYSTEM_GATE' | 'VERIFIER' | 'OPD_RESPONDER' | 'SLA_WORKER';
  actor_label: string;
  action:
    | 'AUTO_PUBLISH'
    | 'QUEUE_VERIFIER'
    | 'QUEUE_NEEDS_EVIDENCE'
    | 'REJECT'
    | 'VERIFIER_APPROVE'
    | 'VERIFIER_HOLD'
    | 'VERIFIER_REJECT'
    | 'OPD_RESPONSE'
    | 'OPD_RESOLVE'
    | 'SLA_OVERDUE_ESCALATION'
    | 'CONTRIBUTION_APPROVED'
    | 'CONTRIBUTION_REJECTED'
    | 'SLA_REOPENED_DISPUTE';
  report_id: string;
  regency_slug: string;
  regency_name: string;
  reason: string;
  internal_only?: boolean;
}

export interface CoreCaseRecord {
  report_id: string;
  regency_slug: string;
  kecamatan_slug: string;
  frame_media_urls: string[];
  payload: CoreReportPayload;
  sla_status: SlaStatus;
  sla_deadline_at: string;
  sla_hours_limit: number;
  official_responses: OfficialResponseEntry[];
  missing_evidence_hints: string[];
  created_at: string;
  updated_at: string;
}

export interface SeedRecordRaw {
  report_id: string;
  frame_media_urls: string[];
  demo_sla_preset: 'on_track' | 'normative' | 'overdue' | 'resolved' | 'due_process_published' | 'verifier_queue' | 'auto';
  payload: CoreReportPayload;
}
