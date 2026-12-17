import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  auditLogs,
  citizenContributions,
  reportAuthorities,
  reportFrames,
  reports,
  slaEscalations,
} from '../db/schema/index.js';
import { newUuidV7 } from '../lib/ids.js';
import {
  upsertAuthorityAndProvisionUser,
  upsertLocationHierarchy,
} from './ingestion.service.js';
import { ServiceError } from './responseAudit.service.js';

export interface VerifierActor {
  id: string;
  displayLabel: string;
}

export interface VerifierEditInput {
  provinsi?: string;
  regency?: string;
  type?: 'KOTA' | 'KABUPATEN' | null;
  kecamatan?: string;
  jalan?: string;
  context?: string;
  sensitivity_tier?: 'public_service' | 'sensitive_legal' | 'needs_evidence';
  authorities?: Array<{
    name: string;
    score: 'low' | 'medium' | 'high';
    confidence: 'low' | 'medium' | 'high';
  }>;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export async function editReportAsVerifier(
  db: Database,
  reportIdOrPublicId: string,
  input: VerifierEditInput,
) {
  return db.transaction(async (tx) => {
    const [report] = await tx
      .select()
      .from(reports)
      .where(
        isUuid(reportIdOrPublicId)
          ? eq(reports.id, reportIdOrPublicId)
          : eq(reports.publicId, reportIdOrPublicId),
      )
      .limit(1);

    if (!report) {
      throw new ServiceError(404, 'REPORT_NOT_FOUND', 'Laporan tidak ditemukan');
    }

    let provinceId = report.provinceId;
    let regencyId = report.regencyId;
    let kecamatanId = report.kecamatanId;

    if (
      input.provinsi !== undefined ||
      input.regency !== undefined ||
      input.type !== undefined ||
      input.kecamatan !== undefined
    ) {
      const upsertedLoc = await upsertLocationHierarchy(tx, {
        provinsi: input.provinsi,
        regency: input.regency,
        type: input.type,
        kecamatan: input.kecamatan,
      });
      if (input.provinsi !== undefined) provinceId = upsertedLoc.provinceId;
      if (input.regency !== undefined || input.type !== undefined) {
        regencyId = upsertedLoc.regencyId;
      }
      if (input.kecamatan !== undefined) kecamatanId = upsertedLoc.kecamatanId;
    }

    const [updated] = await tx
      .update(reports)
      .set({
        provinceId,
        regencyId,
        kecamatanId,
        jalan: input.jalan !== undefined ? input.jalan : report.jalan,
        context: input.context !== undefined ? input.context : report.context,
        sensitivityTier: input.sensitivity_tier ?? report.sensitivityTier,
        updatedAt: sql`NOW()`,
      })
      .where(eq(reports.id, report.id))
      .returning();

    if (input.authorities) {
      await tx
        .delete(reportAuthorities)
        .where(eq(reportAuthorities.reportId, report.id));

      for (const auth of input.authorities) {
        const trimmedName = auth.name.trim();
        if (!trimmedName) continue;
        const { authorityId } = await upsertAuthorityAndProvisionUser(
          tx,
          trimmedName,
          regencyId,
        );
        await tx
          .insert(reportAuthorities)
          .values({
            id: newUuidV7(),
            reportId: report.id,
            authorityId,
            responsibilityScore: auth.score,
            llmConfidence: auth.confidence,
            osintDetectedResponse: null,
            osintResponseSources: [],
          })
          .onConflictDoNothing({
            target: [reportAuthorities.reportId, reportAuthorities.authorityId],
          });
      }
    }

    return updated;
  });
}

export async function decideReportAsVerifier(
  db: Database,
  reportIdOrPublicId: string,
  decision: 'approve' | 'hold' | 'reject',
  reason: string,
  actor: VerifierActor,
) {
  return db.transaction(async (tx) => {
    const [report] = await tx
      .select()
      .from(reports)
      .where(
        isUuid(reportIdOrPublicId)
          ? eq(reports.id, reportIdOrPublicId)
          : eq(reports.publicId, reportIdOrPublicId),
      )
      .limit(1);

    if (!report) {
      throw new ServiceError(404, 'REPORT_NOT_FOUND', 'Laporan tidak ditemukan');
    }

    const now = new Date();
    const publishingDecision =
      decision === 'approve'
        ? 'auto_publish'
        : decision === 'hold'
          ? 'needs_more_evidence'
          : 'reject';

    const action =
      decision === 'approve'
        ? 'VERIFIER_APPROVE'
        : decision === 'hold'
          ? 'VERIFIER_HOLD'
          : 'VERIFIER_REJECT';

    const publishedAt =
      decision === 'approve' ? report.publishedAt ?? now : report.publishedAt;
    const slaDeadlineAt =
      decision === 'approve'
        ? report.slaDeadlineAt ??
          new Date(now.getTime() + report.slaHoursLimit * 3600 * 1000)
        : report.slaDeadlineAt;

    const [updated] = await tx
      .update(reports)
      .set({
        publishingDecision,
        decisionReason: reason,
        publishedAt,
        slaDeadlineAt,
        updatedAt: sql`NOW()`,
      })
      .where(eq(reports.id, report.id))
      .returning();

    await tx.insert(auditLogs).values({
      id: newUuidV7(),
      actorRole: 'VERIFIER',
      actorUserId: actor.id,
      actorLabel: actor.displayLabel,
      action,
      reportId: report.id,
      regencyId: report.regencyId,
      reason,
      metadataJsonb: {
        previous_decision: report.publishingDecision,
        new_decision: publishingDecision,
      },
      internalOnly: decision === 'reject',
    });

    return updated;
  });
}

export async function decideContributionAsVerifier(
  db: Database,
  contributionId: string,
  decision: 'approve' | 'reject',
  reason: string,
  actor: VerifierActor,
) {
  return db.transaction(async (tx) => {
    const [contrib] = await tx
      .select()
      .from(citizenContributions)
      .where(eq(citizenContributions.id, contributionId))
      .limit(1);

    if (!contrib) {
      throw new ServiceError(
        404,
        'CONTRIBUTION_NOT_FOUND',
        'Kontribusi warga tidak ditemukan',
      );
    }

    if (contrib.status !== 'pending') {
      throw new ServiceError(
        409,
        'CONTRIBUTION_ALREADY_REVIEWED',
        'Kontribusi ini sudah ditinjau sebelumnya',
      );
    }

    const [report] = await tx
      .select()
      .from(reports)
      .where(eq(reports.id, contrib.reportId))
      .limit(1);

    if (!report) {
      throw new ServiceError(404, 'REPORT_NOT_FOUND', 'Laporan terkait tidak ditemukan');
    }

    const newStatus = decision === 'approve' ? 'approved' : 'rejected';
    const [updatedContrib] = await tx
      .update(citizenContributions)
      .set({
        status: newStatus,
        reviewedByUserId: actor.id,
        reviewedAt: sql`NOW()`,
        reviewerReason: reason,
      })
      .where(eq(citizenContributions.id, contrib.id))
      .returning();

    if (decision === 'approve') {
      if (contrib.attachmentBob) {
        const [maxRow] = await tx
          .select({
            maxOrder: sql<number>`COALESCE(MAX(${reportFrames.frameOrder}), -1)`,
          })
          .from(reportFrames)
          .where(eq(reportFrames.reportId, report.id));

        await tx.insert(reportFrames).values({
          id: newUuidV7(),
          reportId: report.id,
          rawIntakeId: null,
          frameOrder: Number(maxRow?.maxOrder ?? -1) + 1,
          frameBob: contrib.attachmentBob,
          isThumbnail: false,
          isPiiBlurred: false,
          ocrContext: null,
        });
      }

      if (contrib.type === 'dispute') {
        const now = new Date();
        const newDeadline = new Date(now.getTime() + 24 * 3600 * 1000);

        await tx
          .update(reports)
          .set({
            slaStatus: 'disputed',
            slaDeadlineAt: newDeadline,
            resolvedAt: null,
            updatedAt: sql`NOW()`,
          })
          .where(eq(reports.id, report.id));

        const assignedAuthorities = await tx
          .select({ authorityId: reportAuthorities.authorityId })
          .from(reportAuthorities)
          .where(eq(reportAuthorities.reportId, report.id));

        if (assignedAuthorities.length > 0) {
          for (const auth of assignedAuthorities) {
            await tx.insert(slaEscalations).values({
              id: newUuidV7(),
              reportId: report.id,
              authorityId: auth.authorityId,
              reason: 'citizen_dispute_reopen',
              escalationLevel: 1,
              previousDeadlineAt: report.slaDeadlineAt,
              newDeadlineAt: newDeadline,
              notifiedTarget: 'Kepala OPD / Verifikator',
            });
          }
        } else {
          await tx.insert(slaEscalations).values({
            id: newUuidV7(),
            reportId: report.id,
            authorityId: null,
            reason: 'citizen_dispute_reopen',
            escalationLevel: 1,
            previousDeadlineAt: report.slaDeadlineAt,
            newDeadlineAt: newDeadline,
            notifiedTarget: 'Kepala OPD / Verifikator',
          });
        }

        await tx.insert(auditLogs).values({
          id: newUuidV7(),
          actorRole: 'VERIFIER',
          actorUserId: actor.id,
          actorLabel: actor.displayLabel,
          action: 'SLA_REOPENED_DISPUTE',
          reportId: report.id,
          regencyId: report.regencyId,
          reason,
          metadataJsonb: {
            contribution_id: contrib.id,
            new_deadline_at: newDeadline.toISOString(),
          },
          internalOnly: false,
        });
      } else {
        await tx.insert(auditLogs).values({
          id: newUuidV7(),
          actorRole: 'VERIFIER',
          actorUserId: actor.id,
          actorLabel: actor.displayLabel,
          action: 'CONTRIBUTION_APPROVED',
          reportId: report.id,
          regencyId: report.regencyId,
          reason,
          metadataJsonb: {
            contribution_id: contrib.id,
            contribution_type: contrib.type,
          },
          internalOnly: false,
        });
      }
    } else {
      await tx.insert(auditLogs).values({
        id: newUuidV7(),
        actorRole: 'VERIFIER',
        actorUserId: actor.id,
        actorLabel: actor.displayLabel,
        action: 'CONTRIBUTION_REJECTED',
        reportId: report.id,
        regencyId: report.regencyId,
        reason,
        metadataJsonb: {
          contribution_id: contrib.id,
          contribution_type: contrib.type,
        },
        internalOnly: true,
      });
    }

    return updatedContrib;
  });
}
