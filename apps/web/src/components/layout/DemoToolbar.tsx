import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import {
  Building2,
  ChevronDown,
  FileJson,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  Upload,
  User,
  X,
} from 'lucide-react';
import { normalizeAuthoritySlug } from '../../lib/slugs';
import { useCore } from '../../store/coreStore';

const SAMPLE_INGEST_JSON = JSON.stringify(
  {
    post: {
      source: 'instagram:tags',
      url: 'https://www.instagram.com/p/LiveDemoIngest01/',
      taken_at: '2026-12-15T11:20:00+00:00',
      caption: 'Jembatan penyeberangan di Jalan Buah Batu retak parah dan pegangan besi patah, rawan ambruk saat jam sibuk.',
      thumbnail_bob: 'eg-dump/thumbnails/demo/live_ingest.jpg',
      data: {
        thumbnail_frames: [
          {
            frame_bob: 'eg-dump/thumbnails/demo/live_ingest.jpg',
            context: 'JPO BUAH BATU RETAK PARAH BAHAYA PEJALAN KAKI',
          },
        ],
        comments: [],
        uploader: 'Warga Buah Batu',
        uploader_id: '770192',
        channel: 'warga.buahbatu',
        media_type: 'image',
        like_count: 3,
        comment_count: 1,
      },
      looked_up: true,
    },
    validations: {
      first: {
        matched: true,
        reason: 'Passed 2A First Validate criteria',
        evaluated_caption: true,
        evaluated_thumbnail: true,
        scores: {
          thumbnail_actionable: 0.92,
          caption_actionable: 0.95,
          complaint_category: 'public_infrastructure',
          complaint_category_confidence: 0.97,
        },
      },
      second: {
        date: '2026-12-15',
        location: {
          provinsi: 'Jawa Barat',
          regency: 'Bandung',
          type: 'KOTA',
          kecamatan: 'Buahbatu',
          jalan: 'Jalan Buah Batu',
        },
        authorities: [
          {
            name: 'Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung',
            score: 'high',
            confidence: 'high',
            response: null,
            source: [],
          },
        ],
        context:
          'Struktur jembatan penyeberangan di koridor Jalan Buah Batu, Kecamatan Buahbatu, Kota Bandung dilaporkan mengalami retakan pada lantai dan kerusakan pagar pengaman. Risiko keselamatan pejalan kaki tinggi terutama pada jam sibuk.',
        category: ['Kerusakan Infrastruktur'],
        confidence: 'high',
        sources: ['bandung.go.id'],
        is_recent_incident: true,
        is_genuine_complaint: true,
        sensitivity_tier: 'public_service',
        post_url: 'https://www.instagram.com/p/LiveDemoIngest01/',
        source: 'instagram:tags',
        priority_score: 0.864,
        priority_breakdown: {
          urgency_impact: 0.91,
          evidence_completeness: 0.78,
          priority_score: 0.864,
        },
        publishing_decision: 'auto_publish',
        decision_reason: 'Auto-published: public_service tier with high confidence (priority_score=0.86)',
      },
    },
    osint: {
      model: 'gemini-4-hydrogen',
      agent: 'osint-extractor',
      decision_model: 'jev-1.14',
      executed_at: '2026-12-15T11:30:00+00:00',
      duration_seconds: 24.5,
      images_inspected: 1,
      comments_inspected: 0,
    },
  },
  null,
  2,
);

export function DemoToolbar({ inverted = false }: { inverted?: boolean }) {
  const { state, setSession, toggleAppearance, resetDemoState, ingestCoreReportPayload } = useCore();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [ingestOpen, setIngestOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [ingestResult, setIngestResult] = useState<{
    ok: boolean;
    message: string;
    route?: string;
  } | null>(null);

  const switchRole = (
    role: 'PUBLIC' | 'OPD_RESPONDER' | 'VERIFIER',
    actorLabel: string,
    authorityName?: string,
    redirectTo?: string,
  ) => {
    setSession({
      role,
      actorLabel,
      authorityName,
      authoritySlug: authorityName ? normalizeAuthoritySlug(authorityName) : undefined,
    });
    setMenuOpen(false);
    if (redirectTo) navigate(redirectTo);
  };

  const handleIngest = () => {
    const res = ingestCoreReportPayload(jsonInput);
    if (!res.ok) {
      setIngestResult({ ok: false, message: res.error || 'Gagal memproses payload.' });
      return;
    }
    setIngestResult({
      ok: true,
      message: `Berhasil ingest ${res.reportId} -> Gate: ${res.decision}`,
      route: res.destinationRoute,
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setJsonInput(reader.result);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <button
        type="button"
        onClick={toggleAppearance}
        aria-label={state.appearance === 'light' ? 'Aktifkan mode gelap' : 'Aktifkan mode terang'}
        title={state.appearance === 'light' ? 'Mode Gelap' : 'Mode Terang'}
        style={{
          background: inverted ? 'rgba(255,255,255,0.08)' : 'var(--color-background-muted)',
          color: inverted ? '#EEF3FA' : 'var(--color-text-primary)',
          border: `1px solid ${inverted ? 'rgba(255,255,255,0.18)' : 'var(--color-border)'}`,
          borderRadius: 'var(--radius-element)',
          width: 34,
          height: 34,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
        }}
      >
        {state.appearance === 'light' ? (
          <Moon size={16} strokeWidth={1.75} />
        ) : (
          <Sun size={16} strokeWidth={1.75} />
        )}
      </button>

      <button
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        aria-expanded={menuOpen}
        style={{
          background: inverted ? 'rgba(255,255,255,0.08)' : 'var(--color-background-surface)',
          color: inverted ? '#EEF3FA' : 'var(--color-text-primary)',
          border: `1px solid ${inverted ? 'rgba(255,255,255,0.2)' : 'var(--color-border-emphasized)'}`,
          borderRadius: 'var(--radius-element)',
          padding: '6px 10px',
          fontSize: 12.5,
          fontWeight: 600,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer',
        }}
      >
        {state.session.role === 'VERIFIER' ? (
          <ShieldCheck size={14} strokeWidth={1.75} />
        ) : state.session.role === 'OPD_RESPONDER' ? (
          <Building2 size={14} strokeWidth={1.75} />
        ) : (
          <User size={14} strokeWidth={1.75} />
        )}
        <span style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {state.session.actorLabel}
        </span>
        <ChevronDown size={14} strokeWidth={1.75} />
      </button>

      {menuOpen && (
        <div
          className="eg-surface"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            width: 280,
            zIndex: 400,
            boxShadow: 'var(--shadow-med)',
            padding: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--color-text-muted)', padding: '2px 6px' }}>
            Ganti Peran Demo (RBAC Aktif)
          </div>

          <button
            type="button"
            onClick={() => switchRole('PUBLIC', 'Publik (Warga)', undefined, '/')}
            style={menuItemStyle(state.session.role === 'PUBLIC')}
          >
            <User size={14} strokeWidth={1.75} />
            <span>Publik (Warga) — Forum Terbuka</span>
          </button>

          <button
            type="button"
            onClick={() =>
              switchRole(
                'OPD_RESPONDER',
                'OPD · DSDABM Kota Bandung',
                'Dinas Sumber Daya Air dan Bina Marga (DSDABM) Kota Bandung',
                '/opd',
              )
            }
            style={menuItemStyle(
              state.session.role === 'OPD_RESPONDER' &&
                state.session.authorityName?.includes('DSDABM') === true,
            )}
          >
            <Building2 size={14} strokeWidth={1.75} />
            <span>OPD · DSDABM Kota Bandung</span>
          </button>

          <button
            type="button"
            onClick={() =>
              switchRole(
                'OPD_RESPONDER',
                'OPD · BPBD Kota Bandung',
                'BPBD Kota Bandung',
                '/opd',
              )
            }
            style={menuItemStyle(
              state.session.role === 'OPD_RESPONDER' &&
                state.session.authorityName === 'BPBD Kota Bandung',
            )}
          >
            <Building2 size={14} strokeWidth={1.75} />
            <span>OPD · BPBD Kota Bandung</span>
          </button>

          <button
            type="button"
            onClick={() =>
              switchRole(
                'OPD_RESPONDER',
                'APH · Polrestabes Bandung',
                'Polrestabes Bandung',
                '/opd',
              )
            }
            style={menuItemStyle(
              state.session.role === 'OPD_RESPONDER' &&
                state.session.authorityName === 'Polrestabes Bandung',
            )}
          >
            <Building2 size={14} strokeWidth={1.75} />
            <span>APH · Polrestabes Bandung</span>
          </button>

          <button
            type="button"
            onClick={() =>
              switchRole('VERIFIER', 'Verifikator Independen', undefined, '/verifier')
            }
            style={menuItemStyle(state.session.role === 'VERIFIER')}
          >
            <ShieldCheck size={14} strokeWidth={1.75} />
            <span>Verifikator Independen (Gate)</span>
          </button>

          <div style={{ height: 1, background: 'var(--color-border)', margin: '4px 0' }} />

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setIngestResult(null);
              setIngestOpen(true);
            }}
            style={menuItemStyle(false)}
          >
            <FileJson size={14} strokeWidth={1.75} />
            <span>Ingest CoreReportPayload JSON</span>
          </button>

          <button
            type="button"
            onClick={() => {
              resetDemoState();
              setMenuOpen(false);
            }}
            style={menuItemStyle(false)}
          >
            <RotateCcw size={14} strokeWidth={1.75} />
            <span>Reset Data Demo</span>
          </button>
        </div>
      )}

      {/* Live CoreReportPayload JSON Ingest Drawer */}
      {ingestOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ingest CoreReportPayload JSON"
          onClick={() => setIngestOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 900,
            background: 'rgba(11, 18, 32, 0.55)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(540px, 100vw)',
              height: '100%',
              background: 'var(--color-background-surface)',
              borderLeft: '1px solid var(--color-border)',
              boxShadow: 'var(--shadow-high)',
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 700 }}>Ingest CoreReportPayload JSON</h2>
                <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
                  Tempel output JSON dari <code>services/ai/scripts/second_validate.py</code> untuk merutekannya langsung lewat Tiered Confidence Gate.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIngestOpen(false)}
                aria-label="Tutup panel ingest"
                style={{
                  background: 'var(--color-background-muted)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-element)',
                  width: 32,
                  height: 32,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--color-text-primary)',
                }}
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <Button
                label="Muat Contoh second_validate.py"
                variant="secondary"
                size="sm"
                onClick={() => setJsonInput(SAMPLE_INGEST_JSON)}
              />
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  fontSize: 12.5,
                  fontWeight: 600,
                  borderRadius: 'var(--radius-element)',
                  border: '1px solid var(--color-border-control)',
                  background: 'var(--color-background-surface)',
                  cursor: 'pointer',
                }}
              >
                <Upload size={14} strokeWidth={1.75} />
                Unggah File .json
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileUpload}
                  style={{ display: 'none' }}
                />
              </label>
            </div>

            <textarea
              className="eg-textarea eg-mono"
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder='{ "post": {...}, "validations": { "second": {...} }, "osint": {...} }'
              style={{ minHeight: 280, fontSize: 12 }}
            />

            {ingestResult && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-element)',
                  background: ingestResult.ok ? 'var(--eg-success-tint)' : 'var(--eg-error-tint)',
                  border: `1px solid ${ingestResult.ok ? 'var(--eg-success-border)' : 'var(--eg-error-border)'}`,
                  color: ingestResult.ok ? 'var(--eg-success-ink)' : 'var(--eg-error-ink)',
                  fontSize: 13,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <span>{ingestResult.message}</span>
                {ingestResult.ok && ingestResult.route && (
                  <Button
                    label={`Buka Tujuan (${ingestResult.route})`}
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const dest = ingestResult.route!;
                      setIngestOpen(false);
                      navigate(dest);
                    }}
                  />
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 'auto' }}>
              <Button label="Tutup" variant="ghost" size="md" onClick={() => setIngestOpen(false)} />
              <Button label="Proses ke Gate" variant="primary" size="md" onClick={handleIngest} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function menuItemStyle(active: boolean): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    textAlign: 'left',
    padding: '7px 10px',
    borderRadius: 'var(--radius-element)',
    border: 'none',
    background: active ? 'var(--color-accent-muted)' : 'transparent',
    color: active ? 'var(--color-text-accent)' : 'var(--color-text-primary)',
    fontSize: 12.5,
    fontWeight: active ? 600 : 500,
    cursor: 'pointer',
  };
}
