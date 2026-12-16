import type { CoreCaseRecord, UserRole } from '../types/core';

export interface PublicCaseProjection {
  report_id: string;
  regency_slug: string;
  kecamatan_slug: string;
  frame_media_urls: string[];
  date: string;
  location: CoreCaseRecord['payload']['validations']['second']['location'];
  context: string;
  category: CoreCaseRecord['payload']['validations']['second']['category'];
  confidence: CoreCaseRecord['payload']['validations']['second']['confidence'];
  sensitivity_tier: CoreCaseRecord['payload']['validations']['second']['sensitivity_tier'];
  priority_score: number;
  priority_breakdown: CoreCaseRecord['payload']['validations']['second']['priority_breakdown'];
  publishing_decision: CoreCaseRecord['payload']['validations']['second']['publishing_decision'];
  decision_reason: string;
  sources: string[];
  source_platform: string;
  authorities: Array<{
    name: string;
    score: CoreCaseRecord['payload']['validations']['second']['authorities'][number]['score'];
    response?: string | null;
    source: string[];
  }>;
  osint_stamp: {
    executed_at: string;
    images_inspected: number;
  };
  sla_status: CoreCaseRecord['sla_status'];
  sla_deadline_at: string;
  official_responses: CoreCaseRecord['official_responses'];
  missing_evidence_hints: string[];
}

/**
 * Enforces docs/sitemap.md Section 5 PII & Anti-Viral Visibility Matrix.
 * Public projections NEVER include uploader, uploader_id, channel, comments,
 * like_count, comment_count, OCR transcripts, or 2A first-validate diagnostics.
 */
export function projectPublicCase(record: CoreCaseRecord): PublicCaseProjection {
  const second = record.payload.validations.second;
  return {
    report_id: record.report_id,
    regency_slug: record.regency_slug,
    kecamatan_slug: record.kecamatan_slug,
    frame_media_urls: record.frame_media_urls,
    date: second.date,
    location: second.location,
    context: second.context,
    category: second.category,
    confidence: second.confidence,
    sensitivity_tier: second.sensitivity_tier,
    priority_score: second.priority_score,
    priority_breakdown: second.priority_breakdown,
    publishing_decision: second.publishing_decision,
    decision_reason: second.decision_reason,
    sources: second.sources,
    source_platform: record.payload.post.source || second.source || 'social',
    authorities: second.authorities.map((a) => ({
      name: a.name,
      score: a.score,
      response: a.response,
      source: a.source,
    })),
    osint_stamp: {
      executed_at: record.payload.osint.executed_at,
      images_inspected: record.payload.osint.images_inspected,
    },
    sla_status: record.sla_status,
    sla_deadline_at: record.sla_deadline_at,
    official_responses: record.official_responses,
    missing_evidence_hints: record.missing_evidence_hints,
  };
}

export function canSeeOcrTranscripts(role: UserRole): boolean {
  return role === 'OPD_RESPONDER' || role === 'VERIFIER';
}

export function canSeeViralityContrast(role: UserRole): boolean {
  return role === 'VERIFIER';
}
