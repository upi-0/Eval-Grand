import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { ArrowLeft, CheckCircle2, Eye, ShieldAlert } from 'lucide-react';
import { CategoryPill } from '../../components/civic/CategoryPill';
import { EvidenceGallery } from '../../components/civic/EvidenceGallery';
import { PriorityScoreMeter } from '../../components/civic/PriorityScoreMeter';
import { formatRegencyDisplayName } from '../../lib/slugs';
import { useCore } from '../../store/coreStore';
import type { RegencyType, SensitivityTier } from '../../types/core';

export function VerifierQueuePage() {
  const { state } = useCore();
  const [tierFilter, setTierFilter] = useState('');

  const queue = useMemo(() => {
    return state.cases
      .filter((c) => {
        if (c.payload.validations.second.publishing_decision !== 'human_verifier') return false;
        if (tierFilter && c.payload.validations.second.sensitivity_tier !== tierFilter) return false;
        return true;
      })
      .sort((a, b) => b.payload.validations.second.priority_score - a.payload.validations.second.priority_score);
  }, [state.cases, tierFilter]);

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Antrean Moderasi Tiered Confidence Gate</h1>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Laporan sensitif/hukum dan kasus dengan confidence abu-abu yang ditahan sebelum publikasi.
          </div>
        </div>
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
      </div>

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
            {queue.map((c) => {
              const sec = c.payload.validations.second;
              return (
                <tr key={c.report_id}>
                  <td>
                    <div className="eg-mono" style={{ fontWeight: 700, fontSize: 12 }}>{c.report_id}</div>
                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      {formatRegencyDisplayName(sec.location.regency, sec.location.type) || sec.location.provinsi || '—'} · {sec.location.kecamatan || '—'}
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
                        background: sec.sensitivity_tier === 'sensitive_legal' ? 'var(--eg-info-tint)' : 'var(--eg-warning-tint)',
                        color: sec.sensitivity_tier === 'sensitive_legal' ? 'var(--eg-info-ink)' : 'var(--eg-warning-ink)',
                      }}
                    >
                      {sec.sensitivity_tier}
                    </span>
                    <div className="eg-mono" style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 3 }}>
                      conf: {sec.confidence}
                    </div>
                  </td>
                  <td style={{ maxWidth: 380, fontSize: 12.5 }}>{sec.decision_reason}</td>
                  <td>
                    <PriorityScoreMeter score={sec.priority_score} breakdown={sec.priority_breakdown} compact />
                  </td>
                  <td>
                    <Link to={`/verifier/review/${c.report_id}`} style={{ fontWeight: 600, fontSize: 12.5, whiteSpace: 'nowrap' }}>
                      Tinjau OSINT →
                    </Link>
                  </td>
                </tr>
              );
            })}
            {queue.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-secondary)' }}>
                  Antrean Verifikator bersih — seluruh kasus telah diputuskan.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function VerifierReviewPage() {
  const { report_id = '' } = useParams();
  const { state, submitVerifierDecision } = useCore();
  const navigate = useNavigate();

  const record = state.cases.find((c) => c.report_id === report_id);
  const sec = record?.payload.validations.second;

  const [editedContext, setEditedContext] = useState(sec?.context || '');
  const [provinsi, setProvinsi] = useState(sec?.location.provinsi || '');
  const [regency, setRegency] = useState(sec?.location.regency || '');
  const [regencyType, setRegencyType] = useState<RegencyType | ''>(sec?.location.type || '');
  const [kecamatan, setKecamatan] = useState(sec?.location.kecamatan || '');
  const [jalan, setJalan] = useState(sec?.location.jalan || '');
  const [tier, setTier] = useState<SensitivityTier>(sec?.sensitivity_tier || 'public_service');
  const [auditReason, setAuditReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!record || !sec) {
    return (
      <div className="eg-container-wide">
        <div className="eg-surface" style={{ padding: 24 }}>
          Kasus tidak ditemukan. <Link to="/verifier">Kembali ke Antrean Gate</Link>
        </div>
      </div>
    );
  }

  const handleDecision = (decision: 'auto_publish' | 'needs_more_evidence' | 'reject') => {
    setError(null);
    const res = submitVerifierDecision({
      reportId: record.report_id,
      decision,
      auditReason,
      editedContext,
      editedLocation: {
        provinsi,
        regency,
        type: regencyType ? regencyType : null,
        kecamatan,
        jalan,
      },
      editedSensitivityTier: tier,
    });
    if (!res.ok) {
      setError(res.error || 'Gagal menyimpan keputusan.');
      return;
    }
    navigate('/verifier');
  };

  const rawLikes = record.payload.post.data?.like_count ?? 0;
  const rawComments = record.payload.post.data?.comment_count ?? 0;

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Link to="/verifier" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 600 }}>
        <ArrowLeft size={14} strokeWidth={1.75} />
        Kembali ke Antrean Gate
      </Link>

      <div className="eg-verifier-split">
        {/* Left Pane: Raw Evidence, OCR, 2A + OSINT Telemetry & Virality Contrast */}
        <div className="eg-surface" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h1 style={{ fontSize: 17, fontWeight: 800 }}>Bukti Mentah &amp; Telemetri 2A/2B</h1>
            <span className="eg-mono" style={{ fontSize: 12, fontWeight: 700 }}>{record.report_id}</span>
          </div>

          <div className="eg-surface-muted" style={{ padding: 12, fontSize: 12.5 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Caption Asli ({record.payload.post.source}):</div>
            <div style={{ whiteSpace: 'pre-wrap' }}>{record.payload.post.caption || '—'}</div>
          </div>

          <EvidenceGallery
            mediaUrls={record.frame_media_urls}
            frames={record.payload.post.data?.thumbnail_frames}
            showOcr
          />

          <div className="eg-surface-muted" style={{ padding: 12, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Eye size={13} strokeWidth={1.75} />
              Kontras Viralitas (Dikecualikan dari Priority Score)
            </div>
            <div className="eg-mono" style={{ color: 'var(--color-text-secondary)' }}>
              raw_likes={rawLikes} · raw_comments={rawComments} · priority_score={sec.priority_score.toFixed(4)}
            </div>
            <div className="eg-mono" style={{ color: 'var(--color-text-secondary)' }}>
              harness={record.payload.osint.model || 'osint-extractor'} · decision={record.payload.osint.decision_model || 'jev-1.14'} · durasi={record.payload.osint.duration_seconds}s
            </div>
          </div>
        </div>

        {/* Right Pane: Editable PII-Redacted Output */}
        <div className="eg-surface" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800 }}>Editor Output 2B &amp; Redaksi PII</h2>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {sec.category.map((cat) => (
              <CategoryPill key={cat} category={cat} />
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>Ringkasan Publik Teredaksi PII (context)</label>
            <textarea
              className="eg-textarea"
              value={editedContext}
              onChange={(e) => setEditedContext(e.target.value)}
              style={{ minHeight: 130 }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Tipe Wilayah (KOTA / KABUPATEN)</label>
              <select
                className="eg-select"
                value={regencyType}
                onChange={(e) => setRegencyType(e.target.value as RegencyType | '')}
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
                onChange={(e) => setRegency(e.target.value)}
                placeholder="Contoh: Bandung"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Provinsi (Metadata)</label>
              <input className="eg-input" value={provinsi} onChange={(e) => setProvinsi(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Kecamatan</label>
              <input className="eg-input" value={kecamatan} onChange={(e) => setKecamatan(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Jalan / Koridor</label>
              <input className="eg-input" value={jalan} onChange={(e) => setJalan(e.target.value)} />
            </div>
          </div>

          <div>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>Sensitivity Tier</label>
            <select
              className="eg-select"
              value={tier}
              onChange={(e) => setTier(e.target.value as SensitivityTier)}
            >
              <option value="public_service">public_service (Layanan Publik)</option>
              <option value="sensitive_legal">sensitive_legal (Due Process Exception)</option>
              <option value="needs_evidence">needs_evidence</option>
            </select>
          </div>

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
              Alasan Keputusan Audit Publik (Wajib — tercatat permanen di /audit-log)
            </label>
            <textarea
              className="eg-textarea"
              value={auditReason}
              onChange={(e) => setAuditReason(e.target.value)}
              placeholder="Contoh: PII pelapor dan plat kendaraan telah disamarkan; lokasi terkonfirmasi; diterbitkan dengan mode Due Process."
              style={{ minHeight: 72 }}
            />

            {error && (
              <div style={{ fontSize: 12.5, color: 'var(--eg-error-ink)', fontWeight: 600 }}>
                {error}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <Button
                label="Setujui & Terbitkan"
                variant="primary"
                size="md"
                onClick={() => handleDecision('auto_publish')}
              />
              <Button
                label="Pindahkan ke Butuh Bukti"
                variant="secondary"
                size="md"
                onClick={() => handleDecision('needs_more_evidence')}
              />
              <Button
                label="Tolak Laporan"
                variant="destructive"
                size="md"
                onClick={() => handleDecision('reject')}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function VerifierContributionsPage() {
  const { state, reviewContribution } = useCore();
  const [reasonById, setReasonById] = useState<Record<string, string>>({});

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 800 }}>Moderasi Kontribusi &amp; Sanggahan Warga</h1>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
          Tinjau bukti tambahan dan sanggahan penyelesaian sebelum masuk ke thread publik atau membuka ulang SLA.
        </div>
      </div>

      {state.contributions.length === 0 ? (
        <div className="eg-surface" style={{ padding: 24, textAlign: 'center', color: 'var(--color-text-secondary)' }}>
          Belum ada kontribusi warga dalam antrean.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {state.contributions.map((c) => (
            <div key={c.id} className="eg-surface" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span
                    className="eg-mono"
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '2px 7px',
                      borderRadius: 'var(--radius-inner)',
                      background: c.type === 'dispute' ? 'var(--eg-error-tint)' : 'var(--eg-teal-tint)',
                      color: c.type === 'dispute' ? 'var(--eg-error-ink)' : 'var(--eg-teal-ink)',
                    }}
                  >
                    {c.type === 'dispute' ? 'SANGGAH PENYELESAIAN' : 'TAMBAH BUKTI'}
                  </span>
                  <Link to={`/reports/${c.report_id}`} className="eg-mono" style={{ fontSize: 12, fontWeight: 600 }}>
                    {c.report_id}
                  </Link>
                </div>
                <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                  Status: {c.status.toUpperCase()}
                </span>
              </div>

              <div style={{ fontSize: 13.5 }}>{c.note}</div>
              {c.jalan_landmark && (
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                  Patokan: {c.jalan_landmark} · Lampiran: {c.attachment_label || 'Tidak ada'}
                </div>
              )}

              {c.status === 'pending' ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', paddingTop: 8, borderTop: '1px solid var(--color-border)' }}>
                  <input
                    className="eg-input"
                    style={{ flex: '1 1 260px' }}
                    value={reasonById[c.id] || ''}
                    onChange={(e) => setReasonById((p) => ({ ...p, [c.id]: e.target.value }))}
                    placeholder="Alasan moderasi untuk Audit Log..."
                  />
                  <Button
                    label="Setujui"
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      reviewContribution({
                        contributionId: c.id,
                        approve: true,
                        reason: reasonById[c.id] || 'Bukti lapangan terverifikasi dan bebas PII.',
                      })
                    }
                  />
                  <Button
                    label="Tolak"
                    variant="destructive"
                    size="sm"
                    onClick={() =>
                      reviewContribution({
                        contributionId: c.id,
                        approve: false,
                        reason: reasonById[c.id] || 'Bukti tidak relevan atau tidak dapat diverifikasi.',
                      })
                    }
                  />
                </div>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  {c.status === 'approved' ? <CheckCircle2 size={14} strokeWidth={1.75} /> : <ShieldAlert size={14} strokeWidth={1.75} />}
                  Diputuskan: {c.reviewer_reason}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
