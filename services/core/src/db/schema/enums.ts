import { pgSchema } from 'drizzle-orm/pg-core';

export const coreSchema = pgSchema('core');
export const aiSchema = pgSchema('ai');

export const regencyTypeEnum = coreSchema.enum('regency_type', [
  'KOTA',
  'KABUPATEN',
]);

export const confidenceLevelEnum = coreSchema.enum('confidence_level', [
  'low',
  'medium',
  'high',
]);

export const incidentCategoryEnum = coreSchema.enum('incident_category', [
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

export const sensitivityTierEnum = coreSchema.enum('sensitivity_tier', [
  'public_service',
  'sensitive_legal',
  'needs_evidence',
]);

export const publishingDecisionEnum = coreSchema.enum('publishing_decision', [
  'auto_publish',
  'human_verifier',
  'needs_more_evidence',
  'reject',
]);

export const slaStatusEnum = coreSchema.enum('sla_status', [
  'on_track',
  'approaching',
  'normative',
  'overdue',
  'resolved',
  'disputed',
]);

export const userRoleEnum = coreSchema.enum('user_role', [
  'OPD_RESPONDER',
  'VERIFIER',
  'ADMIN',
]);

export const contributionTypeEnum = coreSchema.enum('contribution_type', [
  'evidence',
  'dispute',
  'needs_evidence_contribute',
]);

export const contributionStatusEnum = coreSchema.enum('contribution_status', [
  'pending',
  'approved',
  'rejected',
]);

export const auditActorRoleEnum = coreSchema.enum('audit_actor_role', [
  'SYSTEM_GATE',
  'VERIFIER',
  'OPD_RESPONDER',
  'SLA_WORKER',
  'ADMIN',
]);

export const auditActionEnum = coreSchema.enum('audit_action', [
  'AI_FIRST_VALIDATE_MATCHED',
  'AI_FIRST_VALIDATE_REJECTED',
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
  'CRAWLER_TRIGGERED',
]);

export const escalationReasonEnum = coreSchema.enum('escalation_reason', [
  'sla_overdue',
  'citizen_dispute_reopen',
]);

export const responseAuditStatusEnum = coreSchema.enum('response_audit_status', [
  'pending',
  'completed',
  'failed',
]);
