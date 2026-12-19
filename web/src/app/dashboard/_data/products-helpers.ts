import type { Product } from './signal-types';

/** Body of the "can't be deleted" dialog (copy from the prototype). */
export function cantDeleteText(p: Pick<Product, 'tags' | 'batches'>): string {
  const what = p.tags
    ? `${p.tags} ${p.tags === 1 ? 'tag points' : 'tags point'}`
    : `${p.batches} ${p.batches === 1 ? 'batch points' : 'batches point'}`;
  return `${what} to this product. Customers who tap ${p.tags ? 'them' : 'its tags'} would see an error, so a product with tags or batches stays. Delete its empty batches first, or keep the product.`;
}
