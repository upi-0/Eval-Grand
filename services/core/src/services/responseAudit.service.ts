import { and, eq, sql } from 'drizzle-orm';
import { env } from '../config/env.js';
import type { Database } from '../db/client.js';
import {
  auditLogs,
  authorities,
  officialResponses,
  reportAuthorities,
  reports,
} from '../db/schema/index.js';
import { newUuidV7 } from '../lib/ids.js';
import { publishJson } from '../lib/rmq.js';
import {
  AuditAuthorityMessageResultSchema,
  type AuditAuthorityMessageRequest,
  type AuditAuthorityMessageResult,
} from '../lib/schemas.js';

export class ServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}

export interface SubmitOpdResponseInput {
  reportIdOrPublicId: string;
  authorityId: string;
  responderUserId: string;
  message: string;
  proofOfActionNote?: string | null;
  proofOfActionMediaBob?: string | null;
  proceduralStatus?: string | null;
  registrationNumber?: string | null;
  requestedResolution: boolean;
  publishFn?: (exchange: string, routingKey: string, payload: unknown) => Promise<void>;
}

export async function submitOpdResponse(
  db: Database,
  input: SubmitOpdResponseInput,
) {
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      input.reportIdOrPublicId,
    );

  const [report] = await db
    .select()
    .from(reports)
    .where(
      isUuid
        ? eq(reports.id, input.reportIdOrPublicId)
        : eq(reports.publicId, input.reportIdOrPublicId),
    )
    .limit(1);

  if (!report) {
    throw new ServiceError(404, 'REPORT_NOT_FOUND', 'Laporan tidak ditemukan');
  }

  // Verify authority is assigned to this report
  const [assignment] = await db
    .select({ id: reportAuthorities.id })
    .from(reportAuthorities)
    .where(
      and(
        eq(reportAuthorities.reportId, report.id),
        eq(reportAuthorities.authorityId, input.authorityId),
      ),
    )
    .limit(1);

  if (!assignment) {
    throw new ServiceError(
      403,
      'AUTHORITY_NOT_ASSIGNED',
      'Instansi Anda tidak terdaftar sebagai pihak berwenang pada laporan ini',
    );
  }

  // Validate closure rules when requesting resolution
  if (input.requestedResolution) {
    if (report.sensitivityTier === 'sensitive_legal') {
      if (!input.proceduralStatus?.trim() || !input.registrationNumber?.trim()) {
        throw new ServiceError(
          400,
          'DUE_PROCESS_REQUIRED',
          'Kasus sensitif hukum memerlukan status prosedural dan nomor registrasi perkara untuk penyelesaian',
        );
      }
    } else if (
      !input.proofOfActionNote?.trim() &&
      !input.proofOfActionMediaBob?.trim()
    ) {
      throw new ServiceError(
        400,
        'PROOF_OF_ACTION_REQUIRED',
        'Penyelesaian kasus layanan publik memerlukan catatan atau media Bukti Tindakan (Proof-of-Action)',
      );
    }
  }

  const [authority] = await db
    .select({ id: authorities.id, name: authorities.name })
    .from(authorities)
    .where(eq(authorities.id, input.authorityId))
    .limit(1);

  if (!authority) {
    throw new ServiceError(404, 'AUTHORITY_NOT_FOUND', 'Instansi tidak ditemukan');
  }

  const responseId = newUuidV7();
  const [inserted] = await db
    .insert(officialResponses)
    .values({
      id: responseId,
      reportId: report.id,
      authorityId: input.authorityId,
      responderUserId: input.responderUserId,
      message: input.message,
      auditStatus: 'pending',
      auditIsSubstantive: null,
      auditLabel: null,
      auditMissingElements: [],
      auditExplanation: null,
      auditModel: null,
      proofOfActionNote: input.proofOfActionNote ?? null,
      proofOfActionMediaBob: input.proofOfActionMediaBob ?? null,
      proceduralStatus: input.proceduralStatus ?? null,
      registrationNumber: input.registrationNumber ?? null,
      requestedResolution: input.requestedResolution,
      isResolution: false,
    })
    .returning();

  const auditRequest: AuditAuthorityMessageRequest = {
    response_id: responseId,
    report_id: report.id,
    public_id: report.publicId,
    authority_id: authority.id,
    authority_name: authority.name,
    sensitivity_tier: report.sensitivityTier,
    report_context: report.context,
    message: input.message,
    proof_of_action_note: input.proofOfActionNote ?? null,
    proof_of_action_media_bob: input.proofOfActionMediaBob ?? null,
    procedural_status: input.proceduralStatus ?? null,
    registration_number: input.registrationNumber ?? null,
    requested_resolution: input.requestedResolution,
  };

  const publisher = input.publishFn ?? publishJson;
  await publisher(
    env.AI_EXCHANGE,
    env.AI_AUDIT_AUTHORITY_ROUTING_KEY,
    auditRequest,
  );

  return {
    response: inserted,
    auditRequest,
  };
}

export async function applyAuthorityAuditResult(
  db: Database,
  rawResult: unknown,
): Promise<{ status: 'applied' | 'not_found'; responseId: string }> {
  const result: AuditAuthorityMessageResult =
    AuditAuthorityMessageResultSchema.parse(rawResult);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(officialResponses)
      .where(eq(officialResponses.id, result.response_id))
      .limit(1);

    if (!existing) {
      return { status: 'not_found', responseId: result.response_id };
    }

    const [report] = await tx
      .select()
      .from(reports)
      .where(eq(reports.id, existing.reportId))
      .limit(1);

    const [authority] = await tx
      .select({ name: authorities.name })
      .from(authorities)
      .where(eq(authorities.id, existing.authorityId))
      .limit(1);

    const isCompleted = result.audit_status === 'completed';
    const isSubstantive = isCompleted ? Boolean(result.audit_is_substantive) : null;
    const isResolution =
      isCompleted && existing.requestedResolution && isSubstantive === true;

    await tx
      .update(officialResponses)
      .set({
        auditStatus: result.audit_status,
        auditIsSubstantive: isSubstantive,
        auditLabel: isCompleted
          ? result.audit_label ||
            (isSubstantive
              ? 'Respon Substantif Terverifikasi'
              : 'Respon Normatif — Butuh Rencana Aksi')
          : null,
        auditMissingElements: result.audit_missing_elements ?? [],
        auditExplanation: isCompleted
          ? result.audit_explanation || 'Audit kualitas respon selesai.'
          : null,
        auditModel: result.audit_model ?? null,
        isResolution,
      })
      .where(eq(officialResponses.id, existing.id));

    if (report && isCompleted) {
      if (isResolution) {
        await tx
          .update(reports)
          .set({
            slaStatus: 'resolved',
            resolvedAt: sql`NOW()`,
            updatedAt: sql`NOW()`,
          })
          .where(eq(reports.id, report.id));
      } else if (isSubstantive) {
        if (report.slaStatus !== 'resolved') {
          await tx
            .update(reports)
            .set({
              slaStatus: 'on_track',
              updatedAt: sql`NOW()`,
            })
            .where(eq(reports.id, report.id));
        }
      } else if (
        report.slaStatus !== 'overdue' &&
        report.slaStatus !== 'resolved'
      ) {
        await tx
          .update(reports)
          .set({
            slaStatus: 'normative',
            updatedAt: sql`NOW()`,
          })
          .where(eq(reports.id, report.id));
      }

      await tx.insert(auditLogs).values({
        id: newUuidV7(),
        actorRole: 'OPD_RESPONDER',
        actorUserId: existing.responderUserId,
        actorLabel: authority ? `OPD · ${authority.name}` : 'OPD Responder',
        action: isResolution ? 'OPD_RESOLVE' : 'OPD_RESPONSE',
        reportId: report.id,
        regencyId: report.regencyId,
        reason:
          result.audit_explanation ||
          (isSubstantive
            ? 'Respon substantif terverifikasi oleh AI Reaction Audit'
            : 'Respon normatif terdeteksi oleh AI Reaction Audit'),
        metadataJsonb: {
          response_id: existing.id,
          authority_id: existing.authorityId,
          audit_status: result.audit_status,
          audit_is_substantive: isSubstantive,
          audit_label: result.audit_label,
          is_resolution: isResolution,
        },
        internalOnly: false,
      });
    }

    return { status: 'applied', responseId: existing.id };
  });
}
