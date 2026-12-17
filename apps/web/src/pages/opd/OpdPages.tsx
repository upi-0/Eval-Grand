import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Paperclip,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { CategoryPill } from '../../components/civic/CategoryPill';
import { EvidenceGallery } from '../../components/civic/EvidenceGallery';
import { PIIRedactedText } from '../../components/civic/PIIRedactedText';
import { PriorityScoreMeter } from '../../components/civic/PriorityScoreMeter';
import { PublicSLAClock } from '../../components/civic/PublicSLAClock';
import { ReactionAuditCallout } from '../../components/civic/ReactionAuditCallout';
import { ApiError, opdApi } from '../../lib/apiClient';
import { useAuth } from '../../store/authStore';
import type {
  OpdCaseDetail,
  OpdCaseListItem,
  OpdEscalationItem,
  OpdScorecardSummary,
  OpdSlaResponse,
  OpdSummaryResponse,
} from '../../types/api';

function extractScorecardMetrics(sc: OpdScorecardSummary | null | undefined) {
  if (!sc) {
    return {
      authorityName: null as string | null,
      totalCases: 0,
      substantiveRate: 0,
      normativeCount: 0,
      overdueCount: 0,
      resolvedCount: 0,
      disputedCount: 0,
      medianResponseHours: null as number | null,
    };
  }
  const rawRate = sc.substantiveRate ?? sc.substantive_rate ?? 0;
  const rawMedian = sc.medianResponseHours ?? sc.median_response_hours ?? null;
  const medianNum = rawMedian !== null && rawMedian !== undefined ? Number(rawMedian) : null;

  return {
    authorityName: sc.authorityName ?? sc.authority_name ?? null,
    totalCases: Number(sc.totalCases ?? sc.total_cases ?? 0),
    substantiveRate: Math.round(Number(rawRate) || 0),
    normativeCount: Number(sc.normativeCount ?? sc.normative_count ?? 0),
    overdueCount: Number(sc.overdueCount ?? sc.overdue_count ?? 0),
    resolvedCount: Number(sc.resolvedCount ?? sc.resolved_count ?? 0),
    disputedCount: Number(sc.disputedCount ?? sc.disputed_count ?? 0),
    medianResponseHours: medianNum !== null && Number.isFinite(medianNum) ? medianNum : null,
  };
}

export function OpdInboxPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<OpdSummaryResponse | null>(null);
  const [allCases, setAllCases] = useState<OpdCaseListItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, casesRes] = await Promise.all([
        opdApi.getSummary(),
        opdApi.listCases(),
      ]);
      setSummary(summaryRes);
      setAllCases(casesRes.items);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Gagal memuat kotak masuk OPD. Silakan coba lagi.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  const cases = useMemo(() => {
    const rank = (s: string) => {
      if (s === 'overdue' || s === 'disputed') return 0;
      if (s === 'normative') return 1;
      if (s === 'approaching') return 2;
      if (s === 'on_track') return 3;
      return 4;
    };
    return allCases
      .filter((c) => !statusFilter || c.sla_status === statusFilter)
      .sort((a, b) => {
        if (rank(a.sla_status) !== rank(b.sla_status)) {
          return rank(a.sla_status) - rank(b.sla_status);
        }
        return b.priority_score - a.priority_score;
      });
  }, [allCases, statusFilter]);

  const overdueCount = useMemo(
    () => allCases.filter((c) => c.sla_status === 'overdue' || c.sla_status === 'disputed').length,
    [allCases],
  );

  const metrics = extractScorecardMetrics(summary?.scorecard);
  const authorityLabel = summary?.authority_name || user?.authority_name || 'OPD Responder';

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Kotak Masuk Tindak Lanjut OPD</h1>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Tiket tervalidasi untuk <strong>{authorityLabel}</strong> yang dirutekan berdasarkan
            kewenangan wilayah dan skor prioritas risiko.
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            className="eg-select"
            style={{ width: 'auto' }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter status tiket OPD"
          >
            <option value="">Semua Status</option>
            <option value="overdue">Overdue / Unanswered</option>
            <option value="disputed">Disanggah Warga</option>
            <option value="normative">Respon Normatif</option>
            <option value="approaching">Mendekati Batas</option>
            <option value="on_track">On Track</option>
            <option value="resolved">Selesai</option>
          </select>
          <Button
            label={loading ? 'Memuat...' : 'Muat Ulang'}
            variant="secondary"
            size="sm"
            disabled={loading}
            onClick={() => void loadInbox()}
          />
        </div>
      </div>

      {/* Summary KPI Grid */}
      {summary && (
        <div className="eg-kpi-grid">
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Total Kasus</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700 }}>
              {metrics.totalCases || allCases.length}
            </div>
          </div>
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Respon Substantif</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-teal-ink)' }}>
              {metrics.substantiveRate}%
            </div>
          </div>
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Overdue / Disanggah</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-error-ink)' }}>
              {overdueCount}
            </div>
          </div>
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Audit AI Pending</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-info-ink)' }}>
              {summary.pending_audits}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--eg-error-tint)',
            border: '1px solid var(--eg-error-border)',
            color: 'var(--eg-error-ink)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
          }}
        >
          <AlertTriangle size={16} strokeWidth={1.75} />
          <span>{error}</span>
        </div>
      )}

      {overdueCount > 0 && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--eg-error-tint)',
            border: '1px solid var(--eg-error-border)',
            color: 'var(--eg-error-ink)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <ShieldAlert size={16} strokeWidth={1.75} />
          <span>
            {overdueCount} laporan melewati tenggat SLA (Overdue / Disanggah) dan memerlukan tindak
            lanjut segera.
          </span>
        </div>
      )}

      <div className="eg-table-wrap">
        <table className="eg-table eg-table-compact">
          <thead>
            <tr>
              <th>ID &amp; Lokasi</th>
              <th>Ringkasan Kejadian</th>
              <th>Prioritas</th>
              <th>Status SLA</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading && allCases.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-secondary)' }}>
                  Memuat daftar kasus OPD...
                </td>
              </tr>
            ) : (
              <>
                {cases.map((c) => {
                  const isOverdue = c.sla_status === 'overdue' || c.sla_status === 'disputed';
                  const locationText = [c.kecamatan, c.regency_display]
                    .filter((part) => Boolean(part && part.trim()))
                    .join(', ');
                  return (
                    <tr
                      key={c.id}
                      style={{
                        borderLeft: isOverdue ? '3px solid var(--color-error)' : undefined,
                      }}
                    >
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div className="eg-mono" style={{ fontWeight: 700, fontSize: 12 }}>
                          {c.public_id}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                          {locationText || c.jalan || '—'}
                        </div>
                      </td>
                      <td style={{ maxWidth: 420 }}>
                        <div style={{ fontSize: 13 }}>
                          <PIIRedactedText text={c.context} clampLines={2} />
                        </div>
                        {c.categories && c.categories.length > 0 && (
                          <div style={{ display: 'flex', gap: 5, marginTop: 4, flexWrap: 'wrap' }}>
                            {c.categories.slice(0, 2).map((cat) => (
                              <CategoryPill key={cat} category={cat} />
                            ))}
                          </div>
                        )}
                      </td>
                      <td>
                        <PriorityScoreMeter score={Number(c.priority_score) || 0} compact />
                      </td>
                      <td>
                        <PublicSLAClock status={c.sla_status} deadlineIso={c.sla_deadline_at} compact />
                      </td>
                      <td>
                        <Link
                          to={`/opd/cases/${c.public_id}`}
                          style={{ fontWeight: 600, fontSize: 12.5, whiteSpace: 'nowrap' }}
                        >
                          Buka Dossier →
                        </Link>
                      </td>
                    </tr>
                  );
                })}
                {cases.length === 0 && !loading && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-secondary)' }}>
                      Tidak ada tiket aktif untuk filter status ini.
                    </td>
                  </tr>
                )}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function OpdCaseDossierPage() {
  const { report_id = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [caseDetail, setCaseDetail] = useState<OpdCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [message, setMessage] = useState('');
  const [markResolved, setMarkResolved] = useState(false);
  const [proofNote, setProofNote] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [procStatus, setProcStatus] = useState('Dalam Penyelidikan');
  const [regNumber, setRegNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const fetchCase = useCallback(
    async (silent = false) => {
      if (!report_id) return;
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const res = await opdApi.getCaseDetail(report_id);
        setCaseDetail(res.case);
        setLoadError(null);
      } catch (err) {
        if (!silent) {
          setLoadError(
            err instanceof ApiError
              ? err.message
              : 'Gagal memuat detail dossier kasus.',
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [report_id],
  );

  useEffect(() => {
    void fetchCase(false);
  }, [fetchCase]);

  const hasPendingAudit = useMemo(
    () => Boolean(caseDetail?.official_responses.some((r) => r.auditStatus === 'pending')),
    [caseDetail],
  );

  // Poll every 5s while any official response has auditStatus === 'pending'
  useEffect(() => {
    if (!hasPendingAudit || !report_id) return;
    const timer = window.setInterval(() => {
      void fetchCase(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [hasPendingAudit, report_id, fetchCase]);

  if (loading) {
    return (
      <div className="eg-container-wide">
        <div className="eg-surface" style={{ padding: 24, color: 'var(--color-text-secondary)', fontSize: 13.5 }}>
          Memuat dossier operasional kasus...
        </div>
      </div>
    );
  }

  if (loadError || !caseDetail) {
    return (
      <div className="eg-container-wide">
        <div className="eg-surface" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ color: 'var(--eg-error-ink)', fontWeight: 700 }}>
            {loadError || 'Dossier tidak ditemukan.'}
          </div>
          <Link to="/opd" style={{ fontSize: 13, fontWeight: 600 }}>
            ← Kembali ke Kotak Masuk OPD
          </Link>
        </div>
      </div>
    );
  }

  const isSensitive = caseDetail.sensitivity_tier === 'sensitive_legal';
  const activeAuthority =
    user?.authority_name || caseDetail.authorities?.[0]?.name || 'OPD Responder';

  const mediaUrls = caseDetail.frames
    .map((f) => f.url)
    .filter((u): u is string => Boolean(u));

  const headingPrimary =
    caseDetail.location?.jalan || caseDetail.jalan || caseDetail.location?.kecamatan || caseDetail.public_id;
  const headingSecondary = [
    caseDetail.location?.kecamatan && caseDetail.location.kecamatan !== headingPrimary
      ? caseDetail.location.kecamatan
      : '',
    caseDetail.location?.regency_display,
    caseDetail.location?.provinsi,
  ]
    .filter(Boolean)
    .join(', ');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedMsg = message.trim();
    if (trimmedMsg.length < 10) {
      setFeedback({ ok: false, text: 'Tanggapan resmi minimal 10 karakter.' });
      return;
    }

    if (markResolved && !isSensitive && !proofNote.trim() && !proofFile) {
      setFeedback({
        ok: false,
        text: 'Untuk menandai kasus selesai, lengkapi catatan atau lampiran foto Proof-of-Action.',
      });
      return;
    }

    setSubmitting(true);
    try {
      let payload: FormData | Record<string, unknown>;
      if (proofFile) {
        const fd = new FormData();
        fd.append('message', trimmedMsg);
        if (proofNote.trim()) {
          fd.append('proof_of_action_note', proofNote.trim());
        }
        fd.append('proof_of_action_media', proofFile);
        if (markResolved && isSensitive) {
          fd.append('procedural_status', procStatus);
          if (regNumber.trim()) {
            fd.append('registration_number', regNumber.trim());
          }
        }
        payload = fd;
      } else {
        payload = {
          message: trimmedMsg,
          proof_of_action_note: proofNote.trim() || null,
          procedural_status: markResolved && isSensitive ? procStatus : null,
          registration_number: markResolved && isSensitive && regNumber.trim() ? regNumber.trim() : null,
        };
      }

      if (markResolved) {
        await opdApi.submitResolution(caseDetail.public_id, payload);
      } else {
        await opdApi.submitResponse(caseDetail.public_id, payload);
      }

      setFeedback({
        ok: true,
        text: 'Tanggapan diterima (202 Accepted) dan masuk antrean AI Reaction Quality Audit (Pending). Status akan diperbarui otomatis.',
      });
      setMessage('');
      setProofNote('');
      setProofFile(null);
      setRegNumber('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      await fetchCase(true);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Gagal mengirim tanggapan resmi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <Link
          to="/opd"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 600 }}
        >
          <ArrowLeft size={14} strokeWidth={1.75} />
          Kembali ke Kotak Masuk OPD
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {hasPendingAudit && (
            <span
              className="eg-mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11.5,
                color: 'var(--eg-info-ink)',
                background: 'var(--eg-info-tint)',
                border: '1px solid var(--eg-info-border)',
                padding: '3px 8px',
                borderRadius: 'var(--radius-inner)',
              }}
            >
              <RefreshCw size={12} strokeWidth={1.75} />
              Memantau hasil Audit AI (setiap 5 detik)...
            </span>
          )}
          <Link to={`/reports/${caseDetail.public_id}`} style={{ fontSize: 12.5, fontWeight: 600 }}>
            Lihat Thread Publik (/reports/{caseDetail.public_id}) →
          </Link>
        </div>
      </div>

      <div className="eg-opd-split">
        {/* Left: Operational Dossier + OCR */}
        <div className="eg-surface" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
            <span className="eg-mono" style={{ fontSize: 12, fontWeight: 700 }}>
              {caseDetail.public_id}
            </span>
            <PublicSLAClock status={caseDetail.sla_status} deadlineIso={caseDetail.sla_deadline_at} compact />
          </div>

          <h1 style={{ fontSize: 19, fontWeight: 800 }}>
            {headingPrimary}
            {headingSecondary ? ` — ${headingSecondary}` : ''}
          </h1>

          {caseDetail.categories && caseDetail.categories.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {caseDetail.categories.map((cat) => (
                <CategoryPill key={cat} category={cat} />
              ))}
            </div>
          )}

          <div className="eg-prose" style={{ fontSize: 14 }}>
            <PIIRedactedText text={caseDetail.context} />
          </div>

          <PriorityScoreMeter score={Number(caseDetail.priority_score) || 0} />

          {/* OPD sees OCR transcripts */}
          <EvidenceGallery mediaUrls={mediaUrls} frames={caseDetail.frames} showOcr />

          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>
              Riwayat Tanggapan ({caseDetail.official_responses.length})
            </div>
            {caseDetail.official_responses.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
                Belum ada balasan resmi dari instansi.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {caseDetail.official_responses.map((r) => (
                  <div
                    key={r.id}
                    className="eg-surface-muted"
                    style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 6,
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 700 }}>
                        {activeAuthority}
                        {r.isResolution && (
                          <span
                            className="eg-mono"
                            style={{
                              marginLeft: 8,
                              fontSize: 10.5,
                              padding: '1px 6px',
                              borderRadius: 'var(--radius-inner)',
                              background: 'var(--eg-success-tint)',
                              color: 'var(--eg-success-ink)',
                              border: '1px solid var(--eg-success-border)',
                            }}
                          >
                            USULAN PENYELESAIAN
                          </span>
                        )}
                      </div>
                      <span className="eg-mono" style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                        {new Date(r.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>

                    <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{r.message}</div>

                    {(r.proofOfActionNote || r.proceduralStatus || r.registrationNumber) && (
                      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                        {r.proofOfActionNote && (
                          <div>
                            <strong>Proof-of-Action:</strong> {r.proofOfActionNote}
                          </div>
                        )}
                        {r.proceduralStatus && (
                          <div>
                            <strong>Status Prosedural:</strong> {r.proceduralStatus}
                            {r.registrationNumber ? ` · No. Reg: ${r.registrationNumber}` : ''}
                          </div>
                        )}
                      </div>
                    )}

                    {r.proof_of_action_media_url && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <a
                          href={r.proof_of_action_media_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontSize: 12, fontWeight: 600 }}
                        >
                          Lihat Lampiran Foto Proof-of-Action ↗
                        </a>
                        <img
                          src={r.proof_of_action_media_url}
                          alt="Lampiran Proof-of-Action OPD"
                          style={{
                            maxWidth: 260,
                            maxHeight: 160,
                            objectFit: 'cover',
                            borderRadius: 'var(--radius-inner)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      </div>
                    )}

                    <ReactionAuditCallout response={r} compact />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: AI-Audited Official Response Composer */}
        <form
          onSubmit={handleSubmit}
          className="eg-surface"
          style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12, position: 'sticky', top: 72 }}
        >
          <div>
            <h2 style={{ fontSize: 16, fontWeight: 700 }}>Composer Tindak Lanjut Resmi</h2>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Atas nama: <strong>{activeAuthority}</strong>
            </div>
          </div>

          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
            Sertakan rencana aksi nyata, jadwal pengerjaan, serta unit/PIC yang bertanggung jawab agar
            lolos <strong>AI Reaction Quality Audit</strong> secara asinkron.
          </div>

          <textarea
            className="eg-textarea"
            value={message}
            disabled={submitting}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Tuliskan rencana aksi nyata, jadwal pengerjaan, dan unit/PIC yang bertanggung jawab (minimal 10 karakter)..."
            style={{ minHeight: 120 }}
          />

          {/* Closure / Due Process & Proof-of-Action Controls */}
          <div className="eg-surface-muted" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={markResolved}
                disabled={submitting}
                onChange={(e) => setMarkResolved(e.target.checked)}
              />
              {isSensitive
                ? 'Catat Status Prosedural Resmi (Due Process Exception)'
                : 'Tandai Kasus Selesai (Wajib Proof-of-Action)'}
            </label>

            {(!isSensitive || !markResolved) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <input
                  className="eg-input"
                  value={proofNote}
                  disabled={submitting}
                  onChange={(e) => setProofNote(e.target.value)}
                  placeholder={
                    markResolved
                      ? 'Ringkasan Proof-of-Action (mis. No. Berita Acara & hasil perbaikan lapangan)'
                      : 'Catatan bukti pendukung / nomor surat tugas (opsional)'
                  }
                />

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <label
                    htmlFor="opd-proof-file"
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: 'var(--color-text-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <Paperclip size={13} strokeWidth={1.75} />
                    Lampiran Foto Proof-of-Action {markResolved ? '(Disarankan)' : '(Opsional)'}
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      id="opd-proof-file"
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      disabled={submitting}
                      onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                      style={{ fontSize: 12, maxWidth: '100%' }}
                    />
                    {proofFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setProofFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 11.5,
                          padding: '2px 7px',
                          borderRadius: 'var(--radius-inner)',
                          border: '1px solid var(--color-border)',
                          background: 'var(--color-background-surface)',
                          color: 'var(--color-text-secondary)',
                          cursor: 'pointer',
                        }}
                      >
                        <X size={12} /> Hapus
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {markResolved && isSensitive && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <select
                  className="eg-select"
                  value={procStatus}
                  disabled={submitting}
                  onChange={(e) => setProcStatus(e.target.value)}
                >
                  <option value="Dalam Penyelidikan">Dalam Penyelidikan</option>
                  <option value="Dalam Pemeriksaan Inspektorat">Dalam Pemeriksaan Inspektorat</option>
                  <option value="Selesai Prosedural">Selesai Prosedural</option>
                </select>
                <input
                  className="eg-input eg-mono"
                  value={regNumber}
                  disabled={submitting}
                  onChange={(e) => setRegNumber(e.target.value)}
                  placeholder="No. Registrasi (mis. LP/B/145/XII/2026)"
                />
              </div>
            )}
          </div>

          {feedback && (
            <div
              role="status"
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-element)',
                background: feedback.ok ? 'var(--eg-success-tint)' : 'var(--eg-error-tint)',
                border: `1px solid ${feedback.ok ? 'var(--eg-success-border)' : 'var(--eg-error-border)'}`,
                color: feedback.ok ? 'var(--eg-success-ink)' : 'var(--eg-error-ink)',
                fontSize: 12.5,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {feedback.ok ? (
                <CheckCircle2 size={15} strokeWidth={1.75} style={{ flexShrink: 0 }} />
              ) : (
                <AlertTriangle size={15} strokeWidth={1.75} style={{ flexShrink: 0 }} />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button label="Batal" variant="ghost" size="md" onClick={() => navigate('/opd')} />
            <Button
              label={
                submitting
                  ? 'Mengirim...'
                  : markResolved
                    ? 'Kirim Penyelesaian & Audit AI'
                    : 'Publikasikan Tanggapan Resmi'
              }
              variant="primary"
              size="md"
              type="submit"
              disabled={submitting}
            />
          </div>
        </form>
      </div>
    </div>
  );
}

export function OpdSlaPage() {
  const { user } = useAuth();
  const [slaData, setSlaData] = useState<OpdSlaResponse | null>(null);
  const [escalations, setEscalations] = useState<OpdEscalationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSla = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [slaRes, escRes] = await Promise.all([
        opdApi.getSla(),
        opdApi.listEscalations(),
      ]);
      setSlaData(slaRes);
      setEscalations(escRes.items);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Gagal memuat data SLA & eskalasi instansi.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSla();
  }, [loadSla]);

  const metrics = extractScorecardMetrics(slaData?.scorecard);
  const authorityName = metrics.authorityName || user?.authority_name || 'OPD Responder';

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Monitor SLA &amp; Eskalasi Instansi</h1>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Ringkasan kepatuhan SLA untuk <strong>{authorityName}</strong>.
          </div>
        </div>
        <Button
          label={loading ? 'Memuat...' : 'Muat Ulang'}
          variant="secondary"
          size="sm"
          disabled={loading}
          onClick={() => void loadSla()}
        />
      </div>

      {error && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--eg-error-tint)',
            border: '1px solid var(--eg-error-border)',
            color: 'var(--eg-error-ink)',
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      {slaData && (
        <div className="eg-kpi-grid">
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Total Kasus</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700 }}>
              {metrics.totalCases}
            </div>
          </div>
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Respon Substantif</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-teal-ink)' }}>
              {metrics.substantiveRate}%
            </div>
          </div>
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Flag Normatif</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-warning-ink)' }}>
              {metrics.normativeCount}
            </div>
          </div>
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Overdue / Eskalasi</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-error-ink)' }}>
              {metrics.overdueCount}
            </div>
          </div>
        </div>
      )}

      {/* Active SLA Cases */}
      <div className="eg-surface" style={{ padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Clock size={15} strokeWidth={1.75} />
            Kasus SLA Aktif ({slaData?.active_cases.length ?? 0})
          </h2>
          {metrics.medianResponseHours !== null && (
            <span className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Median Respon: {metrics.medianResponseHours.toFixed(1)} jam
            </span>
          )}
        </div>

        {loading && !slaData ? (
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Memuat kasus SLA aktif...</div>
        ) : (slaData?.active_cases.length ?? 0) === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Tidak ada kasus SLA aktif saat ini.
          </div>
        ) : (
          <div className="eg-table-wrap">
            <table className="eg-table eg-table-compact">
              <thead>
                <tr>
                  <th>ID Laporan</th>
                  <th>Prioritas</th>
                  <th>Status &amp; Tenggat SLA</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {slaData!.active_cases.map((c) => (
                  <tr key={c.id}>
                    <td className="eg-mono" style={{ fontWeight: 700, fontSize: 12 }}>
                      {c.publicId}
                    </td>
                    <td>
                      <PriorityScoreMeter score={Number(c.priorityScore) || 0} compact />
                    </td>
                    <td>
                      <PublicSLAClock status={c.slaStatus} deadlineIso={c.slaDeadlineAt} compact />
                    </td>
                    <td>
                      <Link to={`/opd/cases/${c.publicId}`} style={{ fontSize: 12.5, fontWeight: 600 }}>
                        Buka Dossier →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Escalation Log */}
      <div className="eg-surface" style={{ padding: 16 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>
          Log Auto-Escalation &amp; Peringatan SLA ({escalations.length})
        </h2>
        {loading && escalations.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Memuat riwayat eskalasi...</div>
        ) : escalations.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Belum ada catatan eskalasi SLA untuk instansi ini.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {escalations.map((e) => (
              <div
                key={e.id}
                className="eg-surface-muted"
                style={{
                  padding: '10px 12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <span
                    className="eg-mono"
                    style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--eg-error-ink)' }}
                  >
                    ESCALATION L{e.escalationLevel}
                  </span>{' '}
                  — <Link to={`/opd/cases/${e.reportId}`}>{e.reportId}</Link>
                  <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', marginTop: 2 }}>
                    {e.reason}
                  </div>
                </div>
                <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                  {new Date(e.escalatedAt).toLocaleString('id-ID')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
