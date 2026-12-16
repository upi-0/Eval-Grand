import { asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { env } from '../config/env.js';
import { db } from '../db/client.js';
import {
  auditLogs,
  citizenContributions,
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

export const verifierRoutes = new Hono<AppEnv>()
  .use('*', authMiddleware, requireRole('VERIFIER'))
  .get('/queue', async (c) => {
    const rows = await db
      .select()
      .from(reports)
      .where(eq(reports.publishingDecision, 'human_verifier'))
      .orderBy(desc(reports.priorityScore), asc(reports.createdAt))
      .limit(100);

    return c.json({ items: rows, total: rows.length });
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

    const [rawIntakes, frames] = await Promise.all([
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
      report,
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
      .select()
      .from(citizenContributions)
      .where(eq(citizenContributions.status, 'pending'))
      .orderBy(asc(citizenContributions.createdAt))
      .limit(100);

    return c.json({ items: rows, total: rows.length });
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
    const limitParam = Number.parseInt(c.req.query('limit') ?? '100', 10);
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 1), 300)
      : 100;

    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.occurredAt))
      .limit(limit);

    return c.json({ items: rows, total: rows.length });
  });
