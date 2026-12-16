import { eq, sql } from 'drizzle-orm';
import { env } from '../config/env.js';
import type { Database } from '../db/client.js';
import {
  auditLogs,
  authorities,
  authorityRegencies,
  kecamatans,
  provinces,
  regencies,
  reportAuthorities,
  reportCategories,
  reportFrames,
  reportRawIntakes,
  reports,
  reportSources,
  users,
} from '../db/schema/index.js';
import { generateRandomPassword, hashPassword } from '../lib/auth.js';
import { generatePublicReportId, newUuidV7 } from '../lib/ids.js';
import { CoreReportPayloadSchema, type CoreReportPayload } from '../lib/schemas.js';
import {
  buildAuthorityEmail,
  cleanRegencyName,
  inferAuthorityType,
  normalizeAuthoritySlug,
  normalizeKecamatanSlug,
  normalizeProvinceSlug,
  normalizeRegencySlug,
} from '../lib/slugs.js';

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type DbOrTx = Database | Tx;

export interface IngestReportResult {
  status: 'ingested' | 'duplicate';
  reportId: string;
  publicId?: string;
}

function parseIncidentDate(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function parseTimestamp(raw?: string | null): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function deriveMissingEvidenceHints(payload: CoreReportPayload): string[] {
  const hints: string[] = [];
  const loc = payload.validations.second.location;
  if (!loc.regency?.trim() || !loc.type) {
    hints.push('Nama Kota / Kabupaten');
  }
  if (!loc.kecamatan?.trim()) {
    hints.push('Nama Kecamatan');
  }
  if (!loc.jalan?.trim()) {
    hints.push('Nama Jalan / Patokan Lokasi');
  }
  if (!parseIncidentDate(payload.validations.second.date)) {
    hints.push('Tanggal Kejadian');
  }
  const frames = payload.post.data?.thumbnail_frames ?? [];
  if (frames.length === 0 && !payload.post.thumbnail_bob) {
    hints.push('Foto / Video Kondisi Lapangan');
  }
  return hints;
}

export async function upsertLocationHierarchy(
  tx: DbOrTx,
  location: {
    provinsi?: string | null;
    regency?: string | null;
    type?: 'KOTA' | 'KABUPATEN' | null;
    kecamatan?: string | null;
  },
): Promise<{
  provinceId: string | null;
  regencyId: string | null;
  kecamatanId: string | null;
}> {
  let provinceId: string | null = null;
  const rawProv = (location.provinsi ?? '').replace(/^provinsi\s+/i, '').trim();
  if (rawProv) {
    const provSlug = normalizeProvinceSlug(rawProv);
    const [prov] = await tx
      .insert(provinces)
      .values({
        id: newUuidV7(),
        slug: provSlug,
        name: rawProv,
      })
      .onConflictDoUpdate({
        target: provinces.slug,
        set: {
          name: sql`EXCLUDED.name`,
          updatedAt: sql`NOW()`,
        },
      })
      .returning({ id: provinces.id });
    provinceId = prov?.id ?? null;
  }

  let regencyId: string | null = null;
  const rawRegency = cleanRegencyName(location.regency ?? '');
  const regencyType = location.type ?? null;
  if (rawRegency && regencyType) {
    const regSlug = normalizeRegencySlug(rawRegency, regencyType);
    const [reg] = await tx
      .insert(regencies)
      .values({
        id: newUuidV7(),
        provinceId,
        regencyType,
        slug: regSlug,
        name: rawRegency,
      })
      .onConflictDoUpdate({
        target: regencies.slug,
        set: {
          name: sql`EXCLUDED.name`,
          provinceId: sql`COALESCE(EXCLUDED.province_id, ${regencies.provinceId})`,
          updatedAt: sql`NOW()`,
        },
      })
      .returning({ id: regencies.id });
    regencyId = reg?.id ?? null;
  }

  let kecamatanId: string | null = null;
  const rawKec = (location.kecamatan ?? '').replace(/^kecamatan\s+/i, '').trim();
  if (rawKec && regencyId) {
    const kecSlug = normalizeKecamatanSlug(rawKec);
    const [kec] = await tx
      .insert(kecamatans)
      .values({
        id: newUuidV7(),
        regencyId,
        slug: kecSlug,
        name: rawKec,
      })
      .onConflictDoUpdate({
        target: [kecamatans.regencyId, kecamatans.slug],
        set: {
          name: sql`EXCLUDED.name`,
          updatedAt: sql`NOW()`,
        },
      })
      .returning({ id: kecamatans.id });
    kecamatanId = kec?.id ?? null;
  }

  return { provinceId, regencyId, kecamatanId };
}

export async function upsertAuthorityAndProvisionUser(
  tx: DbOrTx,
  authorityName: string,
  regencyId: string | null,
): Promise<{ authorityId: string; isNew: boolean }> {
  const trimmedName = authorityName.trim();
  const authSlug = normalizeAuthoritySlug(trimmedName);
  const authType = inferAuthorityType(trimmedName);

  const [upserted] = await tx
    .insert(authorities)
    .values({
      id: newUuidV7(),
      slug: authSlug,
      name: trimmedName,
      authorityType: authType,
    })
    .onConflictDoUpdate({
      target: authorities.slug,
      set: {
        name: sql`EXCLUDED.name`,
        updatedAt: sql`NOW()`,
      },
    })
    .returning({
      id: authorities.id,
      isNew: sql<boolean>`(xmax = 0)`,
    });

  if (!upserted) {
    throw new Error(`Failed to upsert authority: ${trimmedName}`);
  }

  if (upserted.isNew) {
    const email = buildAuthorityEmail(trimmedName, env.APP_DOMAIN);
    const randomPasswordHash = await hashPassword(generateRandomPassword(24));
    await tx
      .insert(users)
      .values({
        id: newUuidV7(),
        email,
        passwordHash: randomPasswordHash,
        role: 'OPD_RESPONDER',
        displayLabel: `OPD · ${trimmedName}`,
        authorityId: upserted.id,
      })
      .onConflictDoNothing({ target: users.email });
  }

  if (regencyId) {
    await tx
      .insert(authorityRegencies)
      .values({
        authorityId: upserted.id,
        regencyId,
      })
      .onConflictDoNothing({
        target: [authorityRegencies.authorityId, authorityRegencies.regencyId],
      });
  }

  return { authorityId: upserted.id, isNew: upserted.isNew };
}

function mapDecisionToAuditAction(
  decision: CoreReportPayload['validations']['second']['publishing_decision'],
): 'AUTO_PUBLISH' | 'QUEUE_VERIFIER' | 'QUEUE_NEEDS_EVIDENCE' | 'REJECT' {
  switch (decision) {
    case 'auto_publish':
      return 'AUTO_PUBLISH';
    case 'human_verifier':
      return 'QUEUE_VERIFIER';
    case 'needs_more_evidence':
      return 'QUEUE_NEEDS_EVIDENCE';
    default:
      return 'REJECT';
  }
}

export async function ingestCoreReport(
  db: Database,
  rawPayload: unknown,
  options?: { publicId?: string },
): Promise<IngestReportResult> {
  const payload = CoreReportPayloadSchema.parse(rawPayload);
  const postUrl = payload.post.url;
  const second = payload.validations.second;
  const first = payload.validations.first ?? null;
  const osint = payload.osint ?? null;

  return db.transaction(async (tx) => {
    // Step 1: Idempotency check on post_url
    const existing = await tx
      .select({ id: reportRawIntakes.id, reportId: reportRawIntakes.reportId })
      .from(reportRawIntakes)
      .where(eq(reportRawIntakes.postUrl, postUrl))
      .limit(1);

    if (existing[0]) {
      return {
        status: 'duplicate',
        reportId: existing[0].reportId,
      };
    }

    // Step 2: Upsert location hierarchy
    const { provinceId, regencyId, kecamatanId } = await upsertLocationHierarchy(
      tx,
      second.location,
    );

    // Step 3: Insert canonical report
    const reportId = newUuidV7();
    const publicId = options?.publicId || generatePublicReportId();
    const priorityScore = second.priority_score ?? 0;
    const slaHoursLimit = priorityScore >= 0.8 ? 24 : 48;
    const isAutoPublish = second.publishing_decision === 'auto_publish';
    const now = new Date();
    const publishedAt = isAutoPublish ? now : null;
    const slaDeadlineAt = isAutoPublish
      ? new Date(now.getTime() + slaHoursLimit * 3600 * 1000)
      : null;

    const missingEvidenceHints =
      second.publishing_decision === 'needs_more_evidence'
        ? deriveMissingEvidenceHints(payload)
        : [];

    await tx.insert(reports).values({
      id: reportId,
      publicId,
      provinceId,
      regencyId,
      kecamatanId,
      jalan: second.location.jalan ?? '',
      incidentDate: parseIncidentDate(second.date),
      context: second.context,
      confidence: second.confidence,
      isRecentIncident: second.is_recent_incident,
      isGenuineComplaint: second.is_genuine_complaint,
      sensitivityTier: second.sensitivity_tier,
      priorityScore: priorityScore.toFixed(4),
      urgencyImpact:
        second.priority_breakdown?.urgency_impact != null
          ? second.priority_breakdown.urgency_impact.toFixed(4)
          : null,
      evidenceCompleteness:
        second.priority_breakdown?.evidence_completeness != null
          ? second.priority_breakdown.evidence_completeness.toFixed(4)
          : null,
      clusteredPostCount: 1,
      publishingDecision: second.publishing_decision,
      initialPublishingDecision: second.publishing_decision,
      decisionReason: second.decision_reason ?? '',
      publishedAt,
      primarySourcePlatform: second.source || payload.post.source || 'unknown',
      slaStatus: 'on_track',
      slaHoursLimit,
      slaDeadlineAt,
      missingEvidenceHints,
      osintModel: osint?.model ?? null,
      osintAgent: osint?.agent ?? null,
      decisionModel: osint?.decision_model ?? null,
      osintExecutedAt: parseTimestamp(osint?.executed_at) ?? now,
      osintDurationSeconds: (osint?.duration_seconds ?? 0).toFixed(3),
      osintImagesInspected: osint?.images_inspected ?? 0,
      osintCommentsInspected: osint?.comments_inspected ?? 0,
    });

    // Step 4: Insert categories
    for (let i = 0; i < second.category.length; i += 1) {
      const cat = second.category[i];
      if (!cat) continue;
      await tx
        .insert(reportCategories)
        .values({
          reportId,
          category: cat,
          isPrimary: i === 0,
        })
        .onConflictDoNothing({
          target: [reportCategories.reportId, reportCategories.category],
        });
    }

    // Step 5: Upsert authorities, auto-provision OPD_RESPONDER, link authority_regencies & report_authorities
    for (const auth of second.authorities) {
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
          reportId,
          authorityId,
          responsibilityScore: auth.score,
          llmConfidence: auth.confidence,
          osintDetectedResponse: auth.response ?? null,
          osintResponseSources: auth.source ?? [],
        })
        .onConflictDoNothing({
          target: [reportAuthorities.reportId, reportAuthorities.authorityId],
        });
    }

    // Step 6: Insert corroborating sources
    for (const sourceRef of second.sources) {
      const trimmed = sourceRef.trim();
      if (!trimmed) continue;
      await tx
        .insert(reportSources)
        .values({
          id: newUuidV7(),
          reportId,
          sourceRef: trimmed,
        })
        .onConflictDoNothing({
          target: [reportSources.reportId, reportSources.sourceRef],
        });
    }

    // Step 7: Insert strict PII-isolated raw intake
    const rawIntakeId = newUuidV7();
    const postData = payload.post.data;
    await tx.insert(reportRawIntakes).values({
      id: rawIntakeId,
      reportId,
      isPrimary: true,
      postUrl,
      sourcePlatform: payload.post.source,
      takenAt: parseTimestamp(payload.post.taken_at),
      caption: payload.post.caption ?? null,
      thumbnailBob: payload.post.thumbnail_bob ?? null,
      mediaType: postData?.media_type ?? null,
      title: postData?.title ?? null,
      durationSeconds:
        postData?.duration != null ? postData.duration.toFixed(2) : null,
      uploader: postData?.uploader ?? null,
      uploaderId:
        postData?.uploader_id != null ? String(postData.uploader_id) : null,
      channel: postData?.channel ?? null,
      commentsJsonb: postData?.comments ?? [],
      likeCount: postData?.like_count ?? null,
      commentCount: postData?.comment_count ?? null,
      followedTags: payload.post.followed_tags ?? [],
      lookedUp: payload.post.looked_up ?? false,
      rawMetadataJsonb: payload.post.metadata ?? null,
      firstValidationMatched: first?.matched ?? null,
      firstValidationReason: first?.reason ?? null,
      firstValidationEvaluatedCaption: first?.evaluated_caption ?? null,
      firstValidationEvaluatedThumbnail: first?.evaluated_thumbnail ?? null,
      firstValidationScoresJsonb: first?.scores ?? null,
    });

    // Step 8: Insert curated media frames + OCR transcripts
    const frames = postData?.thumbnail_frames ?? [];
    if (frames.length > 0) {
      for (let idx = 0; idx < frames.length; idx += 1) {
        const frame = frames[idx];
        if (!frame?.frame_bob) continue;
        await tx.insert(reportFrames).values({
          id: newUuidV7(),
          reportId,
          rawIntakeId,
          frameOrder: idx,
          frameBob: frame.frame_bob,
          isThumbnail:
            idx === 0 || frame.frame_bob === payload.post.thumbnail_bob,
          isPiiBlurred: false,
          ocrContext: frame.context ?? null,
        });
      }
    } else if (payload.post.thumbnail_bob) {
      await tx.insert(reportFrames).values({
        id: newUuidV7(),
        reportId,
        rawIntakeId,
        frameOrder: 0,
        frameBob: payload.post.thumbnail_bob,
        isThumbnail: true,
        isPiiBlurred: false,
        ocrContext: null,
      });
    }

    // Step 9: Append immutable SYSTEM_GATE audit log entry
    await tx.insert(auditLogs).values({
      id: newUuidV7(),
      actorRole: 'SYSTEM_GATE',
      actorLabel: 'Tiered Confidence Gate (Jev 1.14)',
      action: mapDecisionToAuditAction(second.publishing_decision),
      reportId,
      regencyId,
      reason: second.decision_reason || `Gate decision: ${second.publishing_decision}`,
      metadataJsonb: {
        publishing_decision: second.publishing_decision,
        sensitivity_tier: second.sensitivity_tier,
        priority_score: priorityScore,
      },
      internalOnly: second.publishing_decision === 'reject',
    });

    return {
      status: 'ingested',
      reportId,
      publicId,
    };
  });
}
