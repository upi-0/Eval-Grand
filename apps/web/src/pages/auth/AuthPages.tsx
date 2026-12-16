import React, { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { Building2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../../components/civic/BrandLogo';
import { normalizeAuthoritySlug } from '../../lib/slugs';
import { useCore } from '../../store/coreStore';

export function LoginPage() {
  const { setSession } = useCore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = searchParams.get('next');

  const signInPreset = (
    role: 'OPD_RESPONDER' | 'VERIFIER',
    actorLabel: string,
    authorityName?: string,
  ) => {
    setSession({
      role,
      actorLabel,
      authorityName,
      authoritySlug: authorityName ? normalizeAuthoritySlug(authorityName) : undefined,
    });
    if (nextPath) {
      navigate(nextPath, { replace: true });
    } else {
      navigate(role === 'VERIFIER' ? '/verifier' : '/opd', { replace: true });
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div className="eg-surface" style={{ width: '100%', maxWidth: 460, overflow: 'hidden' }}>
        <div className="eg-ribbon-public" />
        <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Link to="/" style={{ textDecoration: 'none' }}>
            <BrandLogo height={34} />
          </Link>

          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800 }}>Masuk Portal Instansi &amp; Verifikator</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--color-text-secondary)' }}>
              Warga tidak memerlukan akun untuk memantau laporan publik, Scorecard SLA, atau mengirim bukti tambahan.
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
              Akses Cepat Demo Hackathon (RBAC):
            </div>

            <button
              type="button"
              onClick={() =>
                signInPreset(
                  'OPD_RESPONDER',
                  'OPD · DSDABM Kota Bandung',
                  'Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung',
                )
              }
              style={presetBtnStyle}
            >
              <Building2 size={16} strokeWidth={1.75} />
              <div>
                <div style={{ fontWeight: 700 }}>OPD Responder — DSDABM Kota Bandung</div>
                <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                  Akses /opd/* · Tindak lanjut infrastruktur &amp; banjir
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                signInPreset('OPD_RESPONDER', 'OPD · BPBD Kota Bandung', 'BPBD Kota Bandung')
              }
              style={presetBtnStyle}
            >
              <Building2 size={16} strokeWidth={1.75} />
              <div>
                <div style={{ fontWeight: 700 }}>OPD Responder — BPBD Kota Bandung</div>
                <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                  Akses /opd/* · Penanggulangan bencana
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                signInPreset('OPD_RESPONDER', 'APH · Polrestabes Bandung', 'Polrestabes Bandung')
              }
              style={presetBtnStyle}
            >
              <Building2 size={16} strokeWidth={1.75} />
              <div>
                <div style={{ fontWeight: 700 }}>APH Responder — Polrestabes Bandung</div>
                <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                  Akses /opd/* · Mode Due Process untuk kasus sensitif
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => signInPreset('VERIFIER', 'Verifikator Independen')}
              style={{
                ...presetBtnStyle,
                borderColor: 'var(--eg-warning-border)',
                background: 'var(--eg-warning-tint)',
              }}
            >
              <ShieldCheck size={16} strokeWidth={1.75} color="var(--eg-warning-ink)" />
              <div>
                <div style={{ fontWeight: 700, color: 'var(--eg-warning-ink)' }}>
                  Verifikator Independen (Ombudsman / Civic Tech)
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                  Akses /verifier/* · Tiered Confidence Gate &amp; Audit Log
                </div>
              </div>
            </button>
          </div>

          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12, fontSize: 12.5 }}>
            <Link to="/">← Kembali ke Forum Akuntabilitas Publik</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LogoutPage() {
  const { setSession } = useCore();
  const navigate = useNavigate();

  useEffect(() => {
    setSession({ role: 'PUBLIC', actorLabel: 'Publik (Warga)' });
    navigate('/', { replace: true });
  }, [navigate, setSession]);

  return null;
}

export function ForbiddenPage() {
  const { state } = useCore();
  const navigate = useNavigate();

  return (
    <div className="eg-container" style={{ maxWidth: 560, paddingTop: 48 }}>
      <div className="eg-surface" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--eg-error-ink)', fontWeight: 700 }}>
          <ShieldAlert size={20} strokeWidth={1.75} />
          <span>403 — Batas Kewenangan Tata Kelola (RBAC)</span>
        </div>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>
          Peran aktif Anda saat ini adalah <strong>{state.session.actorLabel}</strong>. Demi mencegah konflik
          kepentingan, <strong>OPD Responder</strong> tidak dapat mengakses konsol <strong>Verifikator Independen</strong>,
          dan sebaliknya.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button
            label={state.session.role === 'OPD_RESPONDER' ? 'Ke Kotak Masuk OPD' : 'Ke Konsol Verifikator'}
            variant="primary"
            size="sm"
            onClick={() => navigate(state.session.role === 'OPD_RESPONDER' ? '/opd' : '/verifier')}
          />
          <Button label="Ke Forum Publik" variant="secondary" size="sm" onClick={() => navigate('/')} />
        </div>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="eg-container" style={{ maxWidth: 520, paddingTop: 48 }}>
      <div className="eg-surface" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h1 style={{ fontSize: 20, fontWeight: 800 }}>404 — Halaman Tidak Ditemukan</h1>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--color-text-secondary)' }}>
          Tautan yang Anda buka tidak tersedia di portal Eval Grand.
        </p>
        <div style={{ display: 'flex', gap: 12, fontSize: 13, fontWeight: 600 }}>
          <Link to="/">Beranda (/)</Link>
          <Link to="/r/kota-bandung">Pilot Kota Bandung (/r/kota-bandung)</Link>
        </div>
      </div>
    </div>
  );
}

const presetBtnStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  textAlign: 'left',
  padding: '10px 12px',
  borderRadius: 'var(--radius-element)',
  border: '1px solid var(--color-border-emphasized)',
  background: 'var(--color-background-surface)',
  color: 'var(--color-text-primary)',
  cursor: 'pointer',
  width: '100%',
};
