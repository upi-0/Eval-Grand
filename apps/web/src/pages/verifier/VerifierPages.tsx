import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Eye,
  Save,
  ShieldAlert,
} from 'lucide-react';
import { CategoryPill } from '../../components/civic/CategoryPill';
import { EvidenceGallery } from '../../components/civic/EvidenceGallery';
import { PriorityScoreMeter } from '../../components/civic/PriorityScoreMeter';
import { ApiError, verifierApi } from '../../lib/apiClient';
import type {
  RegencyType,
  SensitivityTier,
  VerifierContributionItem,
  VerifierQueueDetail,
  VerifierQueueItem,
} from '../../types/api';

export function VerifierQueuePage() {
  const [items, setItems] = useState<VerifierQueueItem[]>([]);
  const [tierFilter, setTierFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await verifierApi.listQueue();
      setItems(res.items);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Gagal memuat antrean moderasi verifikator.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const queue = useMemo(() => {
    return items
      .filter((c) => !tierFilter || c.sensitivityTier === tierFilter)
      .sort((a, b) => Number(b.priorityScore) - Number(a.priorityScore));
  }, [items, tierFilter]);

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
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Antrean Moderasi Tiered Confidence Gate</h1>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Laporan sensitif/hukum dan kasus dengan confidence abu-abu yang ditahan sebelum publikasi.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            className="eg-select"
            style={{ width: 'auto' }}
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            aria-label="Filter tier sensitivitas"
          >
            <option value="">Semua Sensitivity Tier</option>
            <option value="sensitive_legal">sensitive_legal (Due Process)</option>
            <option value="public_service">public_service (Medium Confidence)</option>
            <option value="needs_evidence">needs_evidence</option>
          </select>
          <Button
            label={loading ? 'Memuat...' : 'Muat Ulang'}
            variant="secondary"
            size="sm"
            disabled={loading}
            onClick={() => void loadQueue()}
          />
        </div>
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

      <div className="eg-table-wrap">
        <table className="eg-table eg-table-compact">
          <thead>
            <tr>
              <th>ID &amp; Wilayah</th>
              <th>Tier &amp; Confidence</th>
              <th>Alasan Gate (2B)</th>
              <th>Prioritas</th>
              <th>Inspeksi</th>
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-secondary)' }}>
                  Memuat antrean verifikator...
                </td>
              </tr>
            ) : (
              <>
                {queue.map((c) => {
                  const regionLabel =
                    c.location?.regency_display || c.location?.provinsi || '—';
                  const subLabel = c.location?.kecamatan || c.jalan || '—';
                  const scoreNum = Number(c.priorityScore) || 0;
                  return (
                    <tr key={c.id}>
                      <td>
                        <div className="eg-mono" style={{ fontWeight: 700, fontSize: 12 }}>
                          {c.publicId}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                          {regionLabel} · {subLabel}
                        </div>
                      </td>
                      <td>
                        <span
                          className="eg-mono"
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 7px',
                            borderRadius: 'var(--radius-inner)',
                            background:
                              c.sensitivityTier === 'sensitive_legal'
                                ? 'var(--eg-info-tint)'
                                : 'var(--eg-warning-tint)',
                            color:
                              c.sensitivityTier === 'sensitive_legal'
                                ? 'var(--eg-info-ink)'
                                : 'var(--eg-warning-ink)',
                          }}
                        >
                          {c.sensitivityTier}
                        </span>
                        <div
                          className="eg-mono"
                          style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 3 }}
                        >
                          conf: {c.confidence}
                        </div>
                      </td>
                      <td style={{ maxWidth: 380, fontSize: 12.5 }}>
                        {c.decisionReason || '—'}
                      </td>
                      <td>
                        <PriorityScoreMeter score={scoreNum} compact />
                      </td>
                      <td>
                        <Link
                          to={`/verifier/review/${c.publicId}`}
                          style={{ fontWeight: 600, fontSize: 12.5, whiteSpace: 'nowrap' }}
                        >
                          Tinjau OSINT →
                        </Link>
                      </td>
                    </tr>
                  );
                })}
                {queue.length === 0 && !loading && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-secondary)' }}>
                      Antrean Verifikator bersih — seluruh kasus telah diputuskan.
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

export function VerifierReviewPage() {
  const { report_id = '' } = useParams();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<VerifierQueueDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editedContext, setEditedContext] = useState('');
  const [provinsi, setProvinsi] = useState('');
  const [regency, setRegency] = useState('');
  const [regencyType, setRegencyType] = useState<RegencyType | ''>('');
  const [kecamatan, setKecamatan] = useState('');
  const [jalan, setJalan] = useState('');
  const [tier, setTier] = useState<SensitivityTier>('public_service');
  const [dirty, setDirty] = useState(false);

  const [auditReason, setAuditReason] = useState('');
  const [savingEdits, setSavingEdits] = useState(false);
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const hydrateForm = useCallback((item: VerifierQueueItem) => {
    setEditedContext(item.context || '');
    setProvinsi(item.location?.provinsi || '');
    setRegency(item.location?.regency || '');
    setRegencyType(item.location?.type || '');
    setKecamatan(item.location?.kecamatan || '');
    setJalan(item.location?.jalan || item.jalan || '');
    setTier(item.sensitivityTier || 'public_service');
    setDirty(false);
  }, []);

  const loadItem = useCallback(async () => {
    if (!report_id) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await verifierApi.getQueueItem(report_id);
      setDetail(res);
      hydrateForm(res.report);
    } catch (err) {
      setLoadError(
        err instanceof ApiError ? err.message : 'Gagal memuat detail antrean verifikator.',
      );
    } finally {
      setLoading(false);
    }
  }, [report_id, hydrateForm]);

  useEffect(() => {
    void loadItem();
  }, [loadItem]);

  if (loading) {
    return (
      <div className="eg-container-wide">
        <div className="eg-surface" style={{ padding: 24, fontSize: 13.5, color: 'var(--color-text-secondary)' }}>
          Memuat bukti mentah dan metadata OSINT...
        </div>
      </div>
    );
  }

  if (loadError || !detail) {
    return (
      <div className="eg-container-wide">
        <div className="eg-surface" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ color: 'var(--eg-error-ink)', fontWeight: 700 }}>
            {loadError || 'Kasus tidak ditemukan.'}
          </div>
          <Link to="/verifier" style={{ fontSize: 13, fontWeight: 600 }}>
            ← Kembali ke Antrean Gate
          </Link>
        </div>
      </div>
    );
  }

  const { report, raw_intakes, frames } = detail;
  const mediaUrls = frames.map((f) => f.url).filter((u): u is string => Boolean(u));
  const priorityScore = Number(report.priorityScore) || 0;

  const buildEditPayload = () => ({
    provinsi: provinsi.trim(),
    regency: regency.trim(),
    type: regencyType ? regencyType : null,
    kecamatan: kecamatan.trim(),
    jalan: jalan.trim(),
    context: editedContext.trim(),
    sensitivity_tier: tier,
  });

  const handleSaveEdits = async (): Promise<boolean> => {
    setSaveFeedback(null);
    if (editedContext.trim().length < 10) {
      setSaveFeedback({ ok: false, text: 'Ringkasan publik (context) minimal 10 karakter.' });
      return false;
    }

    setSavingEdits(true);
    try {
      await verifierApi.editQueueItem(report.publicId, buildEditPayload());
      setDirty(false);
      setSaveFeedback({ ok: true, text: 'Perubahan metadata & redaksi PII berhasil disimpan.' });
      return true;
    } catch (err) {
      setSaveFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan perubahan laporan.',
      });
      return false;
    } finally {
      setSavingEdits(false);
    }
  };

  const handleDecision = async (decision: 'approve' | 'hold' | 'reject') => {
    setDecisionError(null);
    const trimmedReason = auditReason.trim();
    if (trimmedReason.length < 5) {
      setDecisionError('Alasan keputusan audit publik wajib diisi (minimal 5 karakter).');
      return;
    }

    setSubmittingDecision(true);
    try {
      if (dirty) {
        const saved = await handleSaveEdits();
        if (!saved) {
          setSubmittingDecision(false);
          return;
        }
      }

      await verifierApi.decideQueueItem(report.publicId, {
        decision,
        reason: trimmedReason,
      });
      navigate('/verifier', { replace: true });
    } catch (err) {
      setDecisionError(
        err instanceof ApiError ? err.message : 'Gagal menyimpan keputusan moderasi.',
      );
    } finally {
      setSubmittingDecision(false);
    }
  };

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Link
        to="/verifier"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 600 }}
      >
        <ArrowLeft size={14} strokeWidth={1.75} />
        Kembali ke Antrean Gate
      </Link>

      <div className="eg-verifier-split">
        {/* Left Pane: Raw Intakes, OCR Frames & Telemetry */}
        <div className="eg-surface" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <h1 style={{ fontSize: 17, fontWeight: 800 }}>Bukti Mentah &amp; Telemetri 2A/2B</h1>
            <span className="eg-mono" style={{ fontSize: 12, fontWeight: 700 }}>
              {report.publicId}
            </span>
          </div>

          {raw_intakes.length === 0 ? (
            <div className="eg-surface-muted" style={{ padding: 12, fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
              Tidak ada data raw intake tersimpan untuk laporan ini.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {raw_intakes.map((intake) => (
                <div
                  key={intake.id}
                  className="eg-surface-muted"
                  style={{ padding: 12, fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6 }}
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
                    <span style={{ fontWeight: 700 }}>
                      Intake Asli ({intake.sourcePlatform})
                      {intake.uploader ? ` · @${intake.uploader}` : ''}
                    </span>
                    <a
                      href={intake.postUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600 }}
                    >
                      Sumber Asli <ExternalLink size={12} strokeWidth={1.75} />
                    </a>
                  </div>

                  {intake.caption && (
                    <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{intake.caption}</div>
                  )}

                  {(intake.likeCount !== null || intake.commentCount !== null) && (
                    <div className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Eye size={12} strokeWidth={1.75} />
                        Kontras Viralitas (Dikecualikan dari Priority): likes={intake.likeCount ?? 0} · comments={intake.commentCount ?? 0}
                      </span>
                    </div>
                  )}

                  {(intake.firstValidationReason || intake.ingestedAt) && (
                    <div className="eg-mono" style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                      {intake.firstValidationReason ? `2A: ${intake.firstValidationReason} · ` : ''}
                      ingested: {new Date(intake.ingestedAt).toLocaleString('id-ID')}
                    </div>
                  )}

                  {(intake.rawMetadataJsonb || intake.firstValidationScoresJsonb) && (
                    <details style={{ fontSize: 11.5 }}>
                      <summary style={{ cursor: 'pointer', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                        Lihat Metadata Mentah &amp; Skor 2A
                      </summary>
                      <pre
                        className="eg-mono"
                        style={{
                          margin: '6px 0 0',
                          padding: 8,
                          maxHeight: 200,
                          overflow: 'auto',
                          fontSize: 11,
                          background: 'var(--color-background-surface)',
                          border: '1px solid var(--color-border)',
                          borderRadius: 'var(--radius-inner)',
                        }}
                      >
                        {JSON.stringify(
                          {
                            firstValidationMatched: intake.firstValidationMatched,
                            firstValidationScoresJsonb: intake.firstValidationScoresJsonb,
                            rawMetadataJsonb: intake.rawMetadataJsonb,
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  )}
                </div>
              ))}
            </div>
          )}

          <EvidenceGallery mediaUrls={mediaUrls} frames={frames} showOcr />

          <div
            className="eg-surface-muted"
            style={{ padding: 12, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}
          >
            <div style={{ fontWeight: 700 }}>Ringkasan Gate 2B</div>
            <div className="eg-mono" style={{ color: 'var(--color-text-secondary)' }}>
              priority_score={priorityScore.toFixed(4)} · confidence={report.confidence} · tier={report.sensitivityTier}
            </div>
            <div style={{ color: 'var(--color-text-secondary)' }}>
              Alasan: {report.decisionReason || '—'}
            </div>
          </div>
        </div>

        {/* Right Pane: Editable PII-Redacted Output & Gate Decision */}
        <div className="eg-surface" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h2 style={{ fontSize: 17, fontWeight: 800 }}>Editor Output 2B &amp; Redaksi PII</h2>
            <Button
              label={savingEdits ? 'Menyimpan...' : 'Simpan Perubahan'}
              variant="secondary"
              size="sm"
              disabled={savingEdits || submittingDecision || !dirty}
              onClick={() => void handleSaveEdits()}
            />
          </div>

          {report.categories && report.categories.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {report.categories.map((cat) => (
                <CategoryPill key={cat} category={cat} />
              ))}
            </div>
          )}

          {report.authorities && report.authorities.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Instansi Terdeteksi:{' '}
              <strong>{report.authorities.map((a) => a.name).join(', ')}</strong>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>Ringkasan Publik Teredaksi PII (context)</label>
            <textarea
              className="eg-textarea"
              value={editedContext}
              disabled={savingEdits || submittingDecision}
              onChange={(e) => {
                setEditedContext(e.target.value);
                setDirty(true);
              }}
              style={{ minHeight: 130 }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Tipe Wilayah (KOTA / KABUPATEN)</label>
              <select
                className="eg-select"
                value={regencyType}
                disabled={savingEdits || submittingDecision}
                onChange={(e) => {
                  setRegencyType(e.target.value as RegencyType | '');
                  setDirty(true);
                }}
              >
                <option value="">— Belum Terkonfirmasi —</option>
                <option value="KOTA">KOTA</option>
                <option value="KABUPATEN">KABUPATEN</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Nama Kota / Kabupaten (tanpa awalan)</label>
              <input
                className="eg-input"
                value={regency}
                disabled={savingEdits || submittingDecision}
                onChange={(e) => {
                  setRegency(e.target.value);
                  setDirty(true);
                }}
                placeholder="Contoh: Bandung"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Provinsi (Metadata)</label>
              <input
                className="eg-input"
                value={provinsi}
                disabled={savingEdits || submittingDecision}
                onChange={(e) => {
                  setProvinsi(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Kecamatan</label>
              <input
                className="eg-input"
                value={kecamatan}
                disabled={savingEdits || submittingDecision}
                onChange={(e) => {
                  setKecamatan(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Jalan / Koridor</label>
              <input
                className="eg-input"
                value={jalan}
                disabled={savingEdits || submittingDecision}
                onChange={(e) => {
                  setJalan(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
          </div>

          <div>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>Sensitivity Tier</label>
            <select
              className="eg-select"
              value={tier}
              disabled={savingEdits || submittingDecision}
              onChange={(e) => {
                setTier(e.target.value as SensitivityTier);
                setDirty(true);
              }}
            >
              <option value="public_service">public_service (Layanan Publik)</option>
              <option value="sensitive_legal">sensitive_legal (Due Process Exception)</option>
              <option value="needs_evidence">needs_evidence</option>
            </select>
          </div>

          {saveFeedback && (
            <div
              role="status"
              style={{
                padding: '8px 12px',
                borderRadius: 'var(--radius-element)',
                background: saveFeedback.ok ? 'var(--eg-success-tint)' : 'var(--eg-error-tint)',
                border: `1px solid ${saveFeedback.ok ? 'var(--eg-success-border)' : 'var(--eg-error-border)'}`,
                color: saveFeedback.ok ? 'var(--eg-success-ink)' : 'var(--eg-error-ink)',
                fontSize: 12.5,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {saveFeedback.ok ? <Save size={14} strokeWidth={1.75} /> : <AlertTriangle size={14} strokeWidth={1.75} />}
              <span>{saveFeedback.text}</span>
            </div>
          )}

          {/* Mandatory Audit Reason & Gate Decision Dock */}
          <div
            style={{
              marginTop: 6,
              padding: 14,
              borderRadius: 'var(--radius-element)',
              background: 'var(--eg-warning-tint)',
              border: '1px solid var(--eg-warning-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <label style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--eg-warning-ink)' }}>
              Alasan Keputusan Audit Publik (Wajib, min. 5 karakter — tercatat permanen di /audit-log)
            </label>
            <textarea
              className="eg-textarea"
              value={auditReason}
              disabled={submittingDecision}
              onChange={(e) => setAuditReason(e.target.value)}
              placeholder="Contoh: PII pelapor dan plat kendaraan telah disamarkan; lokasi terkonfirmasi; diterbitkan dengan mode Due Process."
              style={{ minHeight: 72 }}
            />

            {decisionError && (
              <div role="alert" style={{ fontSize: 12.5, color: 'var(--eg-error-ink)', fontWeight: 600 }}>
                {decisionError}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <Button
                label={submittingDecision ? 'Memproses...' : 'Setujui & Terbitkan (auto_publish)'}
                variant="primary"
                size="md"
                disabled={submittingDecision || savingEdits}
                onClick={() => void handleDecision('approve')}
              />
              <Button
                label="Pindahkan ke Butuh Bukti (needs_more_evidence)"
                variant="secondary"
                size="md"
                disabled={submittingDecision || savingEdits}
                onClick={() => void handleDecision('hold')}
              />
              <Button
                label="Tolak Laporan (reject)"
                variant="destructive"
                size="md"
                disabled={submittingDecision || savingEdits}
                onClick={() => void handleDecision('reject')}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function VerifierContributionsPage() {
  const [items, setItems] = useState<VerifierContributionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reasonById, setReasonById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const loadContributions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await verifierApi.listContributions();
      setItems(res.items);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Gagal memuat antrean kontribusi warga.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContributions();
  }, [loadContributions]);

  const handleDecision = async (
    contribution: VerifierContributionItem,
    decision: 'approve' | 'reject',
  ) => {
    setActionBanner(null);
    const defaultReason =
      decision === 'approve'
        ? 'Bukti lapangan terverifikasi dan bebas PII.'
        : 'Bukti tidak relevan atau tidak dapat diverifikasi.';
    const finalReason = (reasonById[contribution.id] || '').trim() || defaultReason;

    if (finalReason.length < 5) {
      setActionBanner({ ok: false, text: 'Alasan moderasi minimal 5 karakter.' });
      return;
    }

    setBusyId(contribution.id);
    try {
      const res = await verifierApi.decideContribution(contribution.id, {
        decision,
        reason: finalReason,
      });
      setItems((prev) =>
        prev.map((item) =>
          item.id === contribution.id
            ? {
                ...item,
                status: res.contribution.status,
                reviewerReason: res.contribution.reviewerReason ?? finalReason,
              }
            : item,
        ),
      );
      setActionBanner({
        ok: true,
        text: `Kontribusi untuk ${contribution.report_public_id || contribution.reportId} telah ${
          decision === 'approve' ? 'disetujui' : 'ditolak'
        }.`,
      });
    } catch (err) {
      setActionBanner({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan keputusan moderasi kontribusi.',
      });
    } finally {
      setBusyId(null);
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
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Moderasi Kontribusi &amp; Sanggahan Warga</h1>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Tinjau bukti tambahan dan sanggahan penyelesaian sebelum masuk ke thread publik atau membuka
            ulang SLA.
          </div>
        </div>
        <Button
          label={loading ? 'Memuat...' : 'Muat Ulang'}
          variant="secondary"
          size="sm"
          disabled={loading}
          onClick={() => void loadContributions()}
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

      {actionBanner && (
        <div
          role="status"
          style={{
            padding: '9px 12px',
            borderRadius: 'var(--radius-element)',
            background: actionBanner.ok ? 'var(--eg-success-tint)' : 'var(--eg-error-tint)',
            border: `1px solid ${actionBanner.ok ? 'var(--eg-success-border)' : 'var(--eg-error-border)'}`,
            color: actionBanner.ok ? 'var(--eg-success-ink)' : 'var(--eg-error-ink)',
            fontSize: 12.5,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {actionBanner.ok ? <CheckCircle2 size={15} strokeWidth={1.75} /> : <AlertTriangle size={15} strokeWidth={1.75} />}
          <span>{actionBanner.text}</span>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="eg-surface" style={{ padding: 24, textAlign: 'center', color: 'var(--color-text-secondary)' }}>
          Memuat antrean kontribusi warga...
        </div>
      ) : items.length === 0 ? (
        <div className="eg-surface" style={{ padding: 24, textAlign: 'center', color: 'var(--color-text-secondary)' }}>
          Belum ada kontribusi warga yang menunggu moderasi.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.map((c) => {
            const reportLinkId = c.report_public_id || c.reportId;
            const isBusy = busyId === c.id;
            const typeLabel =
              c.type === 'dispute'
                ? 'SANGGAH PENYELESAIAN'
                : c.type === 'needs_evidence_contribute'
                  ? 'KONTRIBUSI BUTUH BUKTI'
                  : 'TAMBAH BUKTI';

            return (
              <div
                key={c.id}
                className="eg-surface"
                style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span
                      className="eg-mono"
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 'var(--radius-inner)',
                        background:
                          c.type === 'dispute' ? 'var(--eg-error-tint)' : 'var(--eg-teal-tint)',
                        color: c.type === 'dispute' ? 'var(--eg-error-ink)' : 'var(--eg-teal-ink)',
                      }}
                    >
                      {typeLabel}
                    </span>
                    <Link
                      to={`/reports/${reportLinkId}`}
                      className="eg-mono"
                      style={{ fontSize: 12, fontWeight: 700 }}
                    >
                      {reportLinkId}
                    </Link>
                    <span className="eg-mono" style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                      {new Date(c.createdAt).toLocaleString('id-ID')}
                    </span>
                  </div>
                  <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                    Status: {c.status.toUpperCase()}
                  </span>
                </div>

                <div style={{ fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{c.note}</div>

                {(c.jalanLandmark || c.observedDate || c.attachmentLabel) && (
                  <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    {c.jalanLandmark && <span>Patokan: {c.jalanLandmark}</span>}
                    {c.observedDate && <span>Tanggal Observasi: {c.observedDate}</span>}
                    {c.attachmentLabel && <span>Lampiran: {c.attachmentLabel}</span>}
                  </div>
                )}

                {c.attachment_url && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <a
                      href={c.attachment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600 }}
                    >
                      Buka Lampiran Bukti Warga <ExternalLink size={12} strokeWidth={1.75} />
                    </a>
                    <img
                      src={c.attachment_url}
                      alt={c.attachmentLabel || 'Lampiran bukti warga'}
                      style={{
                        maxWidth: 280,
                        maxHeight: 180,
                        objectFit: 'cover',
                        borderRadius: 'var(--radius-inner)',
                        border: '1px solid var(--color-border)',
                      }}
                    />
                  </div>
                )}

                {c.status === 'pending' ? (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 8,
                      alignItems: 'center',
                      paddingTop: 8,
                      borderTop: '1px solid var(--color-border)',
                    }}
                  >
                    <input
                      className="eg-input"
                      style={{ flex: '1 1 260px' }}
                      value={reasonById[c.id] || ''}
                      disabled={isBusy}
                      onChange={(e) => setReasonById((p) => ({ ...p, [c.id]: e.target.value }))}
                      placeholder="Alasan moderasi untuk Audit Log (min. 5 karakter)..."
                    />
                    <Button
                      label={isBusy ? 'Memproses...' : 'Setujui'}
                      variant="primary"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleDecision(c, 'approve')}
                    />
                    <Button
                      label="Tolak"
                      variant="destructive"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleDecision(c, 'reject')}
                    />
                  </div>
                ) : (
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--color-text-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    {c.status === 'approved' ? (
                      <CheckCircle2 size={14} strokeWidth={1.75} />
                    ) : (
                      <ShieldAlert size={14} strokeWidth={1.75} />
                    )}
                    Diputuskan: {c.reviewerReason || '—'}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
