import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import seedPayloadsRaw from '../data/seed-payloads.json';
import { auditOpdReaction } from '../lib/reactionAudit';
import {
  cleanRegencyName,
  formatRegencyDisplayName,
  normalizeAuthoritySlug,
  normalizeKecamatanSlug,
  normalizeRegencySlug,
} from '../lib/slugs';
import type {
  AuditLogEntry,
  CitizenContribution,
  CoreCaseRecord,
  CoreReportPayload,
  LocationInfo,
  OfficialResponseEntry,
  PublishingDecision,
  SeedRecordRaw,
  SlaStatus,
  UserRole,
} from '../types/core';

const STORAGE_KEY = 'eval_grand_demo_v2';

export interface ActiveSession {
  role: UserRole;
  authorityName?: string;
  authoritySlug?: string;
  actorLabel: string;
}

export interface CoreState {
  cases: CoreCaseRecord[];
  contributions: CitizenContribution[];
  auditLogs: AuditLogEntry[];
  session: ActiveSession;
  appearance: 'light' | 'dark';
}

export interface AuthorityScorecardRow {
  authority_name: string;
  authority_slug: string;
  regency_slugs: string[];
  regency_names: string[];
  total_cases: number;
  substantive_count: number;
  normative_count: number;
  overdue_count: number;
  resolved_count: number;
  disputed_count: number;
  substantive_rate: number;
  median_response_hours: number;
}

function deriveMissingHints(payload: CoreReportPayload): string[] {
  const sec = payload.validations.second;
  const hints: string[] = [];
  if (!sec.location.regency) hints.push('Nama Kota / Kabupaten');
  if (!sec.location.kecamatan) hints.push('Nama Kecamatan');
  if (!sec.location.jalan) hints.push('Nama Jalan / Patokan Lokasi');
  if (!sec.date) hints.push('Tanggal Kejadian');
  if (!sec.sources || sec.sources.length === 0) hints.push('Foto Lapangan / Sumber Pendukung');
  if (hints.length === 0) hints.push('Koroborasi Bukti Lapangan Terkini');
  return hints;
}

function hydrateSeedState(): CoreState {
  const rawList = seedPayloadsRaw as unknown as SeedRecordRaw[];
  const nowMs = Date.now();
  const cases: CoreCaseRecord[] = [];
  const auditLogs: AuditLogEntry[] = [];

  rawList.forEach((item, idx) => {
    const sec = item.payload.validations.second;
    const regencySlug = normalizeRegencySlug(sec.location.regency, sec.location.type);
    const regencyLabel =
      formatRegencyDisplayName(sec.location.regency, sec.location.type) || 'Tidak Teridentifikasi';
    const kecSlug = normalizeKecamatanSlug(sec.location.kecamatan);
    const slaHours = sec.priority_score >= 0.8 ? 24 : 48;

    let slaStatus: SlaStatus = 'on_track';
    let deadlineMs = nowMs + (14 + (idx % 18)) * 3600_000;
    const officialResponses: OfficialResponseEntry[] = [];

    if (item.demo_sla_preset === 'overdue') {
      slaStatus = 'overdue';
      deadlineMs = nowMs - 6.7 * 3600_000;
    } else if (item.demo_sla_preset === 'normative') {
      slaStatus = 'normative';
      deadlineMs = nowMs + 5.5 * 3600_000;
      const firstAuth = sec.authorities[0];
      const msg =
        firstAuth?.response ||
        'Terima kasih atas laporannya, segera kami koordinasikan dengan tim terkait.';
      officialResponses.push({
        id: `resp_${item.report_id}_1`,
        authority_name: firstAuth?.name || 'Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung',
        authority_slug: normalizeAuthoritySlug(
          firstAuth?.name || 'Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung',
        ),
        message: msg,
        created_at: new Date(nowMs - 4 * 3600_000).toISOString(),
        audit: auditOpdReaction(msg),
      });
    } else if (item.demo_sla_preset === 'resolved') {
      slaStatus = 'resolved';
      deadlineMs = nowMs - 12 * 3600_000;
      const firstAuth = sec.authorities[0];
      const msg =
        firstAuth?.response ||
        'Tim Unit PJU Wilayah Barat (PIC: Regu Pemeliharaan 02) telah mengganti 4 titik ballast PJU dan memangkas dahan pohon pada 12 Desember 2026 pukul 14.30 WIB.';
      officialResponses.push({
        id: `resp_${item.report_id}_1`,
        authority_name: firstAuth?.name || 'Dinas Perhubungan Kota Bandung',
        authority_slug: normalizeAuthoritySlug(firstAuth?.name || 'Dinas Perhubungan Kota Bandung'),
        message: msg,
        created_at: new Date(nowMs - 16 * 3600_000).toISOString(),
        audit: auditOpdReaction(msg),
        proof_of_action_note: 'Berita Acara Perbaikan #BA-PJU-1212 & foto lokasi pasca-perbaikan terverifikasi.',
        proof_of_action_media: item.frame_media_urls[0],
        is_resolution: true,
      });
    } else if (item.demo_sla_preset === 'due_process_published') {
      slaStatus = 'on_track';
      deadlineMs = nowMs + 18 * 3600_000;
      const firstAuth = sec.authorities[0];
      const msg =
        'Laporan telah diregistrasi untuk pemeriksaan prosedural awal oleh Satreskrim / Tim Saber Pungli pada 13 Desember 2026 pukul 15.00 WIB (PIC: Unit Tipidkor).';
      officialResponses.push({
        id: `resp_${item.report_id}_1`,
        authority_name: firstAuth?.name || 'Polrestabes Bandung',
        authority_slug: normalizeAuthoritySlug(firstAuth?.name || 'Polrestabes Bandung'),
        message: msg,
        created_at: new Date(nowMs - 20 * 3600_000).toISOString(),
        audit: auditOpdReaction(msg),
        procedural_status: 'Dalam Penyelidikan',
        registration_number: 'LP/B/142/XII/2026/Polrestabes-Bdg',
      });
    } else if (item.demo_sla_preset === 'auto' && sec.publishing_decision === 'auto_publish') {
      // Vary realistic SLA states across real SQLite auto_publish items
      if (idx % 5 === 2) {
        slaStatus = 'overdue';
        deadlineMs = nowMs - (3 + (idx % 9)) * 3600_000;
      } else if (idx % 5 === 3) {
        slaStatus = 'approaching';
        deadlineMs = nowMs + 2.5 * 3600_000;
      } else if (idx % 5 === 4 && sec.authorities[0]) {
        slaStatus = 'resolved';
        deadlineMs = nowMs - 8 * 3600_000;
        const msg = `Tim Satgas ${sec.authorities[0].name} (PIC: Regu Lapangan 01) telah melakukan pembersihan dan normalisasi titik terdampak pada ${sec.date} pukul 16.00 WIB.`;
        officialResponses.push({
          id: `resp_${item.report_id}_1`,
          authority_name: sec.authorities[0].name,
          authority_slug: normalizeAuthoritySlug(sec.authorities[0].name),
          message: msg,
          created_at: new Date(nowMs - 10 * 3600_000).toISOString(),
          audit: auditOpdReaction(msg),
          proof_of_action_note: 'Dokumentasi lapangan pasca-penanganan telah dilampirkan oleh OPD.',
          proof_of_action_media: item.frame_media_urls[0],
          is_resolution: true,
        });
      }
    }

    cases.push({
      report_id: item.report_id,
      regency_slug: regencySlug,
      kecamatan_slug: kecSlug,
      frame_media_urls: item.frame_media_urls,
      payload: item.payload,
      sla_status: slaStatus,
      sla_deadline_at: new Date(deadlineMs).toISOString(),
      sla_hours_limit: slaHours,
      official_responses: officialResponses,
      missing_evidence_hints: deriveMissingHints(item.payload),
      created_at: item.payload.osint.executed_at || new Date(nowMs - 24 * 3600_000).toISOString(),
      updated_at: item.payload.osint.executed_at || new Date(nowMs - 12 * 3600_000).toISOString(),
    });

    const actionMap: Record<PublishingDecision, AuditLogEntry['action']> = {
      auto_publish: 'AUTO_PUBLISH',
      human_verifier: 'QUEUE_VERIFIER',
      needs_more_evidence: 'QUEUE_NEEDS_EVIDENCE',
      reject: 'REJECT',
    };

    auditLogs.push({
      id: `aud_${item.report_id}`,
      timestamp: item.payload.osint.executed_at || new Date(nowMs - idx * 3600_000).toISOString(),
      actor_role: item.demo_sla_preset === 'due_process_published' ? 'VERIFIER' : 'SYSTEM_GATE',
      actor_label:
        item.demo_sla_preset === 'due_process_published'
          ? 'Verifikator Independen #02'
          : 'Tiered Confidence Gate (Jev 1.14)',
      action:
        item.demo_sla_preset === 'due_process_published'
          ? 'VERIFIER_APPROVE'
          : actionMap[sec.publishing_decision],
      report_id: item.report_id,
      regency_slug: regencySlug,
      regency_name: regencyLabel,
      reason: sec.decision_reason,
      internal_only: sec.publishing_decision === 'reject',
    });

    if (slaStatus === 'overdue') {
      auditLogs.push({
        id: `aud_sla_${item.report_id}`,
        timestamp: new Date(deadlineMs + 60_000).toISOString(),
        actor_role: 'SLA_WORKER',
        actor_label: 'Public SLA Clock & Escalation Worker',
        action: 'SLA_OVERDUE_ESCALATION',
        report_id: item.report_id,
        regency_slug: regencySlug,
        regency_name: regencyLabel,
        reason: `SLA ${slaHours} jam terlewati tanpa respon substantif; auto-escalation dikirim ke pimpinan daerah.`,
      });
    }
  });

  // Sort audit logs newest first
  auditLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const contributions: CitizenContribution[] = [
    {
      id: 'ctr_demo_01',
      report_id: 'rep_01jfk9x2',
      type: 'evidence',
      status: 'pending',
      jalan_landmark: 'Jalan Rumah Sakit depan gerbang RSUD Ujungberung',
      observed_date: '2026-12-15',
      note: 'Genangan masih menyisakan lumpur tebal di bahu jalan arah timur sehingga licin untuk pengendara motor.',
      attachment_label: 'foto_lumpur_cinambo_15des.jpg',
      created_at: new Date(nowMs - 2 * 3600_000).toISOString(),
    },
  ];

  return {
    cases,
    contributions,
    auditLogs,
    session: {
      role: 'PUBLIC',
      actorLabel: 'Publik (Warga)',
    },
    appearance: 'light',
  };
}

function loadInitialState(): CoreState {
  if (typeof window === 'undefined') return hydrateSeedState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return hydrateSeedState();
    const parsed = JSON.parse(raw) as CoreState;
    if (!parsed || !Array.isArray(parsed.cases) || parsed.cases.length === 0) {
      return hydrateSeedState();
    }
    return parsed;
  } catch {
    return hydrateSeedState();
  }
}

export interface CoreContextValue {
  state: CoreState;
  setSession: (session: ActiveSession) => void;
  toggleAppearance: () => void;
  resetDemoState: () => void;
  submitOpdResponse: (params: {
    reportId: string;
    authorityName: string;
    message: string;
    markResolved?: boolean;
    proofOfActionNote?: string;
    proceduralStatus?: string;
    registrationNumber?: string;
  }) => { ok: boolean; error?: string; isSubstantive?: boolean };
  submitVerifierDecision: (params: {
    reportId: string;
    decision: 'auto_publish' | 'needs_more_evidence' | 'reject';
    auditReason: string;
    editedContext?: string;
    editedLocation?: LocationInfo;
    editedSensitivityTier?: CoreCaseRecord['payload']['validations']['second']['sensitivity_tier'];
  }) => { ok: boolean; error?: string };
  submitCitizenContribution: (params: {
    reportId: string;
    type: CitizenContribution['type'];
    jalanLandmark?: string;
    observedDate?: string;
    note: string;
    attachmentLabel?: string;
  }) => { ok: boolean; error?: string };
  reviewContribution: (params: {
    contributionId: string;
    approve: boolean;
    reason: string;
  }) => { ok: boolean; error?: string };
  ingestCoreReportPayload: (rawJson: string) => {
    ok: boolean;
    error?: string;
    reportId?: string;
    destinationRoute?: string;
    decision?: PublishingDecision;
  };
  scorecardRows: AuthorityScorecardRow[];
}

const CoreContext = createContext<CoreContextValue | null>(null);

export function CoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CoreState>(loadInitialState);

  useEffect(() => {
    document.documentElement.setAttribute('data-eg-appearance', state.appearance);
  }, [state.appearance]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state]);

  const setSession = (session: ActiveSession) => {
    setState((prev) => ({ ...prev, session }));
  };

  const toggleAppearance = () => {
    setState((prev) => ({
      ...prev,
      appearance: prev.appearance === 'light' ? 'dark' : 'light',
    }));
  };

  const resetDemoState = () => {
    const fresh = hydrateSeedState();
    setState(fresh);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const submitOpdResponse: CoreContextValue['submitOpdResponse'] = ({
    reportId,
    authorityName,
    message,
    markResolved,
    proofOfActionNote,
    proceduralStatus,
    registrationNumber,
  }) => {
    const target = state.cases.find((c) => c.report_id === reportId);
    if (!target) return { ok: false, error: 'Laporan tidak ditemukan.' };
    const isSensitive = target.payload.validations.second.sensitivity_tier === 'sensitive_legal';

    if (markResolved && !isSensitive && !(proofOfActionNote || '').trim()) {
      return {
        ok: false,
        error: 'Untuk menandai Selesai pada kasus Layanan Publik, wajib melampirkan Proof-of-Action.',
      };
    }
    if (isSensitive && markResolved && (!(proceduralStatus || '').trim() || !(registrationNumber || '').trim())) {
      return {
        ok: false,
        error: 'Kasus Sensitif/Hukum wajib mencantumkan Status Prosedural dan Nomor Registrasi resmi.',
      };
    }

    const audit = auditOpdReaction(message);
    if (markResolved && !audit.is_substantive) {
      return {
        ok: false,
        error: 'Tidak dapat menutup kasus dengan respon normatif. Lengkapi rencana aksi, jadwal, dan PIC.',
      };
    }

    const nowIso = new Date().toISOString();
    const entry: OfficialResponseEntry = {
      id: `resp_${Date.now()}`,
      authority_name: authorityName,
      authority_slug: normalizeAuthoritySlug(authorityName),
      message: message.trim(),
      created_at: nowIso,
      audit,
      proof_of_action_note: proofOfActionNote?.trim() || undefined,
      procedural_status: proceduralStatus?.trim() || undefined,
      registration_number: registrationNumber?.trim() || undefined,
      is_resolution: Boolean(markResolved),
    };

    const nextSla: SlaStatus = markResolved
      ? 'resolved'
      : audit.is_substantive
        ? 'on_track'
        : 'normative';

    setState((prev) => ({
      ...prev,
      cases: prev.cases.map((c) =>
        c.report_id === reportId
          ? {
              ...c,
              sla_status: nextSla,
              official_responses: [...c.official_responses, entry],
              updated_at: nowIso,
            }
          : c,
      ),
      auditLogs: [
        {
          id: `aud_${Date.now()}`,
          timestamp: nowIso,
          actor_role: 'OPD_RESPONDER',
          actor_label: authorityName,
          action: markResolved ? 'OPD_RESOLVE' : 'OPD_RESPONSE',
          report_id: reportId,
          regency_slug: target.regency_slug,
          regency_name:
            formatRegencyDisplayName(
              target.payload.validations.second.location.regency,
              target.payload.validations.second.location.type,
            ) || 'Tidak Teridentifikasi',
          reason: markResolved
            ? `Kasus ditandai Selesai oleh ${authorityName} dengan ${isSensitive ? `Status Prosedural (${registrationNumber})` : 'Proof-of-Action'}.`
            : `${audit.label} — ${authorityName}`,
        },
        ...prev.auditLogs,
      ],
    }));

    return { ok: true, isSubstantive: audit.is_substantive };
  };

  const submitVerifierDecision: CoreContextValue['submitVerifierDecision'] = ({
    reportId,
    decision,
    auditReason,
    editedContext,
    editedLocation,
    editedSensitivityTier,
  }) => {
    if (!auditReason.trim() || auditReason.trim().length < 10) {
      return { ok: false, error: 'Alasan audit publik wajib diisi minimal 10 karakter.' };
    }
    const target = state.cases.find((c) => c.report_id === reportId);
    if (!target) return { ok: false, error: 'Laporan tidak ditemukan.' };

    const nowIso = new Date().toISOString();
    const rawLoc = editedLocation || target.payload.validations.second.location;
    const cleanedRegency = cleanRegencyName(rawLoc.regency || '');
    const nextLoc: LocationInfo = {
      provinsi: (rawLoc.provinsi || '').trim(),
      regency: cleanedRegency,
      type: cleanedRegency ? rawLoc.type || null : null,
      kecamatan: (rawLoc.kecamatan || '').trim(),
      jalan: (rawLoc.jalan || '').trim(),
    };
    const nextRegencySlug = normalizeRegencySlug(nextLoc.regency, nextLoc.type);
    const nextRegencyName =
      formatRegencyDisplayName(nextLoc.regency, nextLoc.type) || 'Tidak Teridentifikasi';
    const nextKecSlug = normalizeKecamatanSlug(nextLoc.kecamatan);

    const action: AuditLogEntry['action'] =
      decision === 'auto_publish'
        ? 'VERIFIER_APPROVE'
        : decision === 'needs_more_evidence'
          ? 'VERIFIER_HOLD'
          : 'VERIFIER_REJECT';

    setState((prev) => ({
      ...prev,
      cases: prev.cases.map((c) => {
        if (c.report_id !== reportId) return c;
        return {
          ...c,
          regency_slug: nextRegencySlug,
          kecamatan_slug: nextKecSlug,
          updated_at: nowIso,
          payload: {
            ...c.payload,
            validations: {
              ...c.payload.validations,
              second: {
                ...c.payload.validations.second,
                context: editedContext?.trim() || c.payload.validations.second.context,
                location: nextLoc,
                sensitivity_tier:
                  editedSensitivityTier || c.payload.validations.second.sensitivity_tier,
                publishing_decision: decision,
                decision_reason: auditReason.trim(),
              },
            },
          },
        };
      }),
      auditLogs: [
        {
          id: `aud_${Date.now()}`,
          timestamp: nowIso,
          actor_role: 'VERIFIER',
          actor_label: state.session.actorLabel || 'Verifikator Independen',
          action,
          report_id: reportId,
          regency_slug: nextRegencySlug,
          regency_name: nextRegencyName,
          reason: auditReason.trim(),
          internal_only: decision === 'reject',
        },
        ...prev.auditLogs,
      ],
    }));

    return { ok: true };
  };

  const submitCitizenContribution: CoreContextValue['submitCitizenContribution'] = ({
    reportId,
    type,
    jalanLandmark,
    observedDate,
    note,
    attachmentLabel,
  }) => {
    if (!note.trim() || note.trim().length < 10) {
      return { ok: false, error: 'Catatan faktual wajib diisi minimal 10 karakter.' };
    }
    if (type === 'dispute' && !(attachmentLabel || '').trim()) {
      return { ok: false, error: 'Sanggah Penyelesaian wajib melampirkan bukti foto kondisi lapangan terkini.' };
    }
    const nowIso = new Date().toISOString();
    const item: CitizenContribution = {
      id: `ctr_${Date.now()}`,
      report_id: reportId,
      type,
      status: 'pending',
      jalan_landmark: jalanLandmark?.trim() || undefined,
      observed_date: observedDate || undefined,
      note: note.trim(),
      attachment_label: attachmentLabel?.trim() || undefined,
      created_at: nowIso,
    };

    setState((prev) => ({
      ...prev,
      contributions: [item, ...prev.contributions],
    }));

    return { ok: true };
  };

  const reviewContribution: CoreContextValue['reviewContribution'] = ({
    contributionId,
    approve,
    reason,
  }) => {
    if (!reason.trim()) return { ok: false, error: 'Alasan moderasi wajib diisi.' };
    const contrib = state.contributions.find((c) => c.id === contributionId);
    if (!contrib) return { ok: false, error: 'Kontribusi tidak ditemukan.' };
    const targetCase = state.cases.find((c) => c.report_id === contrib.report_id);
    const nowIso = new Date().toISOString();

    setState((prev) => ({
      ...prev,
      contributions: prev.contributions.map((c) =>
        c.id === contributionId
          ? {
              ...c,
              status: approve ? 'approved' : 'rejected',
              reviewed_at: nowIso,
              reviewer_reason: reason.trim(),
            }
          : c,
      ),
      cases: prev.cases.map((c) => {
        if (c.report_id !== contrib.report_id || !approve) return c;
        if (contrib.type === 'dispute') {
          return {
            ...c,
            sla_status: 'disputed',
            sla_deadline_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
            updated_at: nowIso,
          };
        }
        return {
          ...c,
          updated_at: nowIso,
          payload: {
            ...c.payload,
            validations: {
              ...c.payload.validations,
              second: {
                ...c.payload.validations.second,
                location: {
                  ...c.payload.validations.second.location,
                  jalan:
                    contrib.jalan_landmark || c.payload.validations.second.location.jalan,
                },
                context: `${c.payload.validations.second.context} [Bukti Warga Terverifikasi: ${contrib.note}]`,
              },
            },
          },
        };
      }),
      auditLogs: [
        {
          id: `aud_${Date.now()}`,
          timestamp: nowIso,
          actor_role: 'VERIFIER',
          actor_label: state.session.actorLabel || 'Verifikator Independen',
          action:
            approve && contrib.type === 'dispute'
              ? 'SLA_REOPENED_DISPUTE'
              : approve
                ? 'CONTRIBUTION_APPROVED'
                : 'CONTRIBUTION_REJECTED',
          report_id: contrib.report_id,
          regency_slug: targetCase?.regency_slug || 'kota-bandung',
          regency_name:
            formatRegencyDisplayName(
              targetCase?.payload.validations.second.location.regency,
              targetCase?.payload.validations.second.location.type,
            ) || 'Kota Bandung',
          reason: reason.trim(),
        },
        ...prev.auditLogs,
      ],
    }));

    return { ok: true };
  };

  const ingestCoreReportPayload: CoreContextValue['ingestCoreReportPayload'] = (rawJson) => {
    let parsed: CoreReportPayload;
    try {
      parsed = JSON.parse(rawJson) as CoreReportPayload;
    } catch {
      return { ok: false, error: 'JSON tidak valid. Pastikan format sesuai output second_validate.py.' };
    }
    if (!parsed?.post || !parsed?.validations?.second || !parsed?.osint) {
      return {
        ok: false,
        error: 'Struktur CoreReportPayload tidak lengkap (wajib memiliki post, validations.second, dan osint).',
      };
    }

    const sec = parsed.validations.second;
    const reportId = `rep_ing_${Date.now().toString(36)}`;
    const normalizedLocation: LocationInfo = {
      provinsi: (sec.location?.provinsi || '').trim(),
      regency: cleanRegencyName(sec.location?.regency || ''),
      type: sec.location?.regency ? sec.location?.type ?? null : null,
      kecamatan: (sec.location?.kecamatan || '').trim(),
      jalan: (sec.location?.jalan || '').trim(),
    };
    sec.location = normalizedLocation;
    const regencySlug = normalizeRegencySlug(normalizedLocation.regency, normalizedLocation.type);
    const regencyName =
      formatRegencyDisplayName(normalizedLocation.regency, normalizedLocation.type) ||
      'Tidak Teridentifikasi';
    const kecSlug = normalizeKecamatanSlug(normalizedLocation.kecamatan);
    const nowIso = new Date().toISOString();
    const slaHours = sec.priority_score >= 0.8 ? 24 : 48;

    const newCase: CoreCaseRecord = {
      report_id: reportId,
      regency_slug: regencySlug,
      kecamatan_slug: kecSlug,
      frame_media_urls: ['/demo-media/demo_normative_road.jpg'],
      payload: parsed,
      sla_status: 'on_track',
      sla_deadline_at: new Date(Date.now() + slaHours * 3600_000).toISOString(),
      sla_hours_limit: slaHours,
      official_responses: [],
      missing_evidence_hints: deriveMissingHints(parsed),
      created_at: nowIso,
      updated_at: nowIso,
    };

    const actionMap: Record<PublishingDecision, AuditLogEntry['action']> = {
      auto_publish: 'AUTO_PUBLISH',
      human_verifier: 'QUEUE_VERIFIER',
      needs_more_evidence: 'QUEUE_NEEDS_EVIDENCE',
      reject: 'REJECT',
    };

    setState((prev) => ({
      ...prev,
      cases: [newCase, ...prev.cases],
      auditLogs: [
        {
          id: `aud_ing_${Date.now()}`,
          timestamp: nowIso,
          actor_role: 'SYSTEM_GATE',
          actor_label: 'Live Ingest -> Tiered Gate (Jev 1.14)',
          action: actionMap[sec.publishing_decision],
          report_id: reportId,
          regency_slug: regencySlug,
          regency_name: regencyName,
          reason: sec.decision_reason || `Ingested with decision=${sec.publishing_decision}`,
          internal_only: sec.publishing_decision === 'reject',
        },
        ...prev.auditLogs,
      ],
    }));

    const dest =
      sec.publishing_decision === 'auto_publish'
        ? `/reports/${reportId}`
        : sec.publishing_decision === 'human_verifier'
          ? `/verifier/review/${reportId}`
          : sec.publishing_decision === 'needs_more_evidence'
            ? '/needs-evidence'
            : '/verifier/audit';

    return {
      ok: true,
      reportId,
      destinationRoute: dest,
      decision: sec.publishing_decision,
    };
  };

  const scorecardRows = useMemo<AuthorityScorecardRow[]>(() => {
    const map = new Map<
      string,
      {
        name: string;
        slug: string;
        regencySlugs: Set<string>;
        regencyNames: Set<string>;
        total: number;
        substantive: number;
        normative: number;
        overdue: number;
        resolved: number;
        disputed: number;
      }
    >();

    for (const c of state.cases) {
      if (c.payload.validations.second.publishing_decision !== 'auto_publish') continue;
      const loc = c.payload.validations.second.location;
      const regName = formatRegencyDisplayName(loc.regency, loc.type);
      for (const auth of c.payload.validations.second.authorities) {
        const slug = normalizeAuthoritySlug(auth.name);
        if (!map.has(slug)) {
          map.set(slug, {
            name: auth.name,
            slug,
            regencySlugs: new Set(),
            regencyNames: new Set(),
            total: 0,
            substantive: 0,
            normative: 0,
            overdue: 0,
            resolved: 0,
            disputed: 0,
          });
        }
        const row = map.get(slug)!;
        if (c.regency_slug && c.regency_slug !== 'lainnya') {
          row.regencySlugs.add(c.regency_slug);
        }
        if (regName) {
          row.regencyNames.add(regName);
        }
        row.total += 1;
        if (c.sla_status === 'overdue') row.overdue += 1;
        if (c.sla_status === 'resolved') row.resolved += 1;
        if (c.sla_status === 'disputed') row.disputed += 1;

        const authReplies = c.official_responses.filter((r) => r.authority_slug === slug);
        if (authReplies.some((r) => r.audit.is_substantive)) {
          row.substantive += 1;
        } else if (authReplies.length > 0 || c.sla_status === 'normative') {
          row.normative += 1;
        }
      }
    }

    return Array.from(map.values())
      .map((r) => ({
        authority_name: r.name,
        authority_slug: r.slug,
        regency_slugs: Array.from(r.regencySlugs),
        regency_names: Array.from(r.regencyNames),
        total_cases: r.total,
        substantive_count: r.substantive,
        normative_count: r.normative,
        overdue_count: r.overdue,
        resolved_count: r.resolved,
        disputed_count: r.disputed,
        substantive_rate: r.total > 0 ? Math.round((r.substantive / r.total) * 100) : 0,
        median_response_hours: Math.max(4, Math.round(28 - (r.substantive / Math.max(1, r.total)) * 18)),
      }))
      .sort((a, b) => b.total_cases - a.total_cases);
  }, [state.cases]);

  return (
    <CoreContext.Provider
      value={{
        state,
        setSession,
        toggleAppearance,
        resetDemoState,
        submitOpdResponse,
        submitVerifierDecision,
        submitCitizenContribution,
        reviewContribution,
        ingestCoreReportPayload,
        scorecardRows,
      }}
    >
      {children}
    </CoreContext.Provider>
  );
}

export function useCore(): CoreContextValue {
  const ctx = useContext(CoreContext);
  if (!ctx) throw new Error('useCore must be used inside CoreProvider');
  return ctx;
}
