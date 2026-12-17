import { RequireRole, VerifierShell } from '../components/layout/AppShells';

export default function VerifierLayoutRoute() {
  return (
    <RequireRole allowed={['VERIFIER']}>
      <VerifierShell />
    </RequireRole>
  );
}
