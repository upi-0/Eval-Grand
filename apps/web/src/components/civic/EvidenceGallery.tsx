import { useState } from 'react';
import { FileText, ShieldCheck, X } from 'lucide-react';

export interface EvidenceFrameLike {
  ocr_context?: string | null;
  ocrContext?: string | null;
  context?: string | null;
}

interface EvidenceGalleryProps {
  mediaUrls: string[];
  frames?: EvidenceFrameLike[] | null;
  showOcr?: boolean;
}

export function EvidenceGallery({ mediaUrls, frames, showOcr = false }: EvidenceGalleryProps) {
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [ocrOpen, setOcrOpen] = useState(false);

  if (!mediaUrls || mediaUrls.length === 0) {
    return (
      <div
        style={{
          padding: '12px 14px',
          borderLeft: '2px solid var(--color-border-emphasized)',
          background: 'var(--color-background-muted)',
          fontSize: 13,
          color: 'var(--color-text-secondary)',
        }}
      >
        Tidak ada frame media yang dilampirkan untuk laporan ini.
      </div>
    );
  }

  const ocrTexts = (frames || [])
    .map((f, idx) => ({
      idx: idx + 1,
      text: (f.ocr_context ?? f.ocrContext ?? f.context ?? '').trim(),
    }))
    .filter((x) => x.text.length > 0);

  return (
    <figure style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: mediaUrls.length === 1 ? '1fr' : '2fr 1fr',
          gap: 6,
        }}
      >
        <button
          type="button"
          onClick={() => setLightboxUrl(mediaUrls[0])}
          aria-label="Perbesar frame bukti utama"
          style={{
            padding: 0,
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-inner)',
            overflow: 'hidden',
            background: 'var(--color-background-muted)',
            cursor: 'pointer',
            position: 'relative',
            aspectRatio: '16 / 10',
          }}
        >
          <img
            src={mediaUrls[0]}
            alt="Frame bukti lapangan terverifikasi 1"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        </button>

        {mediaUrls.length > 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {mediaUrls.slice(1, 3).map((url, idx) => (
              <button
                key={url}
                type="button"
                onClick={() => setLightboxUrl(url)}
                aria-label={`Perbesar frame bukti ${idx + 2}`}
                style={{
                  padding: 0,
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-inner)',
                  overflow: 'hidden',
                  background: 'var(--color-background-muted)',
                  cursor: 'pointer',
                  position: 'relative',
                  flex: 1,
                  aspectRatio: '16 / 10',
                }}
              >
                <img
                  src={url}
                  alt={`Frame bukti lapangan terverifikasi ${idx + 2}`}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Journalistic Provenance Caption Bar */}
      <figcaption
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          fontSize: 12,
          color: 'var(--color-text-secondary)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <ShieldCheck size={13} strokeWidth={1.75} style={{ color: 'var(--eg-teal-ink)' }} />
          <span>
            Media Teredaksi PII · <span className="eg-mono">{mediaUrls.length}</span> frame bukti
            lapangan terverifikasi
          </span>
        </span>
        <span style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
          Klik frame untuk memperbesar
        </span>
      </figcaption>

      {/* Role-gated OCR Transcripts (OPD & Verifier only — hidden on Public) */}
      {showOcr && ocrTexts.length > 0 && (
        <div
          style={{
            padding: '10px 12px',
            background: 'var(--color-background-muted)',
            borderLeft: '2px solid var(--color-border-emphasized)',
          }}
        >
          <button
            type="button"
            onClick={() => setOcrOpen((v) => !v)}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--color-text-primary)',
            }}
          >
            <FileText size={14} strokeWidth={1.75} />
            {ocrOpen
              ? 'Sembunyikan Transkrip OCR Frame'
              : `Lihat Transkrip OCR Frame (${ocrTexts.length}) — Khusus Internal/Verifikator`}
          </button>
          {ocrOpen && (
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {ocrTexts.map((item) => (
                <pre
                  key={item.idx}
                  className="eg-mono"
                  style={{
                    margin: 0,
                    padding: '8px 10px',
                    fontSize: 11.5,
                    background: 'var(--color-background-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-inner)',
                    whiteSpace: 'pre-wrap',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  {`[Frame #${item.idx}]\n${item.text}`}
                </pre>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lightbox Overlay */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau Media Bukti"
          onClick={() => setLightboxUrl(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(11, 18, 32, 0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'relative',
              maxWidth: 920,
              width: '100%',
              background: 'var(--color-background-surface)',
              borderRadius: 'var(--radius-inner)',
              overflow: 'hidden',
              boxShadow: 'var(--shadow-high)',
            }}
          >
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              aria-label="Tutup pratinjau media"
              style={{
                position: 'absolute',
                top: 10,
                right: 10,
                background: 'rgba(11, 18, 32, 0.85)',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: 'var(--radius-inner)',
                width: 32,
                height: 32,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={18} strokeWidth={1.75} />
            </button>
            <img
              src={lightboxUrl}
              alt="Bukti lapangan diperbesar"
              style={{ width: '100%', maxHeight: '80vh', objectFit: 'contain', display: 'block' }}
            />
          </div>
        </div>
      )}
    </figure>
  );
}
