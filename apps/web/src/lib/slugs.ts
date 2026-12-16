import type { RegencyType } from '../types/core';

export const RESERVED_REGENCY_SUBPATHS = new Set([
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

export function cleanRegencyName(regency: string): string {
  return (regency || '')
    .replace(/^(?:kota\s+administrasi|kabupaten\s+administrasi|kota|kabupaten|kab\.?)\s+/i, '')
    .trim();
}

export function normalizeRegencySlug(regency: string, type?: RegencyType | null): string {
  const raw = (regency || '').trim();
  if (!raw) return 'lainnya';

  let resolvedType: RegencyType | null = type ?? null;
  if (!resolvedType) {
    if (/^(?:kota\s+administrasi|kota)\s+/i.test(raw)) resolvedType = 'KOTA';
    else if (/^(?:kabupaten\s+administrasi|kabupaten|kab\.?)\s+/i.test(raw)) resolvedType = 'KABUPATEN';
  }

  const base = slugify(cleanRegencyName(raw));
  if (!base) return 'lainnya';
  if (resolvedType === 'KOTA') return `kota-${base}`;
  if (resolvedType === 'KABUPATEN') return `kabupaten-${base}`;
  return base;
}

export function formatRegencyDisplayName(regency?: string | null, type?: RegencyType | null): string {
  const cleaned = cleanRegencyName(regency || '');
  if (!cleaned) return '';
  if (type === 'KOTA') return `Kota ${cleaned}`;
  if (type === 'KABUPATEN') return `Kabupaten ${cleaned}`;
  return cleaned;
}

export function formatRegencyFromSlug(regencySlug: string): string {
  if (!regencySlug || regencySlug === 'lainnya') return 'Wilayah Tidak Teridentifikasi';
  return regencySlug
    .split('-')
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(' ');
}

export function normalizeProvinceSlug(provinsi: string): string {
  const cleaned = (provinsi || '').replace(/^provinsi\s+/i, '').trim();
  return slugify(cleaned) || 'lainnya';
}

export function normalizeKecamatanSlug(kecamatan: string): string {
  const cleaned = (kecamatan || '').replace(/^kecamatan\s+/i, '').trim();
  const base = slugify(cleaned);
  if (!base) return 'umum';
  if (RESERVED_REGENCY_SUBPATHS.has(base)) {
    return `kec-${base}`;
  }
  return base;
}

export function normalizeAuthoritySlug(authorityName: string): string {
  return slugify(authorityName) || 'instansi';
}
