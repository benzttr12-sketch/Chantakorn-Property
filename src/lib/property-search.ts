import type { PropertyFilters, PropertyType } from '@/lib/types';

// Quick filters and the map mix district and subdistrict names.
export const HAT_YAI_AREAS = ['ควนลัง', 'คลองแห', 'บ้านพรุ'];

export function locationFilters(location: string) {
  return HAT_YAI_AREAS.includes(location)
    ? { district: '', subdistrict: location }
    : { district: location, subdistrict: '' };
}

export function filtersFromQuery(query: string): PropertyFilters {
  const params = new URLSearchParams(query);
  const types: PropertyType[] = ['house', 'land', 'condo', 'commercial', 'investment', 'consignment'];
  const numeric = (key: string) => {
    const raw = params.get(key);
    if (!raw || !raw.trim()) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  };
  const type = params.get('type') as PropertyType;
  const status = params.get('status');
  const sort = params.get('sortBy');
  const location = params.get('subdistrict') || params.get('district') || params.get('location') || '';
  return {
    type: types.includes(type) ? type : 'all',
    status: status === 'sale' || status === 'rent' ? status : 'all',
    ...locationFilters(location),
    minPrice: numeric('minPrice'), maxPrice: numeric('maxPrice'),
    bedrooms: numeric('bedrooms') ?? 'any', bathrooms: numeric('bathrooms') ?? 'any',
    searchQuery: params.get('searchQuery') || params.get('q') || '',
    hasVideo: params.get('hasVideo') === 'true',
    features: [...new Set(params.getAll('feature').filter(Boolean))].slice(0, 10),
    sortBy: sort === 'price_asc' || sort === 'price_desc' || sort === 'popular' ? sort : 'newest',
  };
}

// Keep unrelated query parameters (for example campaign tags) on shared links.
export function filtersToQuery(filters: PropertyFilters, current = '') {
  const params = new URLSearchParams(current);
  for (const alias of ['location', 'q', 'feature']) params.delete(alias);
  for (const key of ['status', 'type', 'district', 'subdistrict', 'minPrice', 'maxPrice',
    'bedrooms', 'bathrooms', 'searchQuery', 'hasVideo', 'sortBy'] as const) {
    const value = filters[key];
    params.delete(key);
    if (value === undefined || value === false || value === '') continue;
    if ((key === 'status' || key === 'type') && value === 'all') continue;
    if ((key === 'bedrooms' || key === 'bathrooms') && value === 'any') continue;
    if (key === 'sortBy' && value === 'newest') continue;
    params.set(key, String(value));
  }
  for (const feature of filters.features || []) params.append('feature', feature);
  return params.toString();
}

export function budgetLabel({ minPrice, maxPrice, status }: PropertyFilters) {
  const suffix = status === 'rent' ? 'บาท/เดือน' : 'บาท';
  const price = (value: number) => value.toLocaleString('th-TH', { maximumFractionDigits: 2 });
  if (minPrice !== undefined && maxPrice !== undefined) return `${price(minPrice)}–${price(maxPrice)} ${suffix}`;
  if (maxPrice !== undefined) return `ไม่เกิน ${price(maxPrice)} ${suffix}`;
  if (minPrice !== undefined) return `เริ่มที่ ${price(minPrice)} ${suffix}`;
  return '';
}
