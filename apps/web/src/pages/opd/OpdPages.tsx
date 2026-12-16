import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { AlertTriangle, ArrowLeft, CheckCircle2, ShieldAlert } from 'lucide-react';
import { CategoryPill } from '../../components/civic/CategoryPill';
import { EvidenceGallery } from '../../components/civic/EvidenceGallery';
import { PIIRedactedText } from '../../components/civic/PIIRedactedText';
import { PriorityScoreMeter } from '../../components/civic/PriorityScoreMeter';
import { PublicSLAClock } from '../../components/civic/PublicSLAClock';
import { ReactionAuditCallout } from '../../components/civic/ReactionAuditCallout';
import { auditOpdReaction } from '../../lib/reactionAudit';
import { formatRegencyDisplayName, normalizeAuthoritySlug } from '../../lib/slugs';
import { useCore } from '../../store/coreStore';

export function OpdInboxPage() {
  const { state } = useCore();
  const [statusFilter, setStatusFilter] = useState('');
  const [scopeAll, setScopeAll] = useState(false);

  const authSlug = state.session.authoritySlug;

  const cases = useMemo(() => {
    return state.cases
      .filter((c) => {
        if (c.payload.validations.second.publishing_decision !== 'auto_publish') return false;
        if (!scopeAll && authSlug) {
          const matched = c.payload.validations.second.authorities.some(
            (a) => normalizeAuthoritySlug(a.name) === authSlug,
          );
          if (!matched) return false;
        }
        if (statusFilter && c.sla_status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => {
        // Overdue / disputed first, then priority_score
        const rank = (s: string) => (s === 'overdue' || s === 'disputed' ? 0 : s === 'normative' ? 1 : 2);
        if (rank(a.sla_status) !== rank(b.sla_status)) return rank(a.sla_status) - rank(b.sla_status);
        return b.payload.validations.second.priority_score - a.payload.validations.second.priority_score;
      });
  }, [state.cases, authSlug, scopeAll, statusFilter]);

  const overdueCount = cases.filter((c) => c.sla_status === 'overdue' || c.sla_status === 'disputed').length;

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Kotak Masuk Tindak Lanjut OPD</h1>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Tiket tervalidasi yang dirutekan berdasarkan kewenangan wilayah dan skor prioritas risiko.
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={scopeAll}
              onChange={(e) => setScopeAll(e.target.checked)}
            />
            Tampilkan semua instansi pilot
          </label>
          <select
            className="eg-select"
            style={{ width: 'auto' }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter status tiket OPD"
          >
            <option value="">Semua Status</option>
            <option value="overdue">Overdue / Unanswered</option>
            <option value="normative">Respon Normatif</option>
            <option value="on_track">On Track</option>
            <option value="resolved">Selesai</option>
          </select>
        </div>
      </div>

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
            {overdueCount} laporan melewati tenggat SLA (Overdue / Disanggah) dan telah dieskalasi otomatis ke pimpinan daerah.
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
            {cases.map((c) => {
              const sec = c.payload.validations.second;
              const isOverdue = c.sla_status === 'overdue' || c.sla_status === 'disputed';
              return (
                <tr
                  key={c.report_id}
                  style={{
                    borderLeft: isOverdue ? '3px solid var(--color-error)' : undefined,
                  }}
                >
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <div className="eg-mono" style={{ fontWeight: 700, fontSize: 12 }}>{c.report_id}</div>
                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      {[sec.location.kecamatan, formatRegencyDisplayName(sec.location.regency, sec.location.type) || sec.location.provinsi]
                        .filter(Boolean)
                        .join(', ')}
                    </div>
                  </td>
                  <td style={{ maxWidth: 420 }}>
                    <div style={{ fontSize: 13 }}>
                      <PIIRedactedText text={sec.context} clampLines={2} />
                    </div>
                    <div style={{ display: 'flex', gap: 5, marginTop: 4 }}>
                      {sec.category.slice(0, 2).map((cat) => (
                        <CategoryPill key={cat} category={cat} />
                      ))}
                    </div>
                  </td>
                  <td>
                    <PriorityScoreMeter score={sec.priority_score} breakdown={sec.priority_breakdown} compact />
                  </td>
                  <td>
                    <PublicSLAClock status={c.sla_status} deadlineIso={c.sla_deadline_at} compact />
                  </td>
                  <td>
                    <Link to={`/opd/cases/${c.report_id}`} style={{ fontWeight: 600, fontSize: 12.5, whiteSpace: 'nowrap' }}>
                      Buka Dossier →
                    </Link>
                  </td>
                </tr>
              );
            })}
            {cases.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-secondary)' }}>
                  Tidak ada tiket aktif untuk filter instansi ini.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function OpdCaseDossierPage() {
  const { report_id = '' } = useParams();
  const { state, submitOpdResponse } = useCore();
  const navigate = useNavigate();

  const record = state.cases.find((c) => c.report_id === report_id);
  const [message, setMessage] = useState('');
  const [markResolved, setMarkResolved] = useState(false);
  const [proofNote, setProofNote] = useState('');
  const [procStatus, setProcStatus] = useState('Dalam Penyelidikan');
  const [regNumber, setRegNumber] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  if (!record) {
    return (
      <div className="eg-container-wide">
        <div className="eg-surface" style={{ padding: 24 }}>
          Dossier tidak ditemukan. <Link to="/opd">Kembali ke Kotak Masuk</Link>
        </div>
      </div>
    );
  }

  const sec = record.payload.validations.second;
  const isSensitive = sec.sensitivity_tier === 'sensitive_legal';
  const liveAudit = auditOpdReaction(message);
  const activeAuthority = state.session.authorityName || sec.authorities[0]?.name || 'OPD Responder';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = submitOpdResponse({
      reportId: record.report_id,
      authorityName: activeAuthority,
      message,
      markResolved,
      proofOfActionNote: proofNote,
      proceduralStatus: isSensitive ? procStatus : undefined,
      registrationNumber: isSensitive ? regNumber : undefined,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error || 'Gagal mengirim balasan.' });
      return;
    }
    setFeedback({
      ok: true,
      text: res.isSubstantive
        ? 'Respon substantif berhasil dipublikasikan dan tercatat di Audit Log.'
        : 'Balasan tersimpan namun ditandai Respon Normatif — timer SLA tetap berjalan.',
    });
    setMessage('');
    setProofNote('');
  };

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <Link to="/opd" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 600 }}>
          <ArrowLeft size={14} strokeWidth={1.75} />
          Kembali ke Kotak Masuk OPD
        </Link>
        <Link to={`/reports/${record.report_id}`} style={{ fontSize: 12.5, fontWeight: 600 }}>
          Lihat Thread Publik (/reports/{record.report_id}) →
        </Link>
      </div>

      <div className="eg-opd-split">
        {/* Left: Operational Dossier + OCR */}
        <div className="eg-surface" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
            <span className="eg-mono" style={{ fontSize: 12, fontWeight: 700 }}>{record.report_id}</span>
            <PublicSLAClock status={record.sla_status} deadlineIso={record.sla_deadline_at} compact />
          </div>

          <h1 style={{ fontSize: 19, fontWeight: 800 }}>
            {sec.location.jalan || sec.location.kecamatan} —{' '}
            {[formatRegencyDisplayName(sec.location.regency, sec.location.type), sec.location.provinsi]
              .filter(Boolean)
              .join(', ')}
          </h1>

          <div className="eg-prose" style={{ fontSize: 14 }}>
            <PIIRedactedText text={sec.context} />
          </div>

          <PriorityScoreMeter score={sec.priority_score} breakdown={sec.priority_breakdown} />

          {/* OPD sees OCR transcripts per docs/sitemap.md Section 5 */}
          <EvidenceGallery
            mediaUrls={record.frame_media_urls}
            frames={record.payload.post.data?.thumbnail_frames}
            showOcr
          />

          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
              Riwayat Tanggapan ({record.official_responses.length})
            </div>
            {record.official_responses.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>Belum ada balasan.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {record.official_responses.map((r) => (
                  <div key={r.id} className="eg-surface-muted" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{r.authority_name}</div>
                    <div style={{ fontSize: 13 }}>{r.message}</div>
                    <ReactionAuditCallout audit={r.audit} compact />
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

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <Button
              label="Isi Contoh Normatif (Tes Audit)"
              variant="ghost"
              size="sm"
              onClick={() =>
                setMessage('Terima kasih atas laporannya, laporan sudah kami terima dan sedang kami koordinasikan dengan tim terkait.')
              }
            />
            <Button
              label="Isi Contoh Substantif"
              variant="ghost"
              size="sm"
              onClick={() =>
                setMessage(
                  'Tim Satgas Lapangan (PIC: Regu Pemeliharaan 03) dijadwalkan melakukan perbaikan dan normalisasi pada 16 Desember 2026 pukul 09.00 WIB dengan target selesai dalam 24 jam.',
                )
              }
            />
          </div>

          <textarea
            className="eg-textarea"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Tuliskan rencana aksi nyata, jadwal pengerjaan, dan unit/PIC yang bertanggung jawab..."
          />

          {/* Live AI Reaction Quality Audit Preview */}
          {message.trim().length > 0 && <ReactionAuditCallout audit={liveAudit} compact />}

          {/* Closure / Due Process Controls */}
          <div className="eg-surface-muted" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={markResolved}
                onChange={(e) => setMarkResolved(e.target.checked)}
              />
              {isSensitive
                ? 'Catat Status Prosedural Resmi (Due Process Exception)'
                : 'Tandai Kasus Selesai (Wajib Proof-of-Action)'}
            </label>

            {markResolved && !isSensitive && (
              <input
                className="eg-input"
                value={proofNote}
                onChange={(e) => setProofNote(e.target.value)}
                placeholder="Ringkasan Proof-of-Action (mis. No. Berita Acara & foto perbaikan lapangan)"
              />
            )}

            {markResolved && isSensitive && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <select
                  className="eg-select"
                  value={procStatus}
                  onChange={(e) => setProcStatus(e.target.value)}
                >
                  <option value="Dalam Penyelidikan">Dalam Penyelidikan</option>
                  <option value="Dalam Pemeriksaan Inspektorat">Dalam Pemeriksaan Inspektorat</option>
                  <option value="Selesai Prosedural">Selesai Prosedural</option>
                </select>
                <input
                  className="eg-input eg-mono"
                  value={regNumber}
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
              {feedback.ok ? <CheckCircle2 size={15} strokeWidth={1.75} /> : <AlertTriangle size={15} strokeWidth={1.75} />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button label="Batal" variant="ghost" size="md" onClick={() => navigate('/opd')} />
            <Button label="Publikasikan Tanggapan Resmi" variant="primary" size="md" type="submit" />
          </div>
        </form>
      </div>
    </div>
  );
}

export function OpdSlaPage() {
  const { state, scorecardRows } = useCore();
  const authSlug = state.session.authoritySlug;
  const myRow = scorecardRows.find((r) => r.authority_slug === authSlug) || scorecardRows[0];

  const escalations = state.auditLogs.filter(
    (l) => l.action === 'SLA_OVERDUE_ESCALATION' || l.action === 'SLA_REOPENED_DISPUTE',
  );

  return (
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 800 }}>Monitor SLA &amp; Eskalasi Instansi</h1>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
          Ringkasan kepatuhan SLA untuk <strong>{myRow?.authority_name || 'OPD Pilot'}</strong>.
        </div>
      </div>

      {myRow && (
        <div className="eg-kpi-grid">
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Total Kasus</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700 }}>{myRow.total_cases}</div>
          </div>
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Respon Substantif</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-teal-ink)' }}>
              {myRow.substantive_rate}%
            </div>
          </div>
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Flag Normatif</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-warning-ink)' }}>
              {myRow.normative_count}
            </div>
          </div>
          <div className="eg-surface" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Overdue / Eskalasi</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-error-ink)' }}>
              {myRow.overdue_count}
            </div>
          </div>
        </div>
      )}

      <div className="eg-surface" style={{ padding: 16 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Log Auto-Escalation &amp; Sanggahan</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {escalations.map((e) => (
            <div
              key={e.id}
              className="eg-surface-muted"
              style={{ padding: '10px 12px', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}
            >
              <div>
                <span className="eg-mono" style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--eg-error-ink)' }}>
                  {e.action}
                </span>{' '}
                — <Link to={`/opd/cases/${e.report_id}`}>{e.report_id}</Link>
                <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>{e.reason}</div>
              </div>
              <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                {new Date(e.timestamp).toLocaleString('id-ID')}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
