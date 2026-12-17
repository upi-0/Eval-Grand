import { OpdShell, RequireRole } from '../components/layout/AppShells';

export default function OpdLayoutRoute() {
  return (
    <RequireRole allowed={['OPD_RESPONDER']}>
      <OpdShell />
    </RequireRole>
  );
}
