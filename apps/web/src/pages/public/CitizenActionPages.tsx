import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { ArrowLeft, CheckCircle2, Shield } from 'lucide-react';
import { useCore } from '../../store/coreStore';

interface ActionFormProps {
  mode: 'evidence' | 'dispute' | 'needs_evidence_contribute';
}

export function CitizenActionPage({ mode }: ActionFormProps) {
  const { report_id, item_id } = useParams();
  const targetId = report_id || item_id || '';
  const { state, submitCitizenContribution } = useCore();
  const navigate = useNavigate();

  const record = state.cases.find((c) => c.report_id === targetId);
  const [jalanLandmark, setJalanLandmark] = useState(
    record?.payload.validations.second.location.jalan || '',
  );
  const [observedDate, setObservedDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [attachmentLabel, setAttachmentLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const title =
    mode === 'dispute'
      ? 'Sanggah Penyelesaian'
      : mode === 'needs_evidence_contribute'
        ? 'Kontribusi Bukti Tambahan'
        : 'Tambah Bukti Lapangan';

  const backHref =
    mode === 'needs_evidence_contribute' ? '/needs-evidence' : `/reports/${targetId}`;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = submitCitizenContribution({
      reportId: targetId,
      type: mode,
      jalanLandmark,
      observedDate,
      note,
      attachmentLabel,
    });
    if (!res.ok) {
      setError(res.error || 'Gagal mengirim kontribusi.');
      return;
    }
    setSubmitted(true);
  };

  return (
    <div className="eg-container" style={{ maxWidth: 680 }}>
      <div style={{ marginBottom: 14 }}>
        <Link to={backHref} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 600 }}>
          <ArrowLeft size={14} strokeWidth={1.75} />
          Kembali
        </Link>
      </div>

      <div
        style={{
          paddingTop: 18,
          borderTop: '1px solid var(--color-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div>
          <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
            KASUS: {targetId}
          </span>
          <h1 style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{title}</h1>
        </div>

        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--eg-info-tint)',
            border: '1px solid var(--eg-info-border)',
            color: 'var(--eg-info-ink)',
            fontSize: 12.5,
            display: 'flex',
            gap: 8,
            alignItems: 'flex-start',
          }}
        >
          <Shield size={15} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            Setiap bukti dan sanggahan akan melewati <strong>AI Validation, PII Redaction, dan Verifikator Independen</strong> sebelum
            tampil di thread publik atau membuka ulang Public SLA Clock. Identitas pengirim tidak pernah dipublikasikan.
          </span>
        </div>

        {submitted ? (
          <div
            style={{
              padding: 18,
              borderRadius: 'var(--radius-element)',
              background: 'var(--eg-success-tint)',
              border: '1px solid var(--eg-success-border)',
              color: 'var(--eg-success-ink)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
              <CheckCircle2 size={18} strokeWidth={1.75} />
              Kontribusi Terkirim ke Antrean Verifikasi
            </div>
            <p style={{ margin: 0, fontSize: 13.5 }}>
              Data Anda telah masuk ke antrean <code>/verifier/contributions</code> untuk verifikasi dan redaksi PII.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <Button label="Kembali ke Laporan" variant="primary" size="sm" onClick={() => navigate(backHref)} />
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label htmlFor="jalan" style={{ fontSize: 13, fontWeight: 600 }}>
                Nama Jalan / Patokan Lokasi
              </label>
              <input
                id="jalan"
                className="eg-input"
                value={jalanLandmark}
                onChange={(e) => setJalanLandmark(e.target.value)}
                placeholder="Contoh: Jalan Rumah Sakit depan gerbang RSUD Ujungberung"
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label htmlFor="obs-date" style={{ fontSize: 13, fontWeight: 600 }}>
                Tanggal Pengamatan di Lapangan
              </label>
              <input
                id="obs-date"
                type="date"
                className="eg-input"
                value={observedDate}
                onChange={(e) => setObservedDate(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label htmlFor="attach" style={{ fontSize: 13, fontWeight: 600 }}>
                Lampiran Foto / Bukti Lapangan {mode === 'dispute' ? '(Wajib)' : '(Opsional)'}
              </label>
              <input
                id="attach"
                type="file"
                accept="image/*,video/*"
                className="eg-input"
                onChange={(e) => setAttachmentLabel(e.target.files?.[0]?.name || '')}
              />
              {attachmentLabel && (
                <span className="eg-mono" style={{ fontSize: 12, color: 'var(--eg-teal-ink)' }}>
                  File dipilih: {attachmentLabel}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label htmlFor="note" style={{ fontSize: 13, fontWeight: 600 }}>
                Catatan Faktual (Wajib, tanpa komentar personal)
              </label>
              <textarea
                id="note"
                className="eg-textarea"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  mode === 'dispute'
                    ? 'Jelaskan kondisi lapangan terkini yang membuktikan masalah belum tertangani...'
                    : 'Tuliskan detail faktual lokasi, waktu, atau dampak kejadian...'
                }
              />
            </div>

            {error && (
              <div
                role="alert"
                style={{
                  padding: '8px 12px',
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

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button label="Batal" variant="ghost" size="md" onClick={() => navigate(backHref)} />
              <Button
                label={mode === 'dispute' ? 'Ajukan Sanggahan' : 'Kirim Bukti Tambahan'}
                variant="primary"
                size="md"
                type="submit"
              />
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
