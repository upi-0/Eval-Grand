export const RESERVED_PROVINCE_SUBPATHS = new Set([
  'needs-evidence',
  'scorecard',
  'audit-log',
]);

export function slugify(input: string): string {
  return (input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeProvinceSlug(provinsi: string): string {
  const cleaned = (provinsi || '').replace(/^provinsi\s+/i, '').trim();
  return slugify(cleaned) || 'lainnya';
}

export function normalizeKecamatanSlug(kecamatan: string): string {
  const cleaned = (kecamatan || '').replace(/^kecamatan\s+/i, '').trim();
  const base = slugify(cleaned);
  if (!base) return 'umum';
  if (RESERVED_PROVINCE_SUBPATHS.has(base)) {
    return `kec-${base}`;
  }
  return base;
}

export function normalizeAuthoritySlug(authorityName: string): string {
  return slugify(authorityName) || 'instansi';
}
