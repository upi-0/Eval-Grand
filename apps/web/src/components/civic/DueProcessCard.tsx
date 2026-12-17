import { Scale } from 'lucide-react';

interface DueProcessCardProps {
  proceduralStatus?: string | null;
  registrationNumber?: string | null;
  authorityName?: string | null;
}

export function DueProcessCard({
  proceduralStatus,
  registrationNumber,
  authorityName,
}: DueProcessCardProps) {
  const statusDisplay = proceduralStatus || 'Dalam Pemeriksaan Prosedural';
  const regDisplay = registrationNumber || 'Menunggu Registrasi Resmi APH';

  return (
    <div
      style={{
        background: 'var(--eg-info-tint)',
        borderLeft: '3px solid var(--color-info)',
        borderRadius: 0,
        padding: '12px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          fontWeight: 700,
          fontSize: 13,
          color: 'var(--eg-info-ink)',
        }}
      >
        <Scale size={15} strokeWidth={1.75} />
        <span>Pengecualian Due Process of Law (Kasus Sensitif / Hukum)</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 13 }}>
        <div>
          <span style={{ color: 'var(--color-text-secondary)' }}>Status Prosedural: </span>
          <strong style={{ color: 'var(--color-text-primary)' }}>{statusDisplay}</strong>
        </div>
        <div>
          <span style={{ color: 'var(--color-text-secondary)' }}>No. Registrasi: </span>
          <span className="eg-mono" style={{ fontWeight: 600, color: 'var(--eg-info-ink)' }}>
            {regDisplay}
          </span>
        </div>
        {authorityName && (
          <div>
            <span style={{ color: 'var(--color-text-secondary)' }}>Instansi: </span>
            <strong>{authorityName}</strong>
          </div>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
        Demi menjaga asas praduga tak bersalah dan kerahasiaan materi penyidikan, instansi penegak
        hukum cukup menampilkan status prosedural terverifikasi tanpa membuka berkas penyidikan ke
        publik.
      </div>
    </div>
  );
}
