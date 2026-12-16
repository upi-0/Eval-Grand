import { BrowserRouter, Route, Routes } from 'react-router';
import { Theme } from '@astryxdesign/core/theme';
import { defaultThemeSlug, themes } from './astryx-themes';
import {
  OpdShell,
  PublicShell,
  RequireRole,
  VerifierShell,
} from './components/layout/AppShells';
import { ForbiddenPage, LoginPage, LogoutPage, NotFoundPage } from './pages/auth/AuthPages';
import { OpdCaseDossierPage, OpdInboxPage, OpdSlaPage } from './pages/opd/OpdPages';
import { AuditLogPage } from './pages/public/AuditLogPage';
import { CitizenActionPage } from './pages/public/CitizenActionPages';
import { KecamatanFeedPage } from './pages/public/KecamatanFeedPage';
import { LandingPage } from './pages/public/LandingPage';
import { NeedsEvidencePage } from './pages/public/NeedsEvidencePage';
import { RegencyHubPage } from './pages/public/RegencyHubPage';
import { ReportThreadPage } from './pages/public/ReportThreadPage';
import { AuthorityProfilePage, ScorecardPage } from './pages/public/ScorecardPages';
import {
  VerifierContributionsPage,
  VerifierQueuePage,
  VerifierReviewPage,
} from './pages/verifier/VerifierPages';
import { CoreProvider, useCore } from './store/coreStore';

export function AppRoutes() {
  return (
    <Routes>
      {/* Zone 1: Public Accountability View */}
      <Route element={<PublicShell />}>
        <Route path="/" element={<LandingPage />} />

        {/* Regency-scoped static sub-paths MUST be registered before :kecamatan_name */}
        <Route path="/r/:regency" element={<RegencyHubPage />} />
        <Route path="/r/:regency/needs-evidence" element={<NeedsEvidencePage />} />
        <Route path="/r/:regency/scorecard" element={<ScorecardPage />} />
        <Route path="/r/:regency/audit-log" element={<AuditLogPage />} />
        <Route path="/r/:regency/:kecamatan_name" element={<KecamatanFeedPage />} />

        {/* Global Public Hubs */}
        <Route path="/needs-evidence" element={<NeedsEvidencePage />} />
        <Route
          path="/needs-evidence/:item_id/contribute"
          element={<CitizenActionPage mode="needs_evidence_contribute" />}
        />
        <Route path="/scorecard" element={<ScorecardPage />} />
        <Route path="/scorecard/:authority_slug" element={<AuthorityProfilePage />} />
        <Route path="/audit-log" element={<AuditLogPage />} />

        {/* Canonical Report Thread & Structured Citizen Actions */}
        <Route path="/reports/:report_id" element={<ReportThreadPage />} />
        <Route path="/reports/:report_id/evidence" element={<CitizenActionPage mode="evidence" />} />
        <Route path="/reports/:report_id/dispute" element={<CitizenActionPage mode="dispute" />} />

        <Route path="/403" element={<ForbiddenPage />} />
        <Route path="/404" element={<NotFoundPage />} />
      </Route>

      {/* Zone 2: Internal Pemda / OPD Workspace */}
      <Route
        path="/opd"
        element={
          <RequireRole allowed={['OPD_RESPONDER']}>
            <OpdShell />
          </RequireRole>
        }
      >
        <Route index element={<OpdInboxPage />} />
        <Route path="cases/:report_id" element={<OpdCaseDossierPage />} />
        <Route path="sla" element={<OpdSlaPage />} />
      </Route>

      {/* Zone 3: Independent Verifier Console */}
      <Route
        path="/verifier"
        element={
          <RequireRole allowed={['VERIFIER']}>
            <VerifierShell />
          </RequireRole>
        }
      >
        <Route index element={<VerifierQueuePage />} />
        <Route path="review/:report_id" element={<VerifierReviewPage />} />
        <Route path="contributions" element={<VerifierContributionsPage />} />
        <Route path="audit" element={<AuditLogPage includeInternal />} />
      </Route>

      {/* Zone 4: Auth & Utility */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/logout" element={<LogoutPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function ThemedApp() {
  const { state } = useCore();
  return (
    <Theme theme={themes[defaultThemeSlug]} mode={state.appearance}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </Theme>
  );
}

export default function App() {
  return (
    <CoreProvider>
      <ThemedApp />
    </CoreProvider>
  );
}
