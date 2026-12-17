import { and, asc, desc, eq, gte, inArray, ne, type SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { env } from '../config/env.js';
import { db } from '../db/client.js';
import {
  auditLogs,
  authorities,
  citizenContributions,
  kecamatans,
  provinces,
  regencies,
  reportAuthorities,
  reportCategories,
  reportFrames,
  reportRawIntakes,
  reports,
} from '../db/schema/index.js';
import { resolveBobUrl } from '../lib/media.js';
import {
  VerifierContributionDecisionSchema,
  VerifierDecisionSchema,
  VerifierEditReportSchema,
} from '../lib/schemas.js';
import { formatRegencyDisplayName } from '../lib/slugs.js';
import { authMiddleware, requireRole, type AppEnv } from '../middleware/auth.js';
import {
  decideContributionAsVerifier,
  decideReportAsVerifier,
  editReportAsVerifier,
} from '../services/verifier.service.js';

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

async function enrichVerifierReports(
  reportRows: Array<typeof reports.$inferSelect>,
) {
  if (reportRows.length === 0) return [];

  const reportIds = reportRows.map((r) => r.id);
  const provinceIds = Array.from(
    new Set(
      reportRows.map((r) => r.provinceId).filter((x): x is string => !!x),
    ),
  );
  const regencyIds = Array.from(
    new Set(reportRows.map((r) => r.regencyId).filter((x): x is string => !!x)),
  );
  const kecamatanIds = Array.from(
    new Set(
      reportRows.map((r) => r.kecamatanId).filter((x): x is string => !!x),
    ),
  );

  const [provRows, regRows, kecRows, catRows, authRows] = await Promise.all([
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

    return {
      ...r,
      location: {
        provinsi: prov?.name ?? '',
        regency: reg?.name ?? '',
        regency_display: reg
          ? formatRegencyDisplayName(reg.name, reg.regencyType)
          : '',
        regency_slug: reg?.slug ?? null,
        type: reg?.regencyType ?? null,
        kecamatan: kec?.name ?? '',
        jalan: r.jalan,
      },
      categories: cats,
      authorities: auths,
    };
  });
}

export const verifierRoutes = new Hono<AppEnv>()
  .use('*', authMiddleware, requireRole('VERIFIER'))
  .get('/queue', async (c) => {
    const rows = await db
      .select()
      .from(reports)
      .where(eq(reports.publishingDecision, 'human_verifier'))
      .orderBy(desc(reports.priorityScore), asc(reports.createdAt))
      .limit(100);

    const items = await enrichVerifierReports(rows);
    return c.json({ items, total: items.length });
  })
  .get('/queue/:id', async (c) => {
    const idParam = c.req.param('id');
    const [report] = await db
      .select()
      .from(reports)
      .where(
        isUuid(idParam) ? eq(reports.id, idParam) : eq(reports.publicId, idParam),
      )
      .limit(1);

    if (!report) {
      return c.json(
        { error: { code: 'REPORT_NOT_FOUND', message: 'Laporan tidak ditemukan' } },
        404,
      );
    }

    const [[enrichedReport], rawIntakes, frames] = await Promise.all([
      enrichVerifierReports([report]),
      db
        .select()
        .from(reportRawIntakes)
        .where(eq(reportRawIntakes.reportId, report.id)),
      db
        .select()
        .from(reportFrames)
        .where(eq(reportFrames.reportId, report.id))
        .orderBy(asc(reportFrames.frameOrder)),
    ]);

    return c.json({
      report: enrichedReport,
      raw_intakes: rawIntakes,
      frames: frames.map((f) => ({
        ...f,
        url: resolveBobUrl(f.frameBob, {
          hfRepo: env.HF_REPO,
          apiBaseUrl: env.CORE_API_BASE_URL,
        }),
      })),
    });
  })
  .patch('/queue/:id', async (c) => {
    const idParam = c.req.param('id');
    const body = await c.req.json();
    const parsed = VerifierEditReportSchema.parse(body);

    const updated = await editReportAsVerifier(db, idParam, parsed);
    return c.json({ report: updated });
  })
  .post('/queue/:id/decision', async (c) => {
    const user = c.get('user')!;
    const idParam = c.req.param('id');
    const body = await c.req.json();
    const parsed = VerifierDecisionSchema.parse(body);

    const updated = await decideReportAsVerifier(
      db,
      idParam,
      parsed.decision,
      parsed.reason,
      { id: user.id, displayLabel: user.displayLabel },
    );

    return c.json({ report: updated });
  })
  .get('/contributions', async (c) => {
    const rows = await db
      .select({
        contribution: citizenContributions,
        reportPublicId: reports.publicId,
      })
      .from(citizenContributions)
      .leftJoin(reports, eq(reports.id, citizenContributions.reportId))
      .where(eq(citizenContributions.status, 'pending'))
      .orderBy(asc(citizenContributions.createdAt))
      .limit(100);

    const items = rows.map((row) => ({
      ...row.contribution,
      report_public_id: row.reportPublicId ?? null,
      attachment_url: resolveBobUrl(row.contribution.attachmentBob, {
        hfRepo: env.HF_REPO,
        apiBaseUrl: env.CORE_API_BASE_URL,
      }),
    }));

    return c.json({ items, total: items.length });
  })
  .post('/contributions/:id/decision', async (c) => {
    const user = c.get('user')!;
    const contribId = c.req.param('id');
    const body = await c.req.json();
    const parsed = VerifierContributionDecisionSchema.parse(body);

    const updated = await decideContributionAsVerifier(
      db,
      contribId,
      parsed.decision,
      parsed.reason,
      { id: user.id, displayLabel: user.displayLabel },
    );

    return c.json({ contribution: updated });
  })
  .get('/audit-log', async (c) => {
    const sinceParam = c.req.query('since');
    const afterIdParam = c.req.query('after_id');
    const limitParam = Number.parseInt(c.req.query('limit') ?? '100', 10);
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 1), 300)
      : 100;

    const conditions: SQL[] = [];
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
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(auditLogs.occurredAt), desc(auditLogs.id))
      .limit(limit);

    const items = rows.map((row) => ({
      ...row.log,
      report_public_id: row.reportPublicId ?? null,
      regency_slug: row.regencySlug ?? null,
      regency_name:
        row.regencyName && row.regencyType
          ? formatRegencyDisplayName(row.regencyName, row.regencyType)
          : (row.regencyName ?? null),
    }));

    return c.json({ items, total: items.length });
  });
