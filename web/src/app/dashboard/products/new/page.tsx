'use client';
/** X_ProductEdit (create). */
import { RequirePermission } from '@/ui/shells/DashboardShell';
import { ProductForm } from '../../_data/products-form';

export default function NewProductPage() {
  return (
    <RequirePermission module="products" action="create">
      <ProductForm product={null} />
    </RequirePermission>
  );
}
