import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  Building2,
  Calendar,
  CheckCircle2,
  ExternalLink,
  History,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { CategoryPill } from '../../components/civic/CategoryPill';
import { DueProcessCard } from '../../components/civic/DueProcessCard';
import { EvidenceGallery } from '../../components/civic/EvidenceGallery';
import { ModeratedEvidenceBar } from '../../components/civic/ModeratedEvidenceBar';
import { PIIRedactedText } from '../../components/civic/PIIRedactedText';
import { PriorityScoreMeter } from '../../components/civic/PriorityScoreMeter';
import { PublicSLAClock } from '../../components/civic/PublicSLAClock';
import { ReactionAuditCallout } from '../../components/civic/ReactionAuditCallout';
import { publicApi } from '../../lib/apiClient';
import {
  formatRegencyDisplayName,
  formatRegencyFromSlug,
  normalizeAuthoritySlug,
  normalizeKecamatanSlug,
} from '../../lib/slugs';
import type { PublicReport, ReportTimelineEvent } from '../../types/api';

export interface ReportThreadPageProps {
  initialReport?: PublicReport | null;
  notFound?: boolean;
  error?: string | null;
}

function PlatformSourceIcon({ platform }: { platform?: string | null }) {
  const raw = (platform || '').trim();
  const lower = raw.toLowerCase();

  let label = 'Media Sosial';
  let kind: 'instagram' | 'tiktok' | 'youtube' | 'x' | 'generic' = 'generic';
  if (lower.startsWith('instagram')) {
    label = 'Instagram';
    kind = 'instagram';
  } else if (lower.startsWith('tiktok')) {
    label = 'TikTok';
    kind = 'tiktok';
  } else if (lower.startsWith('youtube')) {
    label = 'YouTube';
    kind = 'youtube';
  } else if (lower === 'x' || lower.startsWith('x:') || lower.startsWith('twitter')) {
    label = 'X';
    kind = 'x';
  }

  const tooltip = raw ? `${label} (${raw})` : label;

  return (
    <span
      title={tooltip}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        color: 'var(--color-text-muted)',
      }}
    >
      {kind === 'instagram' && (
        <svg
          width={15}
          height={15}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          role="img"
          aria-label={tooltip}
        >
          <title>{tooltip}</title>
          <rect x="2.5" y="2.5" width="19" height="19" rx="5" />
          <circle cx="12" cy="12" r="4.2" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      )}
      {kind === 'tiktok' && (
        <svg
          width={15}
          height={15}
          viewBox="0 0 24 24"
          fill="currentColor"
          role="img"
          aria-label={tooltip}
        >
          <title>{tooltip}</title>
          <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
        </svg>
      )}
      {kind === 'youtube' && (
        <svg
          width={15}
          height={15}
          viewBox="0 0 24 24"
          fill="currentColor"
          role="img"
          aria-label={tooltip}
        >
          <title>{tooltip}</title>
          <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z" />
        </svg>
      )}
      {kind === 'x' && (
        <svg
          width={15}
          height={15}
          viewBox="0 0 24 24"
          fill="currentColor"
          role="img"
          aria-label={tooltip}
        >
          <title>{tooltip}</title>
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      )}
      {kind === 'generic' && (
        <svg
          width={15}
          height={15}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          role="img"
          aria-label={tooltip}
        >
          <title>{tooltip}</title>
          <circle cx="12" cy="12" r="9.5" />
          <path d="M2.5 12h19" />
          <path d="M12 2.5a14.5 14.5 0 0 1 0 19 14.5 14.5 0 0 1 0-19" />
        </svg>
      )}
    </span>
  );
}

export function ReportThreadPage({
  initialReport = null,
  notFound = false,
  error = null,
}: ReportThreadPageProps) {
  const [item, setItem] = useState<PublicReport | null>(initialReport);
  const [timeline, setTimeline] = useState<ReportTimelineEvent[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);

  useEffect(() => {
    setItem(initialReport);
  }, [initialReport]);

  const reportId = item?.report_id;

  // Client-side fetch of public audit timeline
  useEffect(() => {
    if (!reportId) {
      setTimeline([]);
      return;
    }
    let cancelled = false;
    setTimelineLoading(true);
    publicApi
      .getReportTimeline(reportId)
      .then((res) => {
        if (!cancelled) {
          setTimeline(res.events);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTimeline([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setTimelineLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reportId]);

  // Poll getReport every 5s while any official response has audit_status === 'pending'
  const hasPendingAudit = Boolean(
    item?.official_responses.some((r) => r.audit_status === 'pending'),
  );

  useEffect(() => {
    if (!reportId || !hasPendingAudit) return;
    let cancelled = false;

    const timer = window.setInterval(() => {
      publicApi
        .getReport(reportId)
        .then((res) => {
          if (!cancelled && res.report) {
            setItem(res.report);
          }
        })
        .catch(() => {
          // Keep current state on transient poll failure
        });
    }, 5000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [reportId, hasPendingAudit]);

  if (notFound || !item) {
    return (
      <div className="eg-container">
        <div
          style={{
            padding: '28px 0',
            borderTop: '1px solid var(--color-border)',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <h1 style={{ fontSize: 20, fontWeight: 700 }}>
            Laporan Tidak Ditemukan atau Belum Terbit
          </h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            {error
              ? `Terjadi kendala saat memuat laporan: ${error}`
              : 'Laporan mungkin masih dalam antrean Verifikator Independen atau antrean Butuh Bukti Tambahan.'}
          </p>
          <div style={{ display: 'flex', gap: 16, fontSize: 13.5, fontWeight: 600 }}>
            <Link to="/">Kembali ke Beranda</Link>
            <Link to="/needs-evidence">Lihat Antrean Butuh Bukti</Link>
          </div>
        </div>
      </div>
    );
  }

  const isSensitive = item.sensitivity_tier === 'sensitive_legal';
  const latestProcedural = item.official_responses.find(
    (r) => r.procedural_status || r.registration_number,
  );

  const regencySlug = item.location.regency_slug || '';
  const kecamatanSlug =
    item.location.kecamatan_slug ||
    (item.location.kecamatan ? normalizeKecamatanSlug(item.location.kecamatan) : '');
  const regencyLabel =
    item.location.regency_display ||
    formatRegencyDisplayName(item.location.regency, item.location.type) ||
    formatRegencyFromSlug(regencySlug);
  const hasRegencyRoute = Boolean(regencySlug && regencySlug !== 'lainnya');

  const primaryCategory = item.categories[0] || 'Lainnya';

  const locationText = [
    item.location.jalan,
    item.location.kecamatan,
    item.location.regency_display ||
      formatRegencyDisplayName(item.location.regency, item.location.type),
    item.location.provinsi,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="eg-container">
      {/* Slim Top Dossier Masthead: Breadcrumb + Inline OSINT 2B Provenance */}
      <div className="eg-dossier-masthead">
        <nav
          aria-label="Breadcrumb"
          style={{
            fontSize: 12.5,
            color: 'var(--color-text-secondary)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Link to="/">Beranda</Link>
          {hasRegencyRoute && (
            <>
              <span>›</span>
              <Link to={`/r/${regencySlug}`}>{regencyLabel}</Link>
              {item.location.kecamatan && kecamatanSlug && (
                <>
                  <span>›</span>
                  <Link to={`/r/${regencySlug}/${kecamatanSlug}`}>{item.location.kecamatan}</Link>
                </>
              )}
            </>
          )}
          <span>›</span>
          <span className="eg-mono" style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>
            {item.report_id}
          </span>
        </nav>

        <div
          className="eg-mono"
          style={{
            display: 'inline-flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            fontSize: 11.5,
            color: 'var(--color-text-secondary)',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              color: 'var(--eg-teal-ink)',
              fontWeight: 600,
            }}
          >
            <ShieldCheck size={13} strokeWidth={1.75} />
            OSINT 2B
          </span>
          <span>·</span>
          <span>{item.osint.images_inspected} frame</span>
          <span>·</span>
          <span>{new Date(item.osint.executed_at).toLocaleDateString('id-ID')}</span>
          <span>·</span>
          <Link to="/audit-log" style={{ fontWeight: 600 }}>
            Audit Log →
          </Link>
        </div>
      </div>

      {/* Continuous 8/4 Hairline Split */}
      <div className="eg-dossier-split">
        {/* Primary Editorial Dossier Column (8fr) */}
        <article className="eg-dossier-primary">
          {/* Category Eyebrow + Incident Date */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                {item.categories.map((cat, idx) => (
                  <Fragment key={cat}>
                    {idx > 0 && <span style={{ color: 'var(--color-border-emphasized)' }}>·</span>}
                    <CategoryPill category={cat} />
                  </Fragment>
                ))}
              </div>
              <span
                className="eg-mono"
                style={{
                  fontSize: 12,
                  color: 'var(--color-text-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Calendar size={13} strokeWidth={1.75} />
                {item.incident_date || '—'}
              </span>
            </div>

            <h1
              style={{
                fontSize: 'clamp(22px, 2.4vw, 28px)',
                fontWeight: 800,
                lineHeight: 1.2,
                letterSpacing: '-0.02em',
              }}
            >
              {item.location.jalan
                ? `${primaryCategory} — ${item.location.jalan}, ${item.location.kecamatan || regencyLabel}`
                : `${primaryCategory} — ${item.location.kecamatan ? `Kecamatan ${item.location.kecamatan}, ` : ''}${regencyLabel}`}
            </h1>

            {/* Flush Top/Bottom 1px Metadata Strip */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 14,
                padding: '9px 0',
                borderTop: '1px solid var(--color-border)',
                borderBottom: '1px solid var(--color-border)',
                fontSize: 12.5,
                color: 'var(--color-text-secondary)',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  color: 'var(--color-text-primary)',
                  fontWeight: 500,
                }}
              >
                <MapPin
                  size={14}
                  strokeWidth={1.75}
                  style={{ color: 'var(--color-text-secondary)' }}
                />
                {locationText || 'Wilayah Pilot'}
              </span>
              <span style={{ color: 'var(--color-border-emphasized)' }}>|</span>
              <PlatformSourceIcon platform={item.primary_source_platform} />
              <span style={{ color: 'var(--color-border-emphasized)' }}>|</span>
              <span
                className="eg-mono"
                style={{ fontSize: 12, color: 'var(--eg-teal-ink)', fontWeight: 600 }}
              >
                Confidence: {item.confidence.toUpperCase()}
              </span>
            </div>
          </div>

          {isSensitive && (
            <DueProcessCard
              proceduralStatus={latestProcedural?.procedural_status}
              registrationNumber={latestProcedural?.registration_number}
              authorityName={latestProcedural?.authority_name || item.authorities[0]?.name}
            />
          )}

          {/* Narrative Prose */}
          <div className="eg-prose" style={{ fontSize: 15.5, lineHeight: 1.68 }}>
            <PIIRedactedText text={item.context} />
          </div>

          {/* Sharp Journalistic Media Gallery (Public: OCR strictly hidden per docs/sitemap.md) */}
          <EvidenceGallery mediaUrls={item.frame_media_urls} showOcr={false} />

          {/* Official Authority Response Timeline (Vertical Spine — Zero Nested Cards) */}
          <section
            style={{
              paddingTop: 22,
              borderTop: '1px solid var(--color-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <h2 style={{ fontSize: 17, fontWeight: 700 }}>
                Linimasa Tindak Lanjut Resmi &amp; Audit AI
              </h2>
              <span className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                {item.official_responses.length} tanggapan tercatat
                {hasPendingAudit ? ' · memperbarui status audit...' : ''}
              </span>
            </div>

            {item.official_responses.length === 0 ? (
              <div
                style={{
                  padding: '12px 16px',
                  borderLeft: '2px solid var(--color-border-emphasized)',
                  background: 'var(--color-background-muted)',
                  fontSize: 13.5,
                  color: 'var(--color-text-secondary)',
                }}
              >
                Belum ada tanggapan resmi dari instansi tertuju. Public SLA Clock sedang berjalan
                aktif.
              </div>
            ) : (
              <div
                style={{
                  borderLeft: '1px solid var(--color-border-emphasized)',
                  paddingLeft: 18,
                  marginLeft: 4,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 22,
                }}
              >
                {item.official_responses.map((resp) => {
                  const authName = resp.authority_name || 'Instansi Terkait';
                  const authSlug = resp.authority_slug || normalizeAuthoritySlug(authName);
                  const nodeColor =
                    resp.audit_status === 'pending'
                      ? 'var(--color-info)'
                      : resp.audit_status === 'failed'
                        ? 'var(--color-error)'
                        : resp.audit_is_substantive
                          ? 'var(--eg-teal-ink)'
                          : 'var(--color-warning)';

                  return (
                    <div
                      key={resp.id}
                      style={{
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      {/* Timeline Node Marker */}
                      <span
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          left: -23,
                          top: 5,
                          width: 9,
                          height: 9,
                          background: nodeColor,
                          border: '2px solid var(--color-background-body)',
                        }}
                      />

                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <Link
                          to={`/scorecard/${authSlug}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontWeight: 700,
                            fontSize: 14,
                          }}
                        >
                          <Building2 size={14} strokeWidth={1.75} />
                          {authName}
                        </Link>
                        <span
                          className="eg-mono"
                          style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}
                        >
                          {new Date(resp.created_at).toLocaleString('id-ID')}
                        </span>
                      </div>

                      <p className="eg-prose" style={{ margin: 0, fontSize: 14.5 }}>
                        {resp.message}
                      </p>

                      <ReactionAuditCallout response={resp} />

                      {(resp.proof_of_action_note || resp.proof_of_action_media_url) && (
                        <div
                          style={{
                            padding: '10px 14px',
                            borderLeft: '3px solid var(--color-success)',
                            background: 'var(--eg-success-tint)',
                            color: 'var(--eg-success-ink)',
                            fontSize: 12.5,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                            <CheckCircle2
                              size={15}
                              strokeWidth={1.75}
                              style={{ flexShrink: 0, marginTop: 1 }}
                            />
                            <div>
                              <strong>Proof-of-Action Terlampir:</strong>{' '}
                              {resp.proof_of_action_note || 'Lampiran bukti tindak lanjut lapangan.'}
                            </div>
                          </div>
                          {resp.proof_of_action_media_url && (
                            <a
                              href={resp.proof_of_action_media_url}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                fontWeight: 600,
                                fontSize: 12,
                              }}
                            >
                              Lihat Media Bukti Aksi
                              <ExternalLink size={12} strokeWidth={1.75} />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Public Audit Timeline (Client-Fetched from /reports/:id/timeline) */}
          {(timelineLoading || timeline.length > 0) && (
            <section
              style={{
                paddingTop: 18,
                borderTop: '1px solid var(--color-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <History size={15} strokeWidth={1.75} style={{ color: 'var(--color-text-secondary)' }} />
                <h2 style={{ fontSize: 15, fontWeight: 700 }}>Riwayat Audit Publik Kasus</h2>
              </div>

              {timelineLoading ? (
                <div className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
                  Memuat riwayat audit...
                </div>
              ) : (
                <div className="eg-ledger-list">
                  {timeline.map((ev) => (
                    <div
                      key={ev.id}
                      className="eg-ledger-row"
                      style={{
                        padding: '8px 0',
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        gap: 8,
                        fontSize: 12.5,
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span className="eg-mono" style={{ fontSize: 11, fontWeight: 700 }}>
                            {ev.action}
                          </span>
                          <span style={{ color: 'var(--color-text-secondary)' }}>
                            {ev.actor_label}
                          </span>
                        </div>
                        <div style={{ color: 'var(--color-text-secondary)' }}>{ev.reason}</div>
                      </div>
                      <span
                        className="eg-mono"
                        style={{ fontSize: 11, color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}
                      >
                        {new Date(ev.occurred_at).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </article>

        {/* Sticky Accountability Ledger Rail (4fr — Zero Cards, 1px Horizontal Dividers) */}
        <aside className="eg-dossier-rail">
          <div style={{ position: 'sticky', top: 78, display: 'flex', flexDirection: 'column' }}>
            {/* 1. Public SLA Clock */}
            <div className="eg-rail-section">
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--color-text-secondary)',
                }}
              >
                Public SLA Clock
              </div>
              <PublicSLAClock status={item.sla_status} deadlineIso={item.sla_deadline_at} />
            </div>

            {/* 2. Priority Score Meter */}
            <div className="eg-rail-section">
              <PriorityScoreMeter
                score={item.priority_score}
                breakdown={{
                  urgency_impact: item.urgency_impact,
                  evidence_completeness: item.evidence_completeness,
                }}
              />
            </div>

            {/* 3. Assigned Authorities (Flush Hairline Rows — Zero Rounded Boxes) */}
            <div className="eg-rail-section">
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--color-text-secondary)',
                }}
              >
                Instansi Tertuju ({item.authorities.length})
              </div>
              <div className="eg-ledger-list">
                {item.authorities.map((auth) => {
                  const slug = auth.slug || normalizeAuthoritySlug(auth.name);
                  return (
                    <Link
                      key={auth.id || auth.name}
                      to={`/scorecard/${slug}`}
                      className="eg-ledger-row"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '9px 0',
                        color: 'var(--color-text-primary)',
                        textDecoration: 'none',
                        fontSize: 13,
                      }}
                    >
                      <span style={{ fontWeight: 600, lineHeight: 1.35 }}>{auth.name}</span>
                      <span
                        className="eg-mono"
                        style={{
                          fontSize: 10.5,
                          fontWeight: 600,
                          textTransform: 'uppercase',
                          letterSpacing: '0.03em',
                          color:
                            auth.responsibility_score === 'high'
                              ? 'var(--color-text-accent)'
                              : 'var(--color-text-muted)',
                          flexShrink: 0,
                        }}
                      >
                        {auth.responsibility_score === 'high' ? 'Utama' : 'Pendukung'}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>

            {/* 4. Structured Citizen Participation (100% Equal-Width Rectangular Buttons) */}
            <div className="eg-rail-section">
              <ModeratedEvidenceBar reportId={item.report_id} slaStatus={item.sla_status} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
