import type {
  AdminAuthorityWithUsers,
  AdminCrawlerTriggerItem,
  AdminCrawlerTriggerPayload,
  AdminCrawlerTriggerResponse,
  AdminPasswordResetResponse,
  ApiErrorResponse,
  AuditLogItem,
  AuthMeResponse,
  CitizenContributionRecord,
  KecamatanListItem,
  KecamatanReportsResponse,
  LoginResponse,
  NeedsEvidenceItemResponse,
  OpdCaseDetail,
  OpdCaseListItem,
  OpdEscalationItem,
  OpdOfficialResponseItem,
  OpdSlaResponse,
  OpdSummaryResponse,
  OverviewResponse,
  RegencyDetailResponse,
  RegencyListItem,
  ReportDetailResponse,
  ReportListResponse,
  ReportTimelineResponse,
  ScorecardAuthority,
  VerifierAuditLogItem,
  VerifierContributionItem,
  VerifierEditReportPayload,
  VerifierQueueDetail,
  VerifierQueueItem,
} from '../types/api';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
}

/**
 * Resolves the API base URL safely for both SSR (Node) and Browser environments.
 * - SSR: CORE_API_INTERNAL_URL || 'http://localhost:3000'
 * - Browser: VITE_API_BASE_URL || '' (same-origin /api proxy by default)
 */
export function resolveApiBaseUrl(): string {
  if (typeof window === 'undefined') {
    const internal =
      typeof process !== 'undefined' && process.env?.CORE_API_INTERNAL_URL
        ? process.env.CORE_API_INTERNAL_URL
        : 'http://localhost:3000';
    return internal.replace(/\/+$/, '');
  }

  const publicBase =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL)
      : '';
  return publicBase.replace(/\/+$/, '');
}

export function buildApiUrl(
  path: string,
  query?: Record<string, string | number | boolean | null | undefined>,
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = resolveApiBaseUrl();
  let url = `${base}${normalizedPath}`;

  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params.set(key, String(value));
      }
    }
    const qs = params.toString();
    if (qs) {
      url += (url.includes('?') ? '&' : '?') + qs;
    }
  }

  return url;
}

function isFormData(value: unknown): value is FormData {
  return typeof FormData !== 'undefined' && value instanceof FormData;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { body, query, headers: customHeaders, ...rest } = options;
  const url = buildApiUrl(path, query);

  const headers = new Headers(customHeaders);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  let requestBody: BodyInit | undefined;
  if (body !== undefined && body !== null) {
    if (isFormData(body)) {
      // Omit Content-Type so fetch sets multipart boundary automatically
      headers.delete('Content-Type');
      requestBody = body;
    } else if (typeof body === 'string') {
      requestBody = body;
    } else {
      if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      requestBody = JSON.stringify(body);
    }
  }

  const init: RequestInit = {
    ...rest,
    headers,
    body: requestBody,
    ...(typeof window !== 'undefined' ? { credentials: 'include' as RequestCredentials } : {}),
  };

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      err instanceof Error ? err.message : 'Gagal terhubung ke server API.',
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await response.json().catch(() => null) : await response.text().catch(() => '');

  if (!response.ok) {
    const errPayload = payload as Partial<ApiErrorResponse> | null;
    const code = errPayload?.error?.code || `HTTP_${response.status}`;
    const message =
      errPayload?.error?.message ||
      (typeof payload === 'string' && payload.trim() ? payload.trim() : response.statusText) ||
      `Permintaan gagal (${response.status})`;
    throw new ApiError(response.status, code, message, errPayload?.error?.details);
  }

  return payload as T;
}

// ============================================================================
// Typed Endpoint Helpers
// ============================================================================

export const publicApi = {
  getOverview: () => apiFetch<OverviewResponse>('/api/v1/overview'),

  listRegencies: () => apiFetch<{ items: RegencyListItem[] }>('/api/v1/regencies'),

  getRegency: (regencySlug: string) =>
    apiFetch<RegencyDetailResponse>(`/api/v1/regencies/${encodeURIComponent(regencySlug)}`),

  listKecamatans: (regencySlug: string) =>
    apiFetch<{ items: KecamatanListItem[] }>(
      `/api/v1/regencies/${encodeURIComponent(regencySlug)}/kecamatan`,
    ),

  getKecamatanReports: (regencySlug: string, kecamatanSlug: string) =>
    apiFetch<KecamatanReportsResponse>(
      `/api/v1/regencies/${encodeURIComponent(regencySlug)}/kecamatan/${encodeURIComponent(kecamatanSlug)}`,
    ),

  listReports: (params?: {
    regency?: string;
    kecamatan?: string;
    jalan?: string;
    authority?: string;
    limit?: number;
  }) => apiFetch<ReportListResponse>('/api/v1/reports', { query: params }),

  getReport: (reportId: string) =>
    apiFetch<ReportDetailResponse>(`/api/v1/reports/${encodeURIComponent(reportId)}`),

  getReportTimeline: (reportId: string) =>
    apiFetch<ReportTimelineResponse>(`/api/v1/reports/${encodeURIComponent(reportId)}/timeline`),

  submitEvidence: (reportId: string, payload: FormData | Record<string, unknown>) =>
    apiFetch<{ contribution: CitizenContributionRecord }>(
      `/api/v1/reports/${encodeURIComponent(reportId)}/evidence`,
      { method: 'POST', body: payload },
    ),

  submitDispute: (reportId: string, payload: FormData | Record<string, unknown>) =>
    apiFetch<{ contribution: CitizenContributionRecord }>(
      `/api/v1/reports/${encodeURIComponent(reportId)}/dispute`,
      { method: 'POST', body: payload },
    ),

  listNeedsEvidence: (params?: { regency?: string }) =>
    apiFetch<ReportListResponse>('/api/v1/needs-evidence', { query: params }),

  getNeedsEvidenceItem: (itemId: string) =>
    apiFetch<NeedsEvidenceItemResponse>(`/api/v1/needs-evidence/${encodeURIComponent(itemId)}`),

  contributeNeedsEvidence: (itemId: string, payload: FormData | Record<string, unknown>) =>
    apiFetch<{ contribution: CitizenContributionRecord }>(
      `/api/v1/needs-evidence/${encodeURIComponent(itemId)}/contribute`,
      { method: 'POST', body: payload },
    ),

  listScorecardAuthorities: (params?: { regency?: string }) =>
    apiFetch<{ items: ScorecardAuthority[] }>('/api/v1/scorecard/authorities', { query: params }),

  getScorecardAuthority: (slug: string) =>
    apiFetch<{ authority: ScorecardAuthority }>(
      `/api/v1/scorecard/authorities/${encodeURIComponent(slug)}`,
    ),

  listAuditLog: (
    params?: { regency?: string; limit?: number; since?: string; after_id?: string },
    options?: { signal?: AbortSignal },
  ) =>
    apiFetch<{ items: AuditLogItem[]; total: number }>('/api/v1/audit-log', {
      query: params,
      signal: options?.signal,
    }),
};

export const authApi = {
  login: (email: string, password: string) =>
    apiFetch<LoginResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    }),

  logout: () =>
    apiFetch<{ status: 'logged_out' }>('/api/v1/auth/logout', {
      method: 'POST',
    }),

  me: () => apiFetch<AuthMeResponse>('/api/v1/auth/me'),
};

export const opdApi = {
  getSummary: () => apiFetch<OpdSummaryResponse>('/api/v1/opd/summary'),

  listCases: () => apiFetch<{ items: OpdCaseListItem[] }>('/api/v1/opd/cases'),

  getCaseDetail: (reportId: string) =>
    apiFetch<{ case: OpdCaseDetail }>(`/api/v1/opd/cases/${encodeURIComponent(reportId)}`),

  submitResponse: (reportId: string, payload: FormData | Record<string, unknown>) =>
    apiFetch<{ response: OpdOfficialResponseItem; audit_status: 'pending' }>(
      `/api/v1/opd/cases/${encodeURIComponent(reportId)}/responses`,
      { method: 'POST', body: payload },
    ),

  submitResolution: (reportId: string, payload: FormData | Record<string, unknown>) =>
    apiFetch<{ response: OpdOfficialResponseItem; audit_status: 'pending' }>(
      `/api/v1/opd/cases/${encodeURIComponent(reportId)}/resolve`,
      { method: 'POST', body: payload },
    ),

  getSla: () => apiFetch<OpdSlaResponse>('/api/v1/opd/sla'),

  listEscalations: () => apiFetch<{ items: OpdEscalationItem[] }>('/api/v1/opd/escalations'),
};

export const verifierApi = {
  listQueue: () =>
    apiFetch<{ items: VerifierQueueItem[]; total: number }>('/api/v1/verifier/queue'),

  getQueueItem: (reportId: string) =>
    apiFetch<VerifierQueueDetail>(`/api/v1/verifier/queue/${encodeURIComponent(reportId)}`),

  editQueueItem: (reportId: string, payload: VerifierEditReportPayload) =>
    apiFetch<{ report: VerifierQueueItem }>(
      `/api/v1/verifier/queue/${encodeURIComponent(reportId)}`,
      { method: 'PATCH', body: payload },
    ),

  decideQueueItem: (
    reportId: string,
    payload: { decision: 'approve' | 'hold' | 'reject'; reason: string },
  ) =>
    apiFetch<{ report: VerifierQueueItem }>(
      `/api/v1/verifier/queue/${encodeURIComponent(reportId)}/decision`,
      { method: 'POST', body: payload },
    ),

  listContributions: () =>
    apiFetch<{ items: VerifierContributionItem[]; total: number }>(
      '/api/v1/verifier/contributions',
    ),

  decideContribution: (
    contributionId: string,
    payload: { decision: 'approve' | 'reject'; reason: string },
  ) =>
    apiFetch<{ contribution: VerifierContributionItem }>(
      `/api/v1/verifier/contributions/${encodeURIComponent(contributionId)}/decision`,
      { method: 'POST', body: payload },
    ),

  listFullAuditLog: (
    params?: { limit?: number; since?: string; after_id?: string },
    options?: { signal?: AbortSignal },
  ) =>
    apiFetch<{ items: VerifierAuditLogItem[]; total: number }>('/api/v1/verifier/audit-log', {
      query: params,
      signal: options?.signal,
    }),
};

export const adminApi = {
  listAuthorities: () =>
    apiFetch<{ items: AdminAuthorityWithUsers[] }>('/api/v1/admin/authorities'),

  resetUserPassword: (userId: string, payload: { password: string; reason: string }) =>
    apiFetch<AdminPasswordResetResponse>(
      `/api/v1/admin/users/${encodeURIComponent(userId)}/password`,
      { method: 'PATCH', body: payload },
    ),

  triggerCrawler: (payload: AdminCrawlerTriggerPayload) =>
    apiFetch<AdminCrawlerTriggerResponse>('/api/v1/admin/crawler/trigger', {
      method: 'POST',
      body: payload,
    }),

  listCrawlerHistory: (params?: { limit?: number }) =>
    apiFetch<{ items: AdminCrawlerTriggerItem[] }>('/api/v1/admin/crawler/history', {
      query: params,
    }),

  listFullAuditLog: (
    params?: { limit?: number; since?: string; after_id?: string },
    options?: { signal?: AbortSignal },
  ) =>
    apiFetch<{ items: VerifierAuditLogItem[]; total: number }>('/api/v1/admin/audit-log', {
      query: params,
      signal: options?.signal,
    }),
};
