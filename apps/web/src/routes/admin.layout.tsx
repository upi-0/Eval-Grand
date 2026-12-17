import { AdminShell, RequireRole } from '../components/layout/AppShells';

export default function AdminLayoutRoute() {
  return (
    <RequireRole allowed={['ADMIN']}>
      <AdminShell />
    </RequireRole>
  );
}
