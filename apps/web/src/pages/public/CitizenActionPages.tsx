import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { ArrowLeft, CheckCircle2, Shield } from 'lucide-react';
import { ApiError, publicApi } from '../../lib/apiClient';

interface ActionFormProps {
  mode: 'evidence' | 'dispute' | 'needs_evidence_contribute';
}

export function CitizenActionPage({ mode }: ActionFormProps) {
  const { report_id, item_id } = useParams();
  const targetId = report_id || item_id || '';
  const navigate = useNavigate();

  const [jalanLandmark, setJalanLandmark] = useState('');
  const [observedDate, setObservedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  // Best-effort client preload of location jalan for form convenience
  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;

    const preload =
      mode === 'needs_evidence_contribute'
        ? publicApi.getNeedsEvidenceItem(targetId).then((res) => res.item.location.jalan)
        : publicApi.getReport(targetId).then((res) => res.report.location.jalan);

    preload
      .then((jalan) => {
        if (!cancelled && jalan) {
          setJalanLandmark((prev) => prev || jalan);
        }
      })
      .catch(() => {
        // Non-blocking convenience preload
      });

    return () => {
      cancelled = true;
    };
  }, [mode, targetId]);

  const title =
    mode === 'dispute'
      ? 'Sanggah Penyelesaian'
      : mode === 'needs_evidence_contribute'
        ? 'Kontribusi Bukti Tambahan'
        : 'Tambah Bukti Lapangan';

  const backHref =
    mode === 'needs_evidence_contribute' ? '/needs-evidence' : `/reports/${targetId}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedNote = note.trim();
    if (trimmedNote.length < 10) {
      setError('Catatan faktual minimal 10 karakter.');
      return;
    }

    if (mode === 'dispute' && !selectedFile) {
      setError('Lampiran foto bukti lapangan wajib disertakan untuk sanggahan penyelesaian.');
      return;
    }

    let payload: FormData | Record<string, unknown>;
    if (selectedFile) {
      const formData = new FormData();
      formData.append('note', trimmedNote);
      if (jalanLandmark.trim()) formData.append('jalan_landmark', jalanLandmark.trim());
      if (observedDate) formData.append('observed_date', observedDate);
      formData.append('attachment', selectedFile);
      formData.append('attachment_label', selectedFile.name);
      payload = formData;
    } else {
      payload = {
        note: trimmedNote,
        jalan_landmark: jalanLandmark.trim() || null,
        observed_date: observedDate || null,
      };
    }

    setSubmitting(true);
    try {
      if (mode === 'dispute') {
        await publicApi.submitDispute(targetId, payload);
      } else if (mode === 'needs_evidence_contribute') {
        await publicApi.contributeNeedsEvidence(targetId, payload);
      } else {
        await publicApi.submitEvidence(targetId, payload);
      }
      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Gagal mengirim kontribusi ke server. Silakan coba lagi.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="eg-container" style={{ maxWidth: 680 }}>
      <div style={{ marginBottom: 14 }}>
        <Link
          to={backHref}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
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
            Setiap bukti dan sanggahan akan melewati{' '}
            <strong>AI Validation, PII Redaction, dan Verifikator Independen</strong> sebelum tampil
            di thread publik atau membuka ulang Public SLA Clock. Identitas pengirim tidak pernah
            dipublikasikan.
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
              Data Anda telah masuk ke antrean <code>/verifier/contributions</code> untuk verifikasi
              dan redaksi PII.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <Button
                label="Kembali ke Laporan"
                variant="primary"
                size="sm"
                onClick={() => navigate(backHref)}
              />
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
                accept="image/*"
                className="eg-input"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              />
              {selectedFile && (
                <span className="eg-mono" style={{ fontSize: 12, color: 'var(--eg-teal-ink)' }}>
                  File dipilih: {selectedFile.name} ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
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
              <Button
                label="Batal"
                variant="ghost"
                size="md"
                isDisabled={submitting}
                onClick={() => navigate(backHref)}
              />
              <Button
                label={
                  submitting
                    ? 'Mengirim...'
                    : mode === 'dispute'
                      ? 'Ajukan Sanggahan'
                      : 'Kirim Bukti Tambahan'
                }
                variant="primary"
                size="md"
                type="submit"
                isDisabled={submitting}
              />
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
