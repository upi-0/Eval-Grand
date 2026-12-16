import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { env } from '../config/env.js';
import { db } from '../db/client.js';
import {
  officialResponses,
  reportAuthorities,
  reportFrames,
  reports,
  slaEscalations,
  vAuthorityScorecard,
} from '../db/schema/index.js';
import { resolveBobUrl, saveUploadedFile } from '../lib/media.js';
import { OpdResponseRequestSchema } from '../lib/schemas.js';
import { authMiddleware, requireRole, type AppEnv } from '../middleware/auth.js';
import { submitOpdResponse } from '../services/responseAudit.service.js';

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

async function parseOpdResponseBody(c: Context) {
  const contentType = c.req.header('content-type') ?? '';
  if (contentType.includes('multipart/form-data')) {
    const form = await c.req.formData();
    const fileEntry = form.get('proof_of_action_media') ?? form.get('file');
    let mediaBob: string | null = null;
    if (fileEntry && typeof fileEntry !== 'string') {
      const saved = await saveUploadedFile(fileEntry, 'proof-of-action');
      mediaBob = saved.key;
    }

    return OpdResponseRequestSchema.parse({
      message: form.get('message')?.toString() ?? '',
      proof_of_action_note: form.get('proof_of_action_note')?.toString() || null,
      proof_of_action_media_bob:
        mediaBob ?? (form.get('proof_of_action_media_bob')?.toString() || null),
      procedural_status: form.get('procedural_status')?.toString() || null,
      registration_number: form.get('registration_number')?.toString() || null,
    });
  }

  const body = await c.req.json();
  return OpdResponseRequestSchema.parse(body);
}

export const opdRoutes = new Hono<AppEnv>()
  .use('*', authMiddleware, requireRole('OPD_RESPONDER'))
  .get('/summary', async (c) => {
    const user = c.get('user')!;
    const authorityId = user.authorityId!;

    const [scorecard] = await db
      .select()
      .from(vAuthorityScorecard)
      .where(eq(vAuthorityScorecard.authorityId, authorityId))
      .limit(1);

    const [pendingAudits] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(officialResponses)
      .where(
        and(
          eq(officialResponses.authorityId, authorityId),
          eq(officialResponses.auditStatus, 'pending'),
        ),
      );

    return c.json({
      authority_id: authorityId,
      authority_name: user.authorityName,
      authority_slug: user.authoritySlug,
      pending_audits: pendingAudits?.count ?? 0,
      scorecard: scorecard ?? null,
    });
  })
  .get('/cases', async (c) => {
    const user = c.get('user')!;
    const authorityId = user.authorityId!;

    const rows = await db
      .select({
        report: reports,
        responsibilityScore: reportAuthorities.responsibilityScore,
        llmConfidence: reportAuthorities.llmConfidence,
      })
      .from(reportAuthorities)
      .innerJoin(reports, eq(reports.id, reportAuthorities.reportId))
      .where(
        and(
          eq(reportAuthorities.authorityId, authorityId),
          eq(reports.publishingDecision, 'auto_publish'),
        ),
      )
      .orderBy(desc(reports.priorityScore), asc(reports.slaDeadlineAt));

    return c.json({
      items: rows.map((r) => ({
        id: r.report.id,
        public_id: r.report.publicId,
        context: r.report.context,
        jalan: r.report.jalan,
        sensitivity_tier: r.report.sensitivityTier,
        priority_score: Number(r.report.priorityScore),
        sla_status: r.report.slaStatus,
        sla_deadline_at: r.report.slaDeadlineAt?.toISOString() ?? null,
        responsibility_score: r.responsibilityScore,
        llm_confidence: r.llmConfidence,
        created_at: r.report.createdAt.toISOString(),
      })),
    });
  })
  .get('/cases/:id', async (c) => {
    const user = c.get('user')!;
    const authorityId = user.authorityId!;
    const idParam = c.req.param('id');

    const [row] = await db
      .select({
        report: reports,
        responsibilityScore: reportAuthorities.responsibilityScore,
        llmConfidence: reportAuthorities.llmConfidence,
      })
      .from(reportAuthorities)
      .innerJoin(reports, eq(reports.id, reportAuthorities.reportId))
      .where(
        and(
          eq(reportAuthorities.authorityId, authorityId),
          isUuid(idParam)
            ? eq(reports.id, idParam)
            : eq(reports.publicId, idParam),
        ),
      )
      .limit(1);

    if (!row) {
      return c.json(
        { error: { code: 'CASE_NOT_FOUND', message: 'Kasus tidak ditemukan untuk instansi Anda' } },
        404,
      );
    }

    // OPD dossier includes ocr_context, NEVER report_raw_intakes
    const frames = await db
      .select()
      .from(reportFrames)
      .where(eq(reportFrames.reportId, row.report.id))
      .orderBy(asc(reportFrames.frameOrder));

    const responses = await db
      .select()
      .from(officialResponses)
      .where(eq(officialResponses.reportId, row.report.id))
      .orderBy(asc(officialResponses.createdAt));

    return c.json({
      case: {
        id: row.report.id,
        public_id: row.report.publicId,
        context: row.report.context,
        jalan: row.report.jalan,
        incident_date: row.report.incidentDate,
        sensitivity_tier: row.report.sensitivityTier,
        priority_score: Number(row.report.priorityScore),
        sla_status: row.report.slaStatus,
        sla_deadline_at: row.report.slaDeadlineAt?.toISOString() ?? null,
        responsibility_score: row.responsibilityScore,
        llm_confidence: row.llmConfidence,
        frames: frames.map((f) => ({
          id: f.id,
          frame_order: f.frameOrder,
          frame_bob: f.frameBob,
          url: resolveBobUrl(f.frameBob, {
            hfRepo: env.HF_REPO,
            apiBaseUrl: env.CORE_API_BASE_URL,
          }),
          ocr_context: f.ocrContext,
        })),
        official_responses: responses,
      },
    });
  })
  .post('/cases/:id/responses', async (c) => {
    const user = c.get('user')!;
    const idParam = c.req.param('id');
    const parsed = await parseOpdResponseBody(c);

    const { response } = await submitOpdResponse(db, {
      reportIdOrPublicId: idParam,
      authorityId: user.authorityId!,
      responderUserId: user.id,
      message: parsed.message,
      proofOfActionNote: parsed.proof_of_action_note ?? null,
      proofOfActionMediaBob: parsed.proof_of_action_media_bob ?? null,
      proceduralStatus: parsed.procedural_status ?? null,
      registrationNumber: parsed.registration_number ?? null,
      requestedResolution: false,
    });

    return c.json({ response, audit_status: 'pending' }, 202);
  })
  .post('/cases/:id/resolve', async (c) => {
    const user = c.get('user')!;
    const idParam = c.req.param('id');
    const parsed = await parseOpdResponseBody(c);

    const { response } = await submitOpdResponse(db, {
      reportIdOrPublicId: idParam,
      authorityId: user.authorityId!,
      responderUserId: user.id,
      message: parsed.message,
      proofOfActionNote: parsed.proof_of_action_note ?? null,
      proofOfActionMediaBob: parsed.proof_of_action_media_bob ?? null,
      proceduralStatus: parsed.procedural_status ?? null,
      registrationNumber: parsed.registration_number ?? null,
      requestedResolution: true,
    });

    return c.json({ response, audit_status: 'pending' }, 202);
  })
  .get('/sla', async (c) => {
    const user = c.get('user')!;
    const authorityId = user.authorityId!;

    const [scorecard] = await db
      .select()
      .from(vAuthorityScorecard)
      .where(eq(vAuthorityScorecard.authorityId, authorityId))
      .limit(1);

    const activeCases = await db
      .select({
        id: reports.id,
        publicId: reports.publicId,
        slaStatus: reports.slaStatus,
        slaDeadlineAt: reports.slaDeadlineAt,
        priorityScore: reports.priorityScore,
      })
      .from(reportAuthorities)
      .innerJoin(reports, eq(reports.id, reportAuthorities.reportId))
      .where(
        and(
          eq(reportAuthorities.authorityId, authorityId),
          eq(reports.publishingDecision, 'auto_publish'),
          inArray(reports.slaStatus, [
            'on_track',
            'approaching',
            'normative',
            'overdue',
            'disputed',
          ]),
        ),
      )
      .orderBy(asc(reports.slaDeadlineAt));

    return c.json({ scorecard: scorecard ?? null, active_cases: activeCases });
  })
  .get('/escalations', async (c) => {
    const user = c.get('user')!;
    const authorityId = user.authorityId!;

    const rows = await db
      .select()
      .from(slaEscalations)
      .where(eq(slaEscalations.authorityId, authorityId))
      .orderBy(desc(slaEscalations.escalatedAt))
      .limit(100);

    return c.json({ items: rows });
  });
