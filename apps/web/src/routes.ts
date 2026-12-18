import { index, layout, route, type RouteConfig } from '@react-router/dev/routes';

export default [
  // Zone 1: Public Accountability View
  layout('routes/public.layout.tsx', [
    index('routes/public.landing.tsx'),

    // Regency-scoped static sub-paths MUST be registered before :kecamatan_name
    route('r/:regency', 'routes/public.regency.tsx'),
    route('r/:regency/needs-evidence', 'routes/public.regency-needs-evidence.tsx'),
    route('r/:regency/scorecard', 'routes/public.regency-scorecard.tsx'),
    route('r/:regency/audit-log', 'routes/public.regency-audit-log.tsx'),
    route('r/:regency/:kecamatan_name', 'routes/public.kecamatan.tsx'),

    // Global Public Hubs
    route('needs-evidence', 'routes/public.needs-evidence.tsx'),
    route('needs-evidence/:item_id/contribute', 'routes/public.needs-evidence-contribute.tsx'),
    route('scorecard', 'routes/public.scorecard.tsx'),
    route('scorecard/:authority_slug', 'routes/public.scorecard-authority.tsx'),
    route('audit-log', 'routes/public.audit-log.tsx'),

    // Canonical Report Thread & Structured Citizen Actions
    route('reports/:report_id', 'routes/public.report-thread.tsx'),
    route('reports/:report_id/evidence', 'routes/public.report-evidence.tsx'),
    route('reports/:report_id/dispute', 'routes/public.report-dispute.tsx'),

    // Utility error pages inside PublicShell
    route('403', 'routes/auth.forbidden.tsx'),
    route('404', 'routes/auth.not-found.tsx'),
  ]),

  // Zone 2: Internal Pemda / OPD Workspace
  route('opd', 'routes/opd.layout.tsx', [
    index('routes/opd.inbox.tsx'),
    route('cases/:report_id', 'routes/opd.case-dossier.tsx'),
    route('sla', 'routes/opd.sla.tsx'),
  ]),

  // Zone 3: Independent Verifier Console
  route('verifier', 'routes/verifier.layout.tsx', [
    index('routes/verifier.queue.tsx'),
    route('review/:report_id', 'routes/verifier.review.tsx'),
    route('contributions', 'routes/verifier.contributions.tsx'),
    route('audit', 'routes/verifier.audit.tsx'),
  ]),

  // Zone 4: System Admin Console
  route('admin', 'routes/admin.layout.tsx', [
    index('routes/admin.authorities.tsx'),
    route('crawler', 'routes/admin.crawler.tsx'),
    route('audit', 'routes/admin.audit.tsx'),
  ]),

  // Zone 5: Auth & Catch-all Utility
  route('login', 'routes/auth.login.tsx'),
  route('logout', 'routes/auth.logout.tsx'),
  route('*', 'routes/auth.catchall.tsx'),
] satisfies RouteConfig;
