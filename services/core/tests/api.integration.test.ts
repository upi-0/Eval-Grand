import { eq, sql } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { env } from '../src/config/env.js';
import { closeDb, db } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedBootstrapUsers } from '../src/db/seed.js';
import {
  auditLogs,
  authorities,
  reports,
  users,
} from '../src/db/schema/index.js';
import { ingestCoreReport } from '../src/services/ingestion.service.js';
import {
  applyAuthorityAuditResult,
  submitOpdResponse,
} from '../src/services/responseAudit.service.js';

async function canConnectToPostgres(): Promise<boolean> {
  const probe = postgres(env.DATABASE_URL, {
    max: 1,
    connect_timeout: 2,
    idle_timeout: 1,
  });
  try {
    await probe`SELECT 1`;
    return true;
  } catch {
    return false;
  } finally {
    await probe.end({ timeout: 1 }).catch(() => undefined);
  }
}

const dbAvailable = await canConnectToPostgres();

describe.skipIf(!dbAvailable)('services/core live PostgreSQL integration', () => {
  let reportId = '';
  let publicId = '';
  let adminToken = '';
  let opdUserId = '';
  let opdEmail = '';
  let opdAuthorityId = '';

  beforeAll(async () => {
    await runMigrations(env.DATABASE_URL);
    await seedBootstrapUsers(db);

    const syntheticPayload = {
      post: {
        source: 'instagram:tags',
        url: 'https://www.instagram.com/p/synthetic_integration_001/',
        taken_at: '2026-12-14T14:54:50+00:00',
        caption: 'Banjir di kawasan Cinambo, Jalan Rumah Sakit.',
        thumbnail_bob: 'eg-dump/thumbnails/instagram:tags/synthetic.jpg',
        data: {
          thumbnail_frames: [
            {
              frame_bob: 'eg-dump/thumbnails/instagram:tags/synthetic.jpg',
              context: 'OCR SYNTHETIC CINAMBO',
            },
          ],
          comments: [],
          uploader: 'Synthetic Uploader',
          uploader_id: '10001',
          channel: 'synthetic.channel',
          media_type: 'video',
          like_count: 5,
          comment_count: 0,
        },
        followed_tags: ['#Cinambo'],
        looked_up: true,
      },
      validations: {
        first: {
          matched: true,
          reason: 'Passed 2A First Validate criteria',
          evaluated_caption: false,
          evaluated_thumbnail: true,
          scores: {
            thumbnail_actionable: 0.94,
            complaint_category: 'public_infrastructure',
          },
        },
        second: {
          date: '2026-12-14',
          location: {
            provinsi: 'Jawa Barat',
            regency: 'Bandung',
            type: 'KOTA',
            kecamatan: 'Cinambo',
            jalan: 'Jalan Rumah Sakit',
          },
          authorities: [
            {
              name: 'BPBD Kota Bandung',
              score: 'high',
              confidence: 'medium',
              response: null,
              source: [],
            },
          ],
          context:
            'Banjir dengan arus deras merendam Jalan Rumah Sakit di Kecamatan Cinambo, Kota Bandung.',
          category: ['Bencana Alam', 'Banjir'],
          confidence: 'high',
          sources: ['terasbandung.com'],
          is_recent_incident: true,
          is_genuine_complaint: true,
          sensitivity_tier: 'public_service',
          priority_score: 0.7305,
          priority_breakdown: {
            urgency_impact: 0.72,
            evidence_completeness: 0.75,
            priority_score: 0.7305,
          },
          publishing_decision: 'auto_publish',
          decision_reason: 'Auto-published synthetic integration report',
        },
      },
      osint: {
        model: 'gemini-4-hydrogen',
        agent: 'osint-extractor',
        decision_model: 'jev-1.14',
        executed_at: '2026-12-15T11:01:53+00:00',
        duration_seconds: 12.5,
        images_inspected: 1,
        comments_inspected: 0,
      },
    };

    const ingested = await ingestCoreReport(db, syntheticPayload);
    reportId = ingested.reportId;

    const [rep] = await db
      .select()
      .from(reports)
      .where(eq(reports.id, reportId))
      .limit(1);
    publicId = rep!.publicId;

    const [bpbd] = await db
      .select()
      .from(authorities)
      .where(eq(authorities.slug, 'bpbd-kota-bandung'))
      .limit(1);
    opdAuthorityId = bpbd!.id;

    const [opdUser] = await db
      .select()
      .from(users)
      .where(eq(users.authorityId, opdAuthorityId))
      .limit(1);
    opdUserId = opdUser!.id;
    opdEmail = opdUser!.email;
  });

  afterAll(async () => {
    await closeDb();
  });

  it('enforces DB-level immutability on core.audit_logs', async () => {
    const [entry] = await db.select({ id: auditLogs.id }).from(auditLogs).limit(1);
    expect(entry).toBeDefined();

    await expect(
      db.execute(
        sql`UPDATE core.audit_logs SET reason = 'tampered' WHERE id = ${entry!.id}`,
      ),
    ).rejects.toThrow(/immutable/i);

    await expect(
      db.execute(sql`DELETE FROM core.audit_logs WHERE id = ${entry!.id}`),
    ).rejects.toThrow(/immutable/i);
  });

  it('enforces public PII isolation boundary on GET /api/v1/reports/:id', async () => {
    const res = await app.request(`/api/v1/reports/${publicId}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { report: Record<string, unknown> };
    expect(body.report).toBeDefined();
    expect(body.report).not.toHaveProperty('uploader');
    expect(body.report).not.toHaveProperty('comments');
    expect(body.report).not.toHaveProperty('like_count');

    const frames = (body.report.frames as Array<Record<string, unknown>>) ?? [];
    for (const f of frames) {
      expect(f).not.toHaveProperty('ocr_context');
    }
  });

  it('allows ADMIN login, lists authorities without password_hash, and resets OPD password', async () => {
    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: env.CORE_ADMIN_EMAIL,
        password: env.CORE_ADMIN_PASSWORD,
      }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as { token: string };
    adminToken = loginBody.token;

    const listRes = await app.request('/api/v1/admin/authorities', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      items: Array<{ responders: Array<Record<string, unknown>> }>;
    };
    for (const item of listBody.items) {
      for (const r of item.responders) {
        expect(r).not.toHaveProperty('password_hash');
        expect(r).not.toHaveProperty('passwordHash');
      }
    }

    const resetRes = await app.request(`/api/v1/admin/users/${opdUserId}/password`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        password: 'OpdPassword123!',
        reason: 'Aktivasi akun operasional BPBD',
      }),
    });
    expect(resetRes.status).toBe(200);

    const opdLogin = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: opdEmail,
        password: 'OpdPassword123!',
      }),
    });
    expect(opdLogin.status).toBe(200);
  });

  it('submits pending OPD response, applies AI audit result, and updates scorecard', async () => {
    const published: unknown[] = [];
    const { response } = await submitOpdResponse(db, {
      reportIdOrPublicId: publicId,
      authorityId: opdAuthorityId,
      responderUserId: opdUserId,
      message:
        'Tim TRC BPBD sudah turun ke Jl. Rumah Sakit dengan 2 unit pompa dan PIC Kabid Kedaruratan.',
      proofOfActionNote: 'BA Penanganan #001/BPBD/2026',
      requestedResolution: true,
      publishFn: async (_ex, _rk, payload) => {
        published.push(payload);
      },
    });
    expect(response?.auditStatus).toBe('pending');
    expect(published).toHaveLength(1);

    const applied = await applyAuthorityAuditResult(db, {
      response_id: response!.id,
      report_id: reportId,
      authority_id: opdAuthorityId,
      requested_resolution: true,
      audit_status: 'completed',
      audit_is_substantive: true,
      audit_label: 'Respon Substantif Terverifikasi',
      audit_missing_elements: [],
      audit_explanation: 'Memuat rencana aksi, jadwal, dan PIC yang jelas.',
      audit_model: 'jev-1.14',
      scores: { has_concrete_action_plan: 0.95 },
    });
    expect(applied.status).toBe('applied');

    const scRes = await app.request('/api/v1/scorecard/authorities/bpbd-kota-bandung');
    expect(scRes.status).toBe(200);
    const scBody = (await scRes.json()) as {
      authority: { substantive_count: number; resolved_count: number };
    };
    expect(scBody.authority.substantive_count).toBeGreaterThanOrEqual(1);
    expect(scBody.authority.resolved_count).toBeGreaterThanOrEqual(1);
  });

  it('guards Internal AI Storage HTTP CRUD and logs PII-stripped 2A events to public /audit-log', async () => {
    const unauth = await app.request('/api/v1/internal/ai/validated-posts');
    expect(unauth.status).toBe(401);

    const testUrl = `https://www.instagram.com/p/test_${Date.now()}/`;
    const putRes = await app.request(
      '/api/v1/internal/ai/validated-posts/first-validate',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-API-Key': env.CORE_INTERNAL_API_KEY,
        },
        body: JSON.stringify({
          url: testUrl,
          source: 'instagram:tags',
          status: 'matched',
          thumbnail_bob: 'eg-dump/thumbnails/test.jpg',
          reason: 'Passed 2A First Validate integration test',
          complaint_category: 'public_infrastructure',
          scores: { thumbnail_actionable: 0.91 },
          payload: { uploader: 'secret_user', caption: 'secret_caption' },
        }),
      },
    );
    expect(putRes.status).toBe(200);

    const auditRes = await app.request('/api/v1/audit-log?limit=20');
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as {
      items: Array<{ action: string; reason: string; metadata: Record<string, unknown> }>;
    };
    const matchedLog = auditBody.items.find(
      (i) =>
        i.action === 'AI_FIRST_VALIDATE_MATCHED' &&
        i.reason === 'Passed 2A First Validate integration test',
    );
    expect(matchedLog).toBeDefined();
    expect(JSON.stringify(matchedLog)).not.toContain('secret_user');
    expect(JSON.stringify(matchedLog)).not.toContain(testUrl);

    const patchRes = await app.request(
      '/api/v1/internal/ai/validated-posts/second-validate',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-API-Key': env.CORE_INTERNAL_API_KEY,
        },
        body: JSON.stringify({
          url: testUrl,
          status: 'auto_publish',
          scores_or_result: { priority_score: 0.82 },
          reason: 'Auto-published',
        }),
      },
    );
    expect(patchRes.status).toBe(200);

    const delRes = await app.request(
      `/api/v1/internal/ai/validated-posts/by-url?url=${encodeURIComponent(testUrl)}`,
      {
        method: 'DELETE',
        headers: { 'X-Internal-API-Key': env.CORE_INTERNAL_API_KEY },
      },
    );
    expect(delRes.status).toBe(200);
  });

  it('returns backward-compatible additive enrichments on public, opd, and verifier routes', async () => {
    // 1. Public: GET /api/v1/reports?authority=...
    const byAuthRes = await app.request(
      '/api/v1/reports?authority=bpbd-kota-bandung',
    );
    expect(byAuthRes.status).toBe(200);
    const byAuthBody = (await byAuthRes.json()) as {
      items: Array<{ public_id: string }>;
      total: number;
    };
    expect(byAuthBody.items.some((r) => r.public_id === publicId)).toBe(true);

    const unknownAuthRes = await app.request(
      '/api/v1/reports?authority=nonexistent-authority-slug',
    );
    expect(unknownAuthRes.status).toBe(200);
    const unknownAuthBody = (await unknownAuthRes.json()) as {
      items: unknown[];
      total: number;
    };
    expect(unknownAuthBody.items).toEqual([]);
    expect(unknownAuthBody.total).toBe(0);

    // 2. Public: GET /api/v1/audit-log additive fields
    const pubAuditRes = await app.request('/api/v1/audit-log?limit=50');
    expect(pubAuditRes.status).toBe(200);
    const pubAuditBody = (await pubAuditRes.json()) as {
      items: Array<Record<string, unknown>>;
    };
    const reportAudit = pubAuditBody.items.find(
      (i) => i.report_id === reportId,
    );
    expect(reportAudit).toBeDefined();
    expect(reportAudit?.report_public_id).toBe(publicId);
    expect(reportAudit?.regency_slug).toBe('kota-bandung');
    expect(reportAudit?.regency_name).toBe('Kota Bandung');

    // 3. OPD: GET /api/v1/opd/cases & GET /api/v1/opd/cases/:id
    const opdLoginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: opdEmail,
        password: 'OpdPassword123!',
      }),
    });
    expect(opdLoginRes.status).toBe(200);
    const { token: opdToken } = (await opdLoginRes.json()) as { token: string };

    const opdCasesRes = await app.request('/api/v1/opd/cases', {
      headers: { Authorization: `Bearer ${opdToken}` },
    });
    expect(opdCasesRes.status).toBe(200);
    const opdCasesBody = (await opdCasesRes.json()) as {
      items: Array<Record<string, unknown>>;
    };
    const opdRow = opdCasesBody.items.find((c) => c.public_id === publicId);
    expect(opdRow).toBeDefined();
    expect(opdRow?.regency_display).toBe('Kota Bandung');
    expect(opdRow?.regency_slug).toBe('kota-bandung');
    expect(opdRow?.kecamatan).toBe('Cinambo');
    expect(opdRow?.categories).toEqual(['Bencana Alam', 'Banjir']);
    expect(typeof opdRow?.sla_hours_limit).toBe('number');

    const opdDetailRes = await app.request(`/api/v1/opd/cases/${publicId}`, {
      headers: { Authorization: `Bearer ${opdToken}` },
    });
    expect(opdDetailRes.status).toBe(200);
    const opdDetailBody = (await opdDetailRes.json()) as {
      case: {
        location: Record<string, unknown>;
        categories: string[];
        sla_hours_limit: number;
        authorities: Array<Record<string, unknown>>;
        official_responses: Array<Record<string, unknown>>;
      };
    };
    expect(opdDetailBody.case.location).toMatchObject({
      provinsi: 'Jawa Barat',
      regency: 'Bandung',
      regency_display: 'Kota Bandung',
      regency_slug: 'kota-bandung',
      type: 'KOTA',
      kecamatan: 'Cinambo',
      jalan: 'Jalan Rumah Sakit',
    });
    expect(opdDetailBody.case.categories).toEqual(['Bencana Alam', 'Banjir']);
    expect(typeof opdDetailBody.case.sla_hours_limit).toBe('number');
    expect(opdDetailBody.case.authorities.length).toBeGreaterThanOrEqual(1);
    expect(opdDetailBody.case.official_responses.length).toBeGreaterThanOrEqual(
      1,
    );
    expect(opdDetailBody.case.official_responses[0]).toHaveProperty(
      'proof_of_action_media_url',
    );

    // 4. Verifier: queue/:id, contributions, audit-log
    const verLoginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: env.CORE_VERIFIER_EMAIL,
        password: env.CORE_VERIFIER_PASSWORD,
      }),
    });
    expect(verLoginRes.status).toBe(200);
    const { token: verToken } = (await verLoginRes.json()) as { token: string };

    const verDetailRes = await app.request(`/api/v1/verifier/queue/${publicId}`, {
      headers: { Authorization: `Bearer ${verToken}` },
    });
    expect(verDetailRes.status).toBe(200);
    const verDetailBody = (await verDetailRes.json()) as {
      report: {
        location: Record<string, unknown>;
        categories: string[];
        authorities: Array<Record<string, unknown>>;
      };
    };
    expect(verDetailBody.report.location).toMatchObject({
      provinsi: 'Jawa Barat',
      regency: 'Bandung',
      regency_display: 'Kota Bandung',
      regency_slug: 'kota-bandung',
      type: 'KOTA',
      kecamatan: 'Cinambo',
      jalan: 'Jalan Rumah Sakit',
    });
    expect(verDetailBody.report.categories).toEqual(['Bencana Alam', 'Banjir']);
    expect(verDetailBody.report.authorities.length).toBeGreaterThanOrEqual(1);

    // Submit a pending evidence contribution to check verifier/contributions
    const contribCreateRes = await app.request(
      `/api/v1/reports/${publicId}/evidence`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          note: 'Bukti foto tambahan kondisi jalan masih tergenang.',
          attachment_bob: 'uploads/contributions/test-photo.jpg',
        }),
      },
    );
    expect(contribCreateRes.status).toBe(201);

    const verContribRes = await app.request('/api/v1/verifier/contributions', {
      headers: { Authorization: `Bearer ${verToken}` },
    });
    expect(verContribRes.status).toBe(200);
    const verContribBody = (await verContribRes.json()) as {
      items: Array<Record<string, unknown>>;
    };
    const foundContrib = verContribBody.items.find(
      (c) => c.reportId === reportId,
    );
    expect(foundContrib).toBeDefined();
    expect(foundContrib?.report_public_id).toBe(publicId);
    expect(typeof foundContrib?.attachment_url).toBe('string');

    const verAuditRes = await app.request('/api/v1/verifier/audit-log?limit=50', {
      headers: { Authorization: `Bearer ${verToken}` },
    });
    expect(verAuditRes.status).toBe(200);
    const verAuditBody = (await verAuditRes.json()) as {
      items: Array<Record<string, unknown>>;
    };
    const verReportAudit = verAuditBody.items.find(
      (i) => i.reportId === reportId,
    );
    expect(verReportAudit).toBeDefined();
    expect(verReportAudit?.report_public_id).toBe(publicId);
    expect(verReportAudit?.regency_slug).toBe('kota-bandung');
    expect(verReportAudit?.regency_name).toBe('Kota Bandung');
  });
});
