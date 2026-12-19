'use client';
import type { ListResponse } from '@/lib/api';
import type { SelectOption } from '@/ui';
import { useResource } from './useResource';
import { CONSOLE_API, type Industry } from './types';

/** Every industry, A–Z, as Select options (value = id). */
export function useIndustryOptions(): { options: SelectOption[]; loading: boolean } {
  const r = useResource<ListResponse<Industry>>(`${CONSOLE_API}/industries?page_size=500&sort=name&dir=asc`);
  return { options: (r.data?.items ?? []).map((i) => ({ value: String(i.id), label: i.name })), loading: !r.data };
}
