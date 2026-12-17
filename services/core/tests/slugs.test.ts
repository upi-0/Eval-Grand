import { describe, expect, it } from 'vitest';
import {
  buildAuthorityEmail,
  cleanRegencyName,
  formatRegencyDisplayName,
  formatRegencyFromSlug,
  inferAuthorityType,
  normalizeAuthoritySlug,
  normalizeKecamatanSlug,
  normalizeProvinceSlug,
  normalizeRegencySlug,
  slugify,
} from '../src/lib/slugs.js';

describe('slugs', () => {
  it('slugifies accented and punctuated strings', () => {
    expect(slugify('Dinas Sumber Daya Air & Bina Marga (DSDABM)')).toBe(
      'dinas-sumber-daya-air-bina-marga-dsdabm',
    );
    expect(slugify('  Café Bandung  ')).toBe('cafe-bandung');
  });

  it('cleans and normalizes regency slugs with KOTA/KABUPATEN prefixes', () => {
    expect(cleanRegencyName('Kota Bandung')).toBe('Bandung');
    expect(cleanRegencyName('Kab. Bandung Barat')).toBe('Bandung Barat');
    expect(cleanRegencyName('Kota Administrasi Jakarta Timur')).toBe('Jakarta Timur');

    expect(normalizeRegencySlug('Bandung', 'KOTA')).toBe('kota-bandung');
    expect(normalizeRegencySlug('Bandung', 'KABUPATEN')).toBe('kabupaten-bandung');
    expect(normalizeRegencySlug('Kota Bandung')).toBe('kota-bandung');
    expect(normalizeRegencySlug('Kab. Garut')).toBe('kabupaten-garut');
    expect(normalizeRegencySlug('')).toBe('lainnya');
  });

  it('formats regency display names and slugs', () => {
    expect(formatRegencyDisplayName('Bandung', 'KOTA')).toBe('Kota Bandung');
    expect(formatRegencyDisplayName('Bandung', 'KABUPATEN')).toBe('Kabupaten Bandung');
    expect(formatRegencyFromSlug('kota-bandung')).toBe('Kota Bandung');
    expect(formatRegencyFromSlug('lainnya')).toBe('Wilayah Tidak Teridentifikasi');
  });

  it('normalizes province, kecamatan (with reserved subpath protection), and authority slugs', () => {
    expect(normalizeProvinceSlug('Provinsi Jawa Barat')).toBe('jawa-barat');
    expect(normalizeKecamatanSlug('Kecamatan Cinambo')).toBe('cinambo');
    expect(normalizeKecamatanSlug('Scorecard')).toBe('kec-scorecard');
    expect(normalizeKecamatanSlug('needs-evidence')).toBe('kec-needs-evidence');
    expect(normalizeKecamatanSlug('audit-log')).toBe('kec-audit-log');
    expect(normalizeKecamatanSlug('')).toBe('umum');
    expect(normalizeAuthoritySlug('BPBD Kota Bandung')).toBe('bpbd-kota-bandung');
  });

  it('builds sanitized authority emails', () => {
    expect(
      buildAuthorityEmail('Polrestabes Bandung', 'eval-grand.lowres.my.id'),
    ).toBe('polrestabesbandung@eval-grand.lowres.my.id');
    expect(
      buildAuthorityEmail(
        'Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung',
        'eval-grand.lowres.my.id',
      ),
    ).toBe(
      'dinassumberdayaairdanbinamargadsdabmkotabandung@eval-grand.lowres.my.id',
    );
    expect(buildAuthorityEmail('   ', 'eval-grand.lowres.my.id')).toBe(
      'instansi@eval-grand.lowres.my.id',
    );
  });

  it('infers authority types', () => {
    expect(inferAuthorityType('Polrestabes Bandung')).toBe('aph');
    expect(inferAuthorityType('Kejaksaan Negeri Bandung')).toBe('aph');
    expect(inferAuthorityType('BPBD Kota Bandung')).toBe('opd');
    expect(inferAuthorityType('Dinas Perhubungan Kota Bandung')).toBe('opd');
    expect(inferAuthorityType('Kementerian PUPR')).toBe('vertical_agency');
    expect(inferAuthorityType('BBWS Citarum')).toBe('vertical_agency');
    expect(inferAuthorityType('Komunitas Peduli Sungai')).toBe('other');
  });
});
