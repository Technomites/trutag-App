'use client';
/** X_ProductEdit (edit an existing product). `?dup=1` focuses SKU after Duplicate. */
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { api, isApiError, type ApiError } from '@/lib/api';
import { ButtonLink, EmptyState, ErrorState, PageHeader, Spinner } from '@/ui';
import { usePageTitle } from '@/lib/usePageTitle';
import { RequirePermission } from '@/ui/shells/DashboardShell';
import { ProductForm } from '../../_data/products-form';
import { unwrapItem, type Product } from '../../_data/signal-types';
import s from '../../_data/signal.module.css';

export default function ProductPage() {
  return (
    <RequirePermission module="products">
      <Suspense fallback={<Loading />}>
        <ProductLoader />
      </Suspense>
    </RequirePermission>
  );
}

function Loading() {
  return <div className={s.page} aria-busy="true"><Spinner size="lg" label="Loading product" /></div>;
}

function ProductLoader() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const id = params?.id;
  const [product, setProduct] = useState<Product | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setProduct(null);
    try { setProduct(unwrapItem<Product>(await api(`/api/products/${encodeURIComponent(String(id))}`))); }
    catch (e) { setError(e as ApiError); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  usePageTitle(product?.name);

  if (error) {
    if (isApiError(error) && error.status === 404) {
      return (
        <div className={s.page}>
          <PageHeader back={{ href: '/dashboard/products', label: 'Products' }} title="Product not found" />
          <section className="card">
            <EmptyState title="We couldn’t find that product" icon="search" action={<ButtonLink href="/dashboard/products" variant="primary">Back to products</ButtonLink>}>
              It may have been deleted, or the link is wrong.
            </EmptyState>
          </section>
        </div>
      );
    }
    return (
      <div className={s.page}>
        <PageHeader back={{ href: '/dashboard/products', label: 'Products' }} title="Product" />
        <ErrorState title="We couldn’t load this product." onRetry={() => void load()}>{error.message}</ErrorState>
      </div>
    );
  }
  if (!product) return <Loading />;
  return <ProductForm key={product.id} product={product} focusSku={search?.get('dup') === '1'} />;
}
