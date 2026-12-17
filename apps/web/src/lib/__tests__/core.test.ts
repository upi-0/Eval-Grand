import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, buildApiUrl, resolveApiBaseUrl } from '../apiClient';
import { buildSeoMeta } from '../seo';
import {
  formatRegencyDisplayName,
  normalizeAuthoritySlug,
  normalizeKecamatanSlug,
  normalizeProvinceSlug,
  normalizeRegencySlug,
} from '../slugs';

describe('Slug Normalization (docs/sitemap.md Section 2.2 & 2.3)', () => {
  it('normalizes Indonesian regency (Kota/Kabupaten), kecamatan, and authority names', () => {
    expect(normalizeRegencySlug('Bandung', 'KOTA')).toBe('kota-bandung');
    expect(normalizeRegencySlug('Bandung', 'KABUPATEN')).toBe('kabupaten-bandung');
    expect(normalizeRegencySlug('Kota Administrasi Jakarta Timur', 'KOTA')).toBe(
      'kota-jakarta-timur',
    );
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

describe('SEO Metadata Builder (src/lib/seo.ts)', () => {
  it('builds OpenGraph, Twitter, and title tags with Eval Grand suffix', () => {
    const meta = buildSeoMeta({
      title: 'Laporan Kota Bandung',
      description: 'Daftar laporan layanan publik di Kota Bandung.',
      image: 'https://example.com/frame.jpg',
      type: 'article',
    });

    expect(meta).toContainEqual({ title: 'Laporan Kota Bandung — Eval Grand' });
    expect(meta).toContainEqual({
      name: 'description',
      content: 'Daftar laporan layanan publik di Kota Bandung.',
    });
    expect(meta).toContainEqual({ property: 'og:type', content: 'article' });
    expect(meta).toContainEqual({
      property: 'og:image',
      content: 'https://example.com/frame.jpg',
    });
    expect(meta).toContainEqual({ name: 'twitter:card', content: 'summary_large_image' });
  });

  it('emits noindex, nofollow when noindex is true', () => {
    const meta = buildSeoMeta({
      title: 'Portal OPD',
      description: 'Workspace internal instansi.',
      noindex: true,
    });

    expect(meta).toContainEqual({ name: 'robots', content: 'noindex, nofollow' });
  });
});

describe('Universal API Client (src/lib/apiClient.ts)', () => {
  const originalInternalUrl = process.env.CORE_API_INTERNAL_URL;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalInternalUrl === undefined) {
      delete process.env.CORE_API_INTERNAL_URL;
    } else {
      process.env.CORE_API_INTERNAL_URL = originalInternalUrl;
    }
  });

  it('resolves CORE_API_INTERNAL_URL in SSR/Node and serializes query params', () => {
    process.env.CORE_API_INTERNAL_URL = 'http://core-api:3000/';
    expect(resolveApiBaseUrl()).toBe('http://core-api:3000');
    expect(
      buildApiUrl('/api/v1/reports', {
        regency: 'kota-bandung',
        limit: 20,
        empty: '',
        skipped: undefined,
      }),
    ).toBe('http://core-api:3000/api/v1/reports?regency=kota-bandung&limit=20');
  });

  it('throws typed ApiError on non-2xx JSON responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: 'REPORT_NOT_FOUND',
              message: 'Laporan tidak ditemukan',
            },
          }),
          {
            status: 404,
            headers: { 'content-type': 'application/json' },
          },
        ),
      ),
    );

    await expect(apiFetch('/api/v1/reports/missing')).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      code: 'REPORT_NOT_FOUND',
      message: 'Laporan tidak ditemukan',
    });
  });

  it('omits Content-Type header for FormData bodies so fetch sets multipart boundary', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const form = new FormData();
    form.append('note', 'Bukti foto lapangan terbaru');

    const res = await apiFetch<{ ok: boolean }>('/api/v1/reports/rep_1/evidence', {
      method: 'POST',
      body: form,
    });

    expect(res).toEqual({ ok: true });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.has('content-type')).toBe(false);
    expect(init.body).toBe(form);
  });

  it('wraps network failures in ApiError with status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    await expect(apiFetch('/api/v1/overview')).rejects.toBeInstanceOf(ApiError);
  });
});
