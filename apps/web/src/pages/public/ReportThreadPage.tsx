import { Fragment } from 'react';
import { Link, useParams } from 'react-router';
import { Building2, Calendar, CheckCircle2, ExternalLink, MapPin, ShieldCheck } from 'lucide-react';
import { CategoryPill } from '../../components/civic/CategoryPill';
import { DueProcessCard } from '../../components/civic/DueProcessCard';
import { EvidenceGallery } from '../../components/civic/EvidenceGallery';
import { ModeratedEvidenceBar } from '../../components/civic/ModeratedEvidenceBar';
import { PIIRedactedText } from '../../components/civic/PIIRedactedText';
import { PriorityScoreMeter } from '../../components/civic/PriorityScoreMeter';
import { PublicSLAClock } from '../../components/civic/PublicSLAClock';
import { ReactionAuditCallout } from '../../components/civic/ReactionAuditCallout';
import { formatRegencyDisplayName, formatRegencyFromSlug, normalizeAuthoritySlug } from '../../lib/slugs';
import { projectPublicCase } from '../../lib/visibility';
import { useCore } from '../../store/coreStore';

export function ReportThreadPage() {
  const { report_id } = useParams();
  const { state } = useCore();

  const record = state.cases.find((c) => c.report_id === report_id);
  if (!record || record.payload.validations.second.publishing_decision !== 'auto_publish') {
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
          <h1 style={{ fontSize: 20, fontWeight: 700 }}>Laporan Tidak Ditemukan atau Belum Terbit</h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            Laporan mungkin masih dalam antrean Verifikator Independen atau antrean Butuh Bukti Tambahan.
          </p>
          <div style={{ display: 'flex', gap: 16, fontSize: 13.5, fontWeight: 600 }}>
            <Link to="/">Kembali ke Beranda</Link>
            <Link to="/needs-evidence">Lihat Antrean Butuh Bukti</Link>
          </div>
        </div>
      </div>
    );
  }

  const item = projectPublicCase(record);
  const isSensitive = item.sensitivity_tier === 'sensitive_legal';
  const latestProcedural = item.official_responses.find((r) => r.procedural_status || r.registration_number);

  const regencyLabel =
    formatRegencyDisplayName(item.location.regency, item.location.type) ||
    formatRegencyFromSlug(item.regency_slug);
  const hasRegencyRoute = Boolean(item.regency_slug && item.regency_slug !== 'lainnya');

  const locationText = [
    item.location.jalan,
    item.location.kecamatan,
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
              <Link to={`/r/${item.regency_slug}`}>{regencyLabel}</Link>
              {item.location.kecamatan && (
                <>
                  <span>›</span>
                  <Link to={`/r/${item.regency_slug}/${item.kecamatan_slug}`}>{item.location.kecamatan}</Link>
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
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--eg-teal-ink)', fontWeight: 600 }}>
            <ShieldCheck size={13} strokeWidth={1.75} />
            OSINT 2B
          </span>
          <span>·</span>
          <span>{item.osint_stamp.images_inspected} frame</span>
          <span>·</span>
          <span>{new Date(item.osint_stamp.executed_at).toLocaleDateString('id-ID')}</span>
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
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                {item.category.map((cat, idx) => (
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
                {item.date}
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
                ? `${item.category[0]} — ${item.location.jalan}, ${item.location.kecamatan || regencyLabel}`
                : `${item.category[0]} — ${item.location.kecamatan ? `Kecamatan ${item.location.kecamatan}, ` : ''}${regencyLabel}`}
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
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--color-text-primary)', fontWeight: 500 }}>
                <MapPin size={14} strokeWidth={1.75} style={{ color: 'var(--color-text-secondary)' }} />
                {locationText}
              </span>
              <span style={{ color: 'var(--color-border-emphasized)' }}>|</span>
              <span className="eg-mono" style={{ fontSize: 12 }}>
                Intake: {item.source_platform}
              </span>
              <span style={{ color: 'var(--color-border-emphasized)' }}>|</span>
              <span className="eg-mono" style={{ fontSize: 12, color: 'var(--eg-teal-ink)', fontWeight: 600 }}>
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

          {/* Inline Typographic OSINT Corroboration Row (zero pill boxes) */}
          {item.sources.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'baseline',
                gap: '6px 10px',
                paddingTop: 12,
                borderTop: '1px solid var(--color-border)',
                fontSize: 12.5,
              }}
            >
              <span style={{ fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                Sumber Koroborasi OSINT:
              </span>
              {item.sources.map((src, idx) => (
                <Fragment key={src}>
                  {idx > 0 && <span style={{ color: 'var(--color-border-emphasized)' }}>·</span>}
                  <span
                    className="eg-mono"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 12,
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    {src}
                    <ExternalLink size={11} strokeWidth={1.75} style={{ color: 'var(--color-text-muted)' }} />
                  </span>
                </Fragment>
              ))}
            </div>
          )}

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
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
              <h2 style={{ fontSize: 17, fontWeight: 700 }}>Linimasa Tindak Lanjut Resmi &amp; Audit AI</h2>
              <span className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                {item.official_responses.length} tanggapan tercatat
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
                Belum ada tanggapan resmi dari instansi tertuju. Public SLA Clock sedang berjalan aktif.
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
                {item.official_responses.map((resp) => (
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
                        background: resp.audit.is_substantive ? 'var(--eg-teal-ink)' : 'var(--color-warning)',
                        border: '2px solid var(--color-background-body)',
                      }}
                    />

                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                      <Link
                        to={`/scorecard/${resp.authority_slug}`}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 14 }}
                      >
                        <Building2 size={14} strokeWidth={1.75} />
                        {resp.authority_name}
                      </Link>
                      <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                        {new Date(resp.created_at).toLocaleString('id-ID')}
                      </span>
                    </div>

                    <p className="eg-prose" style={{ margin: 0, fontSize: 14.5 }}>
                      {resp.message}
                    </p>

                    <ReactionAuditCallout audit={resp.audit} />

                    {resp.proof_of_action_note && (
                      <div
                        style={{
                          padding: '10px 14px',
                          borderLeft: '3px solid var(--color-success)',
                          background: 'var(--eg-success-tint)',
                          color: 'var(--eg-success-ink)',
                          fontSize: 12.5,
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 8,
                        }}
                      >
                        <CheckCircle2 size={15} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: 1 }} />
                        <div>
                          <strong>Proof-of-Action Terlampir:</strong> {resp.proof_of_action_note}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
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
              <PriorityScoreMeter score={item.priority_score} breakdown={item.priority_breakdown} />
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
                  const slug = normalizeAuthoritySlug(auth.name);
                  return (
                    <Link
                      key={auth.name}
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
                          color: auth.score === 'high' ? 'var(--color-text-accent)' : 'var(--color-text-muted)',
                          flexShrink: 0,
                        }}
                      >
                        {auth.score === 'high' ? 'Utama' : 'Pendukung'}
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
