'use client';

import AuthGate from '@/components/auth/AuthGate';
import AdminConsole from '@/components/admin/console/AdminConsole';

/** /admin — signed-in only; the server decides whether this account may use it. */
export default function AdminPage() {
  return (
    <AuthGate>
      <AdminConsole />
    </AuthGate>
  );
}
