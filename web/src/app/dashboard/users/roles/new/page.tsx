'use client';
import { RequirePermission } from '@/ui/shells/DashboardShell';
import { RoleEditor } from '../../../_admin/RoleEditor';

export default function NewRolePage() {
  return (
    <RequirePermission module="roles" action="create">
      <RoleEditor />
    </RequirePermission>
  );
}
