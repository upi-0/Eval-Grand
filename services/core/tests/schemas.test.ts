import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AdminCrawlerTriggerSchema,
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

describe('AdminCrawlerTriggerSchema', () => {
  it('strips leading #, trims, drops empties, deduplicates case-insensitively preserving order, and defaults target & note', () => {
    const parsed = AdminCrawlerTriggerSchema.parse({
      tags: ['  #bandung ', '##Bandung', 'jalanrusak', '', '   ', '###', '#BanjirBandung', 'JALANRUSAK'],
    });

    expect(parsed.target).toBe('instagram.com');
    expect(parsed.tags).toEqual(['bandung', 'jalanrusak', 'BanjirBandung']);
    expect(parsed.note).toBe('Pemicuan crawler manual melalui Konsol Admin');
  });

  it('accepts explicit target and trimmed note', () => {
    const parsed = AdminCrawlerTriggerSchema.parse({
      target: 'instagram.com',
      tags: ['#infobandung'],
      note: '  Monitoring banjir pagi  ',
    });

    expect(parsed.target).toBe('instagram.com');
    expect(parsed.tags).toEqual(['infobandung']);
    expect(parsed.note).toBe('Monitoring banjir pagi');
  });

  it('falls back to default note when note is empty or whitespace-only', () => {
    const parsed = AdminCrawlerTriggerSchema.parse({
      tags: ['bandung'],
      note: '   ',
    });
    expect(parsed.note).toBe('Pemicuan crawler manual melalui Konsol Admin');
  });

  it('rejects tags containing whitespace or control characters', () => {
    const withSpace = AdminCrawlerTriggerSchema.safeParse({
      tags: ['#bandung barat'],
    });
    expect(withSpace.success).toBe(false);

    const withTab = AdminCrawlerTriggerSchema.safeParse({
      tags: ['jalan\trusak'],
    });
    expect(withTab.success).toBe(false);

    const withControl = AdminCrawlerTriggerSchema.safeParse({
      tags: ['bandung\u0000x'],
    });
    expect(withControl.success).toBe(false);
  });

  it('rejects empty tag arrays or arrays with only empty/# entries', () => {
    expect(AdminCrawlerTriggerSchema.safeParse({ tags: [] }).success).toBe(false);
    expect(AdminCrawlerTriggerSchema.safeParse({ tags: ['', '  ', '#', '###'] }).success).toBe(false);
  });

  it('rejects more than 30 unique tags', () => {
    const tags = Array.from({ length: 31 }, (_, i) => `tag_${i + 1}`);
    expect(AdminCrawlerTriggerSchema.safeParse({ tags }).success).toBe(false);

    const exactly30 = Array.from({ length: 30 }, (_, i) => `tag_${i + 1}`);
    expect(AdminCrawlerTriggerSchema.safeParse({ tags: exactly30 }).success).toBe(true);
  });

  it('rejects unsupported target platforms and overly long notes', () => {
    expect(
      AdminCrawlerTriggerSchema.safeParse({
        target: 'tiktok.com',
        tags: ['bandung'],
      }).success,
    ).toBe(false);

    expect(
      AdminCrawlerTriggerSchema.safeParse({
        tags: ['bandung'],
        note: 'a'.repeat(201),
      }).success,
    ).toBe(false);
  });
});
