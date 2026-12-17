import { and, asc, desc, eq, gte, ilike, inArray, ne, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { env } from '../config/env.js';
import { db } from '../db/client.js';
import {
  auditLogs,
  authorities,
  citizenContributions,
  kecamatans,
  officialResponses,
  provinces,
  regencies,
  reportAuthorities,
  reportCategories,
  reportFrames,
  reports,
  reportSources,
  vAuthorityScorecard,
} from '../db/schema/index.js';
import { newUuidV7 } from '../lib/ids.js';
import { resolveBobUrl, saveUploadedFile } from '../lib/media.js';
import { CitizenContributionRequestSchema } from '../lib/schemas.js';
import { formatRegencyDisplayName } from '../lib/slugs.js';

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

async function parseContributionBody(c: Context) {
  const contentType = c.req.header('content-type') ?? '';
  if (contentType.includes('multipart/form-data')) {
    const form = await c.req.formData();
    const fileEntry = form.get('attachment') ?? form.get('file');
    let attachmentBob: string | null = null;
    let attachmentLabel: string | null = null;

    if (fileEntry && typeof fileEntry !== 'string') {
      const saved = await saveUploadedFile(fileEntry, 'contributions');
      attachmentBob = saved.key;
      attachmentLabel = saved.originalName;
    }

    return CitizenContributionRequestSchema.parse({
      jalan_landmark: form.get('jalan_landmark')?.toString() || null,
      observed_date: form.get('observed_date')?.toString() || null,
      note: form.get('note')?.toString() ?? '',
      attachment_bob:
        attachmentBob ?? (form.get('attachment_bob')?.toString() || null),
      attachment_label:
        attachmentLabel ?? (form.get('attachment_label')?.toString() || null),
    });
  }

  const body = await c.req.json();
  return CitizenContributionRequestSchema.parse(body);
}

async function hydratePublicReports(
  reportRows: Array<typeof reports.$inferSelect>,
) {
  if (reportRows.length === 0) return [];
  const reportIds = reportRows.map((r) => r.id);
  const regencyIds = Array.from(
    new Set(reportRows.map((r) => r.regencyId).filter((x): x is string => !!x)),
  );
  const kecamatanIds = Array.from(
    new Set(
      reportRows.map((r) => r.kecamatanId).filter((x): x is string => !!x),
    ),
  );
  const provinceIds = Array.from(
    new Set(
      reportRows.map((r) => r.provinceId).filter((x): x is string => !!x),
    ),
  );

  const [
    provRows,
    regRows,
    kecRows,
    catRows,
    authRows,
    srcRows,
    frameRows,
    respRows,
  ] = await Promise.all([
    provinceIds.length > 0
      ? db.select().from(provinces).where(inArray(provinces.id, provinceIds))
      : Promise.resolve([]),
    regencyIds.length > 0
      ? db.select().from(regencies).where(inArray(regencies.id, regencyIds))
      : Promise.resolve([]),
    kecamatanIds.length > 0
      ? db.select().from(kecamatans).where(inArray(kecamatans.id, kecamatanIds))
      : Promise.resolve([]),
    db
      .select()
      .from(reportCategories)
      .where(inArray(reportCategories.reportId, reportIds)),
    db
      .select({
        reportId: reportAuthorities.reportId,
        authorityId: authorities.id,
        slug: authorities.slug,
        name: authorities.name,
        authorityType: authorities.authorityType,
        responsibilityScore: reportAuthorities.responsibilityScore,
        osintDetectedResponse: reportAuthorities.osintDetectedResponse,
        osintResponseSources: reportAuthorities.osintResponseSources,
      })
      .from(reportAuthorities)
      .innerJoin(authorities, eq(authorities.id, reportAuthorities.authorityId))
      .where(inArray(reportAuthorities.reportId, reportIds)),
    db
      .select()
      .from(reportSources)
      .where(inArray(reportSources.reportId, reportIds)),
    // STRICT PII BOUNDARY: explicitly omit ocrContext
    db
      .select({
        id: reportFrames.id,
        reportId: reportFrames.reportId,
        frameOrder: reportFrames.frameOrder,
        frameBob: reportFrames.frameBob,
        isThumbnail: reportFrames.isThumbnail,
        isPiiBlurred: reportFrames.isPiiBlurred,
      })
      .from(reportFrames)
      .where(inArray(reportFrames.reportId, reportIds))
      .orderBy(asc(reportFrames.frameOrder)),
    db
      .select({
        id: officialResponses.id,
        reportId: officialResponses.reportId,
        authorityId: officialResponses.authorityId,
        authorityName: authorities.name,
        authoritySlug: authorities.slug,
        message: officialResponses.message,
        auditStatus: officialResponses.auditStatus,
        auditIsSubstantive: officialResponses.auditIsSubstantive,
        auditLabel: officialResponses.auditLabel,
        auditMissingElements: officialResponses.auditMissingElements,
        auditExplanation: officialResponses.auditExplanation,
        proofOfActionNote: officialResponses.proofOfActionNote,
        proofOfActionMediaBob: officialResponses.proofOfActionMediaBob,
        proceduralStatus: officialResponses.proceduralStatus,
        registrationNumber: officialResponses.registrationNumber,
        isResolution: officialResponses.isResolution,
        createdAt: officialResponses.createdAt,
      })
      .from(officialResponses)
      .innerJoin(authorities, eq(authorities.id, officialResponses.authorityId))
      .where(inArray(officialResponses.reportId, reportIds))
      .orderBy(asc(officialResponses.createdAt)),
  ]);

  const provMap = new Map(provRows.map((p) => [p.id, p]));
  const regMap = new Map(regRows.map((r) => [r.id, r]));
  const kecMap = new Map(kecRows.map((k) => [k.id, k]));

  return reportRows.map((r) => {
    const prov = r.provinceId ? provMap.get(r.provinceId) : null;
    const reg = r.regencyId ? regMap.get(r.regencyId) : null;
    const kec = r.kecamatanId ? kecMap.get(r.kecamatanId) : null;

    const cats = catRows
      .filter((c) => c.reportId === r.id)
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
      .map((c) => c.category);

    const auths = authRows
      .filter((a) => a.reportId === r.id)
      .map((a) => ({
        id: a.authorityId,
        slug: a.slug,
        name: a.name,
        authority_type: a.authorityType,
        responsibility_score: a.responsibilityScore,
        osint_detected_response: a.osintDetectedResponse,
        osint_response_sources: a.osintResponseSources,
      }));

    const srcs = srcRows
      .filter((s) => s.reportId === r.id)
      .map((s) => s.sourceRef);

    const frames = frameRows
      .filter((f) => f.reportId === r.id)
      .map((f) => ({
        id: f.id,
        frame_order: f.frameOrder,
        frame_bob: f.frameBob,
        url: resolveBobUrl(f.frameBob, {
          hfRepo: env.HF_REPO,
          apiBaseUrl: env.CORE_API_BASE_URL,
        }),
        is_thumbnail: f.isThumbnail,
        is_pii_blurred: f.isPiiBlurred,
      }));

    const responses = respRows
      .filter((resp) => resp.reportId === r.id)
      .map((resp) => ({
        id: resp.id,
        authority_id: resp.authorityId,
        authority_slug: resp.authoritySlug,
        authority_name: resp.authorityName,
        message: resp.message,
        audit_status: resp.auditStatus,
        audit_is_substantive: resp.auditIsSubstantive,
        audit_label: resp.auditLabel,
        audit_missing_elements: resp.auditMissingElements,
        audit_explanation: resp.auditExplanation,
        proof_of_action_note: resp.proofOfActionNote,
        proof_of_action_media_url: resolveBobUrl(resp.proofOfActionMediaBob, {
          hfRepo: env.HF_REPO,
          apiBaseUrl: env.CORE_API_BASE_URL,
        }),
        procedural_status: resp.proceduralStatus,
        registration_number: resp.registrationNumber,
        is_resolution: resp.isResolution,
        created_at: resp.createdAt.toISOString(),
      }));

    return {
      id: r.id,
      report_id: r.publicId,
      public_id: r.publicId,
      location: {
        provinsi: prov?.name ?? '',
        regency: reg?.name ?? '',
        regency_display: reg
          ? formatRegencyDisplayName(reg.name, reg.regencyType)
          : '',
        regency_slug: reg?.slug ?? null,
        type: reg?.regencyType ?? null,
        kecamatan: kec?.name ?? '',
        kecamatan_slug: kec?.slug ?? null,
        jalan: r.jalan,
      },
      incident_date: r.incidentDate,
      context: r.context,
      categories: cats,
      confidence: r.confidence,
      sensitivity_tier: r.sensitivityTier,
      priority_score: Number(r.priorityScore),
      urgency_impact: r.urgencyImpact != null ? Number(r.urgencyImpact) : null,
      evidence_completeness:
        r.evidenceCompleteness != null ? Number(r.evidenceCompleteness) : null,
      clustered_post_count: r.clusteredPostCount,
      publishing_decision: r.publishingDecision,
      decision_reason: r.decisionReason,
      published_at: r.publishedAt?.toISOString() ?? null,
      primary_source_platform: r.primarySourcePlatform,
      sla_status: r.slaStatus,
      sla_hours_limit: r.slaHoursLimit,
      sla_deadline_at: r.slaDeadlineAt?.toISOString() ?? null,
      sla_escalated_at: r.slaEscalatedAt?.toISOString() ?? null,
      resolved_at: r.resolvedAt?.toISOString() ?? null,
      missing_evidence_hints: r.missingEvidenceHints,
      osint: {
        executed_at: r.osintExecutedAt.toISOString(),
        images_inspected: r.osintImagesInspected,
      },
      authorities: auths,
      sources: srcs,
      frames,
      frame_media_urls: frames.map((f) => f.url).filter((u): u is string => !!u),
      official_responses: responses,
      created_at: r.createdAt.toISOString(),
    };
  });
}

export const publicRoutes = new Hono()
  .get('/overview', async (c) => {
    const [counts] = await db
      .select({
        publishedTotal: sql<number>`COUNT(*) FILTER (WHERE ${reports.publishingDecision} = 'auto_publish')::int`,
        needsEvidenceTotal: sql<number>`COUNT(*) FILTER (WHERE ${reports.publishingDecision} = 'needs_more_evidence')::int`,
        overdueTotal: sql<number>`COUNT(*) FILTER (WHERE ${reports.publishingDecision} = 'auto_publish' AND ${reports.slaStatus} = 'overdue')::int`,
        resolvedTotal: sql<number>`COUNT(*) FILTER (WHERE ${reports.publishingDecision} = 'auto_publish' AND ${reports.slaStatus} = 'resolved')::int`,
      })
      .from(reports);

    const topReports = await db
      .select()
      .from(reports)
      .where(eq(reports.publishingDecision, 'auto_publish'))
      .orderBy(desc(reports.priorityScore), desc(reports.publishedAt))
      .limit(10);

    const hydratedTop = await hydratePublicReports(topReports);
    return c.json({
      stats: counts ?? {
        publishedTotal: 0,
        needsEvidenceTotal: 0,
        overdueTotal: 0,
        resolvedTotal: 0,
      },
      top_reports: hydratedTop,
    });
  })
  .get('/regencies', async (c) => {
    const rows = await db
      .select({
        id: regencies.id,
        slug: regencies.slug,
        name: regencies.name,
        regencyType: regencies.regencyType,
        isPilot: regencies.isPilot,
        provinceName: provinces.name,
        publishedCount: sql<number>`COUNT(${reports.id}) FILTER (WHERE ${reports.publishingDecision} = 'auto_publish')::int`,
      })
      .from(regencies)
      .leftJoin(provinces, eq(provinces.id, regencies.provinceId))
      .leftJoin(reports, eq(reports.regencyId, regencies.id))
      .groupBy(regencies.id, provinces.name)
      .orderBy(desc(regencies.isPilot), asc(regencies.name));

    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        display_name: formatRegencyDisplayName(r.name, r.regencyType),
        regency_type: r.regencyType,
        is_pilot: r.isPilot,
        province: r.provinceName ?? '',
        published_count: r.publishedCount,
      })),
    });
  })
  .get('/regencies/:regency', async (c) => {
    const regSlug = c.req.param('regency');
    const [reg] = await db
      .select()
      .from(regencies)
      .where(eq(regencies.slug, regSlug))
      .limit(1);

    if (!reg) {
      return c.json(
        { error: { code: 'REGENCY_NOT_FOUND', message: 'Wilayah tidak ditemukan' } },
        404,
      );
    }

    const kecs = await db
      .select()
      .from(kecamatans)
      .where(eq(kecamatans.regencyId, reg.id))
      .orderBy(asc(kecamatans.name));

    return c.json({
      regency: {
        id: reg.id,
        slug: reg.slug,
        name: reg.name,
        display_name: formatRegencyDisplayName(reg.name, reg.regencyType),
        regency_type: reg.regencyType,
        is_pilot: reg.isPilot,
      },
      kecamatans: kecs.map((k) => ({ id: k.id, slug: k.slug, name: k.name })),
    });
  })
  .get('/regencies/:regency/kecamatan', async (c) => {
    const regSlug = c.req.param('regency');
    const [reg] = await db
      .select({ id: regencies.id })
      .from(regencies)
      .where(eq(regencies.slug, regSlug))
      .limit(1);

    if (!reg) {
      return c.json(
        { error: { code: 'REGENCY_NOT_FOUND', message: 'Wilayah tidak ditemukan' } },
        404,
      );
    }

    const rows = await db
      .select({
        id: kecamatans.id,
        slug: kecamatans.slug,
        name: kecamatans.name,
        publishedCount: sql<number>`COUNT(${reports.id}) FILTER (WHERE ${reports.publishingDecision} = 'auto_publish')::int`,
      })
      .from(kecamatans)
      .leftJoin(reports, eq(reports.kecamatanId, kecamatans.id))
      .where(eq(kecamatans.regencyId, reg.id))
      .groupBy(kecamatans.id)
      .orderBy(asc(kecamatans.name));

    return c.json({ items: rows });
  })
  .get('/regencies/:regency/kecamatan/:kec', async (c) => {
    const regSlug = c.req.param('regency');
    const kecSlug = c.req.param('kec');

    const [reg] = await db
      .select()
      .from(regencies)
      .where(eq(regencies.slug, regSlug))
      .limit(1);
    if (!reg) {
      return c.json(
        { error: { code: 'REGENCY_NOT_FOUND', message: 'Wilayah tidak ditemukan' } },
        404,
      );
    }

    const [kec] = await db
      .select()
      .from(kecamatans)
      .where(and(eq(kecamatans.regencyId, reg.id), eq(kecamatans.slug, kecSlug)))
      .limit(1);
    if (!kec) {
      return c.json(
        { error: { code: 'KECAMATAN_NOT_FOUND', message: 'Kecamatan tidak ditemukan' } },
        404,
      );
    }

    const repRows = await db
      .select()
      .from(reports)
      .where(
        and(
          eq(reports.publishingDecision, 'auto_publish'),
          eq(reports.regencyId, reg.id),
          eq(reports.kecamatanId, kec.id),
        ),
      )
      .orderBy(desc(reports.priorityScore), desc(reports.publishedAt));

    return c.json({
      regency: {
        slug: reg.slug,
        name: reg.name,
        display_name: formatRegencyDisplayName(reg.name, reg.regencyType),
      },
      kecamatan: { id: kec.id, slug: kec.slug, name: kec.name },
      reports: await hydratePublicReports(repRows),
    });
  })
  .get('/reports', async (c) => {
    const regencySlug = c.req.query('regency');
    const kecamatanSlug = c.req.query('kecamatan');
    const jalan = c.req.query('jalan');
    const authoritySlug = c.req.query('authority');
    const limitParam = Number.parseInt(c.req.query('limit') ?? '50', 10);
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 1), 100)
      : 50;

    const conditions = [eq(reports.publishingDecision, 'auto_publish')];

    if (authoritySlug) {
      const [auth] = await db
        .select({ id: authorities.id })
        .from(authorities)
        .where(eq(authorities.slug, authoritySlug))
        .limit(1);
      if (!auth) return c.json({ items: [], total: 0 });
      const linked = await db
        .select({ reportId: reportAuthorities.reportId })
        .from(reportAuthorities)
        .where(eq(reportAuthorities.authorityId, auth.id));
      if (linked.length === 0) return c.json({ items: [], total: 0 });
      conditions.push(
        inArray(
          reports.id,
          linked.map((l) => l.reportId),
        ),
      );
    }

    if (regencySlug) {
      const [reg] = await db
        .select({ id: regencies.id })
        .from(regencies)
        .where(eq(regencies.slug, regencySlug))
        .limit(1);
      if (!reg) return c.json({ items: [], total: 0 });
      conditions.push(eq(reports.regencyId, reg.id));

      if (kecamatanSlug) {
        const [kec] = await db
          .select({ id: kecamatans.id })
          .from(kecamatans)
          .where(
            and(
              eq(kecamatans.regencyId, reg.id),
              eq(kecamatans.slug, kecamatanSlug),
            ),
          )
          .limit(1);
        if (!kec) return c.json({ items: [], total: 0 });
        conditions.push(eq(reports.kecamatanId, kec.id));
      }
    }

    if (jalan) {
      conditions.push(ilike(reports.jalan, `%${jalan}%`));
    }

    const rows = await db
      .select()
      .from(reports)
      .where(and(...conditions))
      .orderBy(desc(reports.priorityScore), desc(reports.publishedAt))
      .limit(limit);

    const items = await hydratePublicReports(rows);
    return c.json({ items, total: items.length });
  })
  .get('/reports/:id', async (c) => {
    const idParam = c.req.param('id');
    const [row] = await db
      .select()
      .from(reports)
      .where(
        and(
          isUuid(idParam)
            ? eq(reports.id, idParam)
            : eq(reports.publicId, idParam),
          eq(reports.publishingDecision, 'auto_publish'),
        ),
      )
      .limit(1);

    if (!row) {
      return c.json(
        { error: { code: 'REPORT_NOT_FOUND', message: 'Laporan tidak ditemukan' } },
        404,
      );
    }

    const [hydrated] = await hydratePublicReports([row]);
    return c.json({ report: hydrated });
  })
  .get('/reports/:id/timeline', async (c) => {
    const idParam = c.req.param('id');
    const [row] = await db
      .select({ id: reports.id, publicId: reports.publicId })
      .from(reports)
      .where(
        isUuid(idParam) ? eq(reports.id, idParam) : eq(reports.publicId, idParam),
      )
      .limit(1);

    if (!row) {
      return c.json(
        { error: { code: 'REPORT_NOT_FOUND', message: 'Laporan tidak ditemukan' } },
        404,
      );
    }

    const logs = await db
      .select()
      .from(auditLogs)
      .where(
        and(eq(auditLogs.reportId, row.id), eq(auditLogs.internalOnly, false)),
      )
      .orderBy(asc(auditLogs.occurredAt));

    return c.json({
      report_id: row.publicId,
      events: logs.map((l) => ({
        id: l.id,
        occurred_at: l.occurredAt.toISOString(),
        actor_role: l.actorRole,
        actor_label: l.actorLabel,
        action: l.action,
        reason: l.reason,
        metadata: l.metadataJsonb,
      })),
    });
  })
  .post('/reports/:id/evidence', async (c) => {
    const idParam = c.req.param('id');
    const [row] = await db
      .select({ id: reports.id })
      .from(reports)
      .where(
        isUuid(idParam) ? eq(reports.id, idParam) : eq(reports.publicId, idParam),
      )
      .limit(1);

    if (!row) {
      return c.json(
        { error: { code: 'REPORT_NOT_FOUND', message: 'Laporan tidak ditemukan' } },
        404,
      );
    }

    const parsed = await parseContributionBody(c);
    const [created] = await db
      .insert(citizenContributions)
      .values({
        id: newUuidV7(),
        reportId: row.id,
        type: 'evidence',
        status: 'pending',
        jalanLandmark: parsed.jalan_landmark ?? null,
        observedDate: parsed.observed_date ?? null,
        note: parsed.note,
        attachmentBob: parsed.attachment_bob ?? null,
        attachmentLabel: parsed.attachment_label ?? null,
      })
      .returning();

    return c.json({ contribution: created }, 201);
  })
  .post('/reports/:id/dispute', async (c) => {
    const idParam = c.req.param('id');
    const [row] = await db
      .select({ id: reports.id })
      .from(reports)
      .where(
        isUuid(idParam) ? eq(reports.id, idParam) : eq(reports.publicId, idParam),
      )
      .limit(1);

    if (!row) {
      return c.json(
        { error: { code: 'REPORT_NOT_FOUND', message: 'Laporan tidak ditemukan' } },
        404,
      );
    }

    const parsed = await parseContributionBody(c);
    const [created] = await db
      .insert(citizenContributions)
      .values({
        id: newUuidV7(),
        reportId: row.id,
        type: 'dispute',
        status: 'pending',
        jalanLandmark: parsed.jalan_landmark ?? null,
        observedDate: parsed.observed_date ?? null,
        note: parsed.note,
        attachmentBob: parsed.attachment_bob ?? null,
        attachmentLabel: parsed.attachment_label ?? null,
      })
      .returning();

    return c.json({ contribution: created }, 201);
  })
  .get('/needs-evidence', async (c) => {
    const regencySlug = c.req.query('regency');
    const conditions = [eq(reports.publishingDecision, 'needs_more_evidence')];

    if (regencySlug) {
      const [reg] = await db
        .select({ id: regencies.id })
        .from(regencies)
        .where(eq(regencies.slug, regencySlug))
        .limit(1);
      if (!reg) return c.json({ items: [], total: 0 });
      conditions.push(eq(reports.regencyId, reg.id));
    }

    const rows = await db
      .select()
      .from(reports)
      .where(and(...conditions))
      .orderBy(desc(reports.createdAt))
      .limit(50);

    const items = await hydratePublicReports(rows);
    return c.json({ items, total: items.length });
  })
  .get('/needs-evidence/:item_id', async (c) => {
    const itemId = c.req.param('item_id');
    const [row] = await db
      .select()
      .from(reports)
      .where(
        and(
          isUuid(itemId) ? eq(reports.id, itemId) : eq(reports.publicId, itemId),
          eq(reports.publishingDecision, 'needs_more_evidence'),
        ),
      )
      .limit(1);

    if (!row) {
      return c.json(
        { error: { code: 'ITEM_NOT_FOUND', message: 'Laporan tidak ditemukan' } },
        404,
      );
    }

    const [hydrated] = await hydratePublicReports([row]);
    return c.json({ item: hydrated });
  })
  .post('/needs-evidence/:item_id/contribute', async (c) => {
    const itemId = c.req.param('item_id');
    const [row] = await db
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          isUuid(itemId) ? eq(reports.id, itemId) : eq(reports.publicId, itemId),
          eq(reports.publishingDecision, 'needs_more_evidence'),
        ),
      )
      .limit(1);

    if (!row) {
      return c.json(
        { error: { code: 'ITEM_NOT_FOUND', message: 'Laporan tidak ditemukan' } },
        404,
      );
    }

    const parsed = await parseContributionBody(c);
    const [created] = await db
      .insert(citizenContributions)
      .values({
        id: newUuidV7(),
        reportId: row.id,
        type: 'needs_evidence_contribute',
        status: 'pending',
        jalanLandmark: parsed.jalan_landmark ?? null,
        observedDate: parsed.observed_date ?? null,
        note: parsed.note,
        attachmentBob: parsed.attachment_bob ?? null,
        attachmentLabel: parsed.attachment_label ?? null,
      })
      .returning();

    return c.json({ contribution: created }, 201);
  })
  .get('/scorecard/authorities', async (c) => {
    const regencySlug = c.req.query('regency');
    const rows = regencySlug
      ? await db
          .select()
          .from(vAuthorityScorecard)
          .where(sql`${regencySlug} = ANY(${vAuthorityScorecard.regencySlugs})`)
          .orderBy(desc(vAuthorityScorecard.totalCases))
      : await db
          .select()
          .from(vAuthorityScorecard)
          .orderBy(desc(vAuthorityScorecard.totalCases));

    return c.json({
      items: rows.map((r) => ({
        authority_id: r.authorityId,
        authority_slug: r.authoritySlug,
        authority_name: r.authorityName,
        authority_type: r.authorityType,
        regency_slugs: r.regencySlugs,
        regency_names: r.regencyNames,
        total_cases: r.totalCases,
        substantive_count: r.substantiveCount,
        normative_count: r.normativeCount,
        overdue_count: r.overdueCount,
        resolved_count: r.resolvedCount,
        disputed_count: r.disputedCount,
        substantive_rate: Number(r.substantiveRate),
        median_response_hours:
          r.medianResponseHours != null ? Number(r.medianResponseHours) : null,
      })),
    });
  })
  .get('/scorecard/authorities/:slug', async (c) => {
    const slug = c.req.param('slug');
    const [row] = await db
      .select()
      .from(vAuthorityScorecard)
      .where(eq(vAuthorityScorecard.authoritySlug, slug))
      .limit(1);

    if (!row) {
      return c.json(
        { error: { code: 'AUTHORITY_NOT_FOUND', message: 'Instansi tidak ditemukan' } },
        404,
      );
    }

    return c.json({
      authority: {
        authority_id: row.authorityId,
        authority_slug: row.authoritySlug,
        authority_name: row.authorityName,
        authority_type: row.authorityType,
        regency_slugs: row.regencySlugs,
        regency_names: row.regencyNames,
        total_cases: row.totalCases,
        substantive_count: row.substantiveCount,
        normative_count: row.normativeCount,
        overdue_count: row.overdueCount,
        resolved_count: row.resolvedCount,
        disputed_count: row.disputedCount,
        substantive_rate: Number(row.substantiveRate),
        median_response_hours:
          row.medianResponseHours != null ? Number(row.medianResponseHours) : null,
      },
    });
  })
  .get('/audit-log', async (c) => {
    const regencySlug = c.req.query('regency');
    const sinceParam = c.req.query('since');
    const afterIdParam = c.req.query('after_id');
    const limitParam = Number.parseInt(c.req.query('limit') ?? '50', 10);
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 1), 200)
      : 50;

    const conditions = [eq(auditLogs.internalOnly, false)];
    if (sinceParam) {
      const sinceDate = new Date(sinceParam);
      if (Number.isNaN(sinceDate.getTime())) {
        return c.json(
          { error: { code: 'INVALID_QUERY', message: 'Parameter since tidak valid' } },
          400,
        );
      }
      conditions.push(gte(auditLogs.occurredAt, sinceDate));
    }
    if (afterIdParam) {
      if (!isUuid(afterIdParam)) {
        return c.json(
          { error: { code: 'INVALID_QUERY', message: 'Parameter after_id tidak valid' } },
          400,
        );
      }
      conditions.push(ne(auditLogs.id, afterIdParam));
    }
    if (regencySlug) {
      const [reg] = await db
        .select({ id: regencies.id })
        .from(regencies)
        .where(eq(regencies.slug, regencySlug))
        .limit(1);
      if (!reg) return c.json({ items: [], total: 0 });
      conditions.push(eq(auditLogs.regencyId, reg.id));
    }

    const rows = await db
      .select({
        log: auditLogs,
        reportPublicId: reports.publicId,
        regencySlug: regencies.slug,
        regencyName: regencies.name,
        regencyType: regencies.regencyType,
      })
      .from(auditLogs)
      .leftJoin(reports, eq(reports.id, auditLogs.reportId))
      .leftJoin(regencies, eq(regencies.id, auditLogs.regencyId))
      .where(and(...conditions))
      .orderBy(desc(auditLogs.occurredAt), desc(auditLogs.id))
      .limit(limit);

    return c.json({
      items: rows.map((row) => ({
        id: row.log.id,
        occurred_at: row.log.occurredAt.toISOString(),
        actor_role: row.log.actorRole,
        actor_label: row.log.actorLabel,
        action: row.log.action,
        report_id: row.log.reportId,
        report_public_id: row.reportPublicId ?? null,
        regency_id: row.log.regencyId,
        regency_slug: row.regencySlug ?? null,
        regency_name:
          row.regencyName && row.regencyType
            ? formatRegencyDisplayName(row.regencyName, row.regencyType)
            : (row.regencyName ?? null),
        reason: row.log.reason,
        metadata: row.log.metadataJsonb,
      })),
      total: rows.length,
    });
  });
