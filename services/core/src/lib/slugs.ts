export type RegencyType = 'KOTA' | 'KABUPATEN';
export type AuthorityType = 'opd' | 'aph' | 'vertical_agency' | 'other';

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
    .replace(
      /^(?:kota\s+administrasi|kabupaten\s+administrasi|kota|kabupaten|kab\.?)\s+/i,
      '',
    )
    .trim();
}

export function normalizeRegencySlug(
  regency: string,
  type?: RegencyType | null,
): string {
  const raw = (regency || '').trim();
  if (!raw) return 'lainnya';

  let resolvedType: RegencyType | null = type ?? null;
  if (!resolvedType) {
    if (/^(?:kota\s+administrasi|kota)\s+/i.test(raw)) resolvedType = 'KOTA';
    else if (/^(?:kabupaten\s+administrasi|kabupaten|kab\.?)\s+/i.test(raw)) {
      resolvedType = 'KABUPATEN';
    }
  }

  const base = slugify(cleanRegencyName(raw));
  if (!base) return 'lainnya';
  if (resolvedType === 'KOTA') return `kota-${base}`;
  if (resolvedType === 'KABUPATEN') return `kabupaten-${base}`;
  return base;
}

export function formatRegencyDisplayName(
  regency?: string | null,
  type?: RegencyType | null,
): string {
  const cleaned = cleanRegencyName(regency || '');
  if (!cleaned) return '';
  if (type === 'KOTA') return `Kota ${cleaned}`;
  if (type === 'KABUPATEN') return `Kabupaten ${cleaned}`;
  return cleaned;
}

export function formatRegencyFromSlug(regencySlug: string): string {
  if (!regencySlug || regencySlug === 'lainnya') {
    return 'Wilayah Tidak Teridentifikasi';
  }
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

export function buildAuthorityEmail(
  authorityName: string,
  appDomain: string,
): string {
  const sanitized = (authorityName || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  const localPart = sanitized || 'instansi';
  const domain = (appDomain || 'eval-grand.lowres.my.id')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
  return `${localPart}@${domain}`;
}

export function inferAuthorityType(name: string): AuthorityType {
  const normalized = (name || '').toLowerCase();
  if (
    /\b(polri|polda|polres|polrestabes|polresta|polsek|kejaksaan|kejari|kejati|kpk|pengadilan|bnn|propam|bareskrim|reskrim|satlantas|korlantas)\b/i.test(
      normalized,
    )
  ) {
    return 'aph';
  }
  if (
    /\b(kementerian|kemen\w*|bbws|bpjn|bmkg|basarnas|bnpb|pln|pt\s+kai|kai|bpjs|atr\/bpn|bpn|imigrasi|bea\s+cukai|bpom|ojk|komnas|ombudsman|kpu|bawaslu)\b/i.test(
      normalized,
    )
  ) {
    return 'vertical_agency';
  }
  if (
    /\b(dinas|badan|bpbd|satpol|damkar|pemkot|pemkab|pemprov|kecamatan|kelurahan|puskesmas|rsud|upt|uptd|inspektorat|sekretariat|pdam|dsdabm|dishub|dlh|disdukcapil|disdik|dinkes|dinsos|pupr|diskominfo)\b/i.test(
      normalized,
    )
  ) {
    return 'opd';
  }
  return 'other';
}
