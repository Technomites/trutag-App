'use client';
import { useParams } from 'next/navigation';
import { RequirePermission } from '@/ui/shells/DashboardShell';
import { RoleEditor } from '../../../_admin/RoleEditor';

export default function RolePage() {
  const params = useParams<{ id: string }>();
  return (
    <RequirePermission module="roles">
      <RoleEditor key={params?.id} id={String(params?.id ?? '')} />
    </RequirePermission>
  );
}
