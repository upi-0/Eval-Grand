import { useNavigate } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { Shield } from 'lucide-react';
import type { SlaStatus } from '../../types/core';

interface ModeratedEvidenceBarProps {
  reportId: string;
  slaStatus: SlaStatus;
}

export function ModeratedEvidenceBar({ reportId, slaStatus }: ModeratedEvidenceBarProps) {
  const navigate = useNavigate();
  const canDispute = slaStatus === 'resolved';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div
        style={{
          fontSize: 11,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          color: 'var(--color-text-secondary)',
        }}
      >
        Partisipasi Warga Terstruktur
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Button
          label="Tambah Bukti"
          variant="primary"
          size="md"
          width="100%"
          onClick={() => navigate(`/reports/${reportId}/evidence`)}
        />
        <Button
          label="Sanggah Penyelesaian"
          variant="secondary"
          size="md"
          width="100%"
          isDisabled={!canDispute}
          tooltip={
            canDispute
              ? 'Ajukan sanggahan jika kondisi lapangan belum benar-benar tertangani'
              : 'Tombol Sanggah Penyelesaian aktif setelah instansi menandai laporan Selesai'
          }
          onClick={() => {
            if (canDispute) navigate(`/reports/${reportId}/dispute`);
          }}
        />
      </div>

      {!canDispute && (
        <div style={{ fontSize: 11.5, color: 'var(--color-text-muted)', lineHeight: 1.45 }}>
          Sanggah Penyelesaian terbuka otomatis setelah instansi menandai kasus ini Selesai.
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 6,
          paddingTop: 10,
          borderTop: '1px solid var(--color-border)',
          fontSize: 11.5,
          color: 'var(--color-text-secondary)',
          lineHeight: 1.45,
        }}
      >
        <Shield size={13} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          Komentar bebas dinonaktifkan untuk mencegah <em>trial by social media</em>. Seluruh bukti baru melalui
          validasi AI &amp; redaksi PII.
        </span>
      </div>
    </div>
  );
}
