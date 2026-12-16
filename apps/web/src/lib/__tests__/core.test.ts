import { describe, expect, it } from 'vitest';
import seedPayloads from '../../data/seed-payloads.json';
import { auditOpdReaction } from '../reactionAudit';
import {
  formatRegencyDisplayName,
  normalizeAuthoritySlug,
  normalizeKecamatanSlug,
  normalizeProvinceSlug,
  normalizeRegencySlug,
} from '../slugs';
import { projectPublicCase } from '../visibility';
import type { CoreCaseRecord, SeedRecordRaw } from '../../types/core';

describe('Slug Normalization (docs/sitemap.md Section 2.2 & 2.3)', () => {
  it('normalizes Indonesian regency (Kota/Kabupaten), kecamatan, and authority names', () => {
    expect(normalizeRegencySlug('Bandung', 'KOTA')).toBe('kota-bandung');
    expect(normalizeRegencySlug('Bandung', 'KABUPATEN')).toBe('kabupaten-bandung');
    expect(normalizeRegencySlug('Kota Administrasi Jakarta Timur', 'KOTA')).toBe('kota-jakarta-timur');
    expect(normalizeRegencySlug('Kabupaten Tangerang')).toBe('kabupaten-tangerang');
    expect(normalizeRegencySlug('', null)).toBe('lainnya');
    expect(formatRegencyDisplayName('Bandung', 'KOTA')).toBe('Kota Bandung');
    expect(formatRegencyDisplayName('Bandung', 'KABUPATEN')).toBe('Kabupaten Bandung');
    expect(normalizeProvinceSlug('Provinsi Jawa Barat')).toBe('jawa-barat');
    expect(normalizeKecamatanSlug('Cinambo')).toBe('cinambo');
    expect(normalizeKecamatanSlug('Kecamatan Bogor Timur')).toBe('bogor-timur');
    expect(normalizeAuthoritySlug('BPBD Kota Bandung')).toBe('bpbd-kota-bandung');
  });

  it('disambiguates reserved sub-paths under /r/:regency/', () => {
    expect(normalizeKecamatanSlug('scorecard')).toBe('kec-scorecard');
    expect(normalizeKecamatanSlug('needs-evidence')).toBe('kec-needs-evidence');
    expect(normalizeKecamatanSlug('audit-log')).toBe('kec-audit-log');
  });
});

describe('AI Reaction Quality Audit Simulator (Pilar 4)', () => {
  it('flags generic bureaucratic template replies as Respon Normatif', () => {
    const res = auditOpdReaction(
      'Terima kasih atas laporannya, laporan sudah kami terima dan segera kami koordinasikan dengan tim terkait.',
    );
    expect(res.is_substantive).toBe(false);
    expect(res.label).toBe('Respon Normatif — Butuh Rencana Aksi');
    expect(res.missing_elements.length).toBeGreaterThan(0);
  });

  it('approves concrete operational replies with action, schedule, and PIC', () => {
    const res = auditOpdReaction(
      'Tim Satgas DSDABM (PIC: Regu Pemeliharaan 02) dijadwalkan melakukan perbaikan drainase pada 16 Desember 2026 pukul 09.00 WIB dengan target selesai dalam 24 jam.',
    );
    expect(res.is_substantive).toBe(true);
    expect(res.label).toBe('Respon Substantif Terverifikasi');
  });
});

describe('PII & Anti-Viral Visibility Matrix (docs/sitemap.md Section 5)', () => {
  it('strips uploader, like_count, comments, OCR, and 2A scores from Public projections', () => {
    const firstSeed = (seedPayloads as unknown as SeedRecordRaw[])[0];
    const mockCase: CoreCaseRecord = {
      report_id: firstSeed.report_id,
      regency_slug: 'kota-bandung',
      kecamatan_slug: 'cinambo',
      frame_media_urls: firstSeed.frame_media_urls,
      payload: firstSeed.payload,
      sla_status: 'on_track',
      sla_deadline_at: new Date().toISOString(),
      sla_hours_limit: 48,
      official_responses: [],
      missing_evidence_hints: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const pub = projectPublicCase(mockCase) as unknown as Record<string, unknown>;
    expect(pub.report_id).toBe('rep_01jfk9x2');
    expect('uploader' in pub).toBe(false);
    expect('like_count' in pub).toBe(false);
    expect('comments' in pub).toBe(false);
    expect('first' in pub).toBe(false);
  });
});
