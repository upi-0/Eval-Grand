import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AuditAuthorityMessageRequestSchema,
  AuditAuthorityMessageResultSchema,
  CoreReportPayloadSchema,
  InternalFirstValidatePutSchema,
  InternalSecondValidatePatchSchema,
} from '../src/lib/schemas.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

describe('CoreReportPayloadSchema', () => {
  it('validates all 29 records in apps/web/src/data/seed-payloads.json', () => {
    const raw = fs.readFileSync(
      path.join(repoRoot, 'apps/web/src/data/seed-payloads.json'),
      'utf-8',
    );
    const records = JSON.parse(raw) as Array<{
      report_id: string;
      payload: unknown;
    }>;
    expect(records.length).toBe(29);

    for (const record of records) {
      const parsed = CoreReportPayloadSchema.safeParse(record.payload);
      if (!parsed.success) {
        throw new Error(
          `Failed to validate seed record ${record.report_id}: ${parsed.error.message}`,
        );
      }
      expect(parsed.success).toBe(true);
    }
  });
});

describe('Contract A & B schemas', () => {
  it('validates AuditAuthorityMessageRequestSchema and AuditAuthorityMessageResultSchema', () => {
    const req = AuditAuthorityMessageRequestSchema.parse({
      response_id: '01950000-0000-7000-8000-000000000001',
      report_id: '01950000-0000-7000-8000-000000000002',
      public_id: 'rep_01jfk9x2',
      authority_id: '01950000-0000-7000-8000-000000000003',
      authority_name: 'BPBD Kota Bandung',
      sensitivity_tier: 'public_service',
      report_context: 'Banjir di Jalan Rumah Sakit Cinambo.',
      message: 'Tim TRC BPBD sudah turun dengan 2 unit pompa dan PIC Kabid Kedaruratan.',
      requested_resolution: false,
    });
    expect(req.public_id).toBe('rep_01jfk9x2');

    const res = AuditAuthorityMessageResultSchema.parse({
      response_id: req.response_id,
      report_id: req.report_id,
      authority_id: req.authority_id,
      requested_resolution: false,
      audit_status: 'completed',
      audit_is_substantive: true,
      audit_label: 'Respon Substantif Terverifikasi',
      audit_missing_elements: [],
      audit_explanation: 'Memuat rencana aksi, jadwal, dan PIC.',
      audit_model: 'jev-1.14',
      scores: { has_concrete_action_plan: 0.92 },
    });
    expect(res.audit_is_substantive).toBe(true);
  });

  it('validates Internal AI Storage Contract A schemas', () => {
    const putBody = InternalFirstValidatePutSchema.parse({
      url: 'https://www.instagram.com/p/Dg7txRDiLJW/',
      source: 'instagram:tags',
      status: 'matched',
      thumbnail_bob: 'eg-dump/thumbnails/instagram:tags/abc.jpg',
      reason: 'Passed 2A First Validate criteria',
      complaint_category: 'public_infrastructure',
      scores: { thumbnail_actionable: 0.94 },
      payload: { url: 'https://www.instagram.com/p/Dg7txRDiLJW/' },
    });
    expect(putBody.status).toBe('matched');

    const patchBody = InternalSecondValidatePatchSchema.parse({
      url: 'https://www.instagram.com/p/Dg7txRDiLJW/',
      status: 'auto_publish',
      scores_or_result: { priority_score: 0.7305 },
      reason: 'Auto-published',
    });
    expect(patchBody.status).toBe('auto_publish');
  });
});
