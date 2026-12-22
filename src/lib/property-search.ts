import type { PropertyFilters, PropertyType } from './types';

const subdistricts = new Set(['ควนลัง', 'คลองแห', 'บ้านพรุ', 'คอหงส์']);
const types: PropertyType[] = ['house', 'land', 'condo', 'commercial', 'investment', 'consignment'];

// Older links also used "district" for neighbourhoods and landmarks.
export function locationFilters(location: string) {
  const name = location.trim();
  if (subdistricts.has(name)) return { district: 'หาดใหญ่', subdistrict: name };
  return { district: name, subdistrict: '' };
}

export function filtersFromQuery(query: string): PropertyFilters {
  const params = new URLSearchParams(query);
  const numeric = (key: string) => {
    const raw = params.get(key);
    if (!raw?.trim()) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  };
  const type = params.get('type') as PropertyType;
  const status = params.get('status');
  const sort = params.get('sortBy');
  const location = (params.get('district') || params.get('location') || '').trim();
  const landmark = location === 'สนามบิน' || location === 'ม.อ.' ? location : '';
  const area = locationFilters(landmark ? '' : location);
  return {
    type: types.includes(type) ? type : 'all',
    status: status === 'sale' || status === 'rent' ? status : 'all',
    district: area.district,
    subdistrict: params.get('subdistrict')?.trim() || area.subdistrict,
    minPrice: numeric('minPrice'), maxPrice: numeric('maxPrice'),
    bedrooms: numeric('bedrooms') ?? 'any', bathrooms: numeric('bathrooms') ?? 'any',
    searchQuery: params.get('searchQuery') || params.get('q') || landmark,
    hasVideo: params.get('hasVideo') === 'true',
    features: params.getAll('feature').filter(Boolean),
    sortBy: sort === 'price_asc' || sort === 'price_desc' || sort === 'popular' ? sort : 'newest',
  };
}

export function searchLink(filters: PropertyFilters, view?: 'grid' | 'split' | 'map', current = '') {
  const params = new URLSearchParams(current);
  for (const key of ['q', 'location', 'view', 'feature', 'sortBy', 'hasVideo']) params.delete(key);
  for (const key of ['status', 'type', 'district', 'subdistrict', 'minPrice', 'maxPrice', 'bedrooms', 'bathrooms', 'searchQuery'] as const) {
    params.delete(key);
    const value = filters[key];
    if (value !== undefined && value !== '' && value !== 'all' && value !== 'any') {
      params.set(key, String(value));
    }
  }
  if (filters.hasVideo) params.set('hasVideo', 'true');
  for (const feature of filters.features ?? []) params.append('feature', feature);
  if (filters.sortBy && filters.sortBy !== 'newest') params.set('sortBy', filters.sortBy);
  if (view && view !== 'split') params.set('view', view);
  return params.size ? '/properties?' + params.toString() : '/properties';
}

export function priceError({ minPrice, maxPrice }: PropertyFilters) {
  if ([minPrice, maxPrice].some(price => price !== undefined && !/^\d{1,13}(?:\.\d{1,2})?$/.test(String(price)))) {
    return 'กรุณากรอกราคาเป็นจำนวนบวกหรือศูนย์ โดยใช้ทศนิยมไม่เกิน 2 ตำแหน่ง';
  }
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    return 'ราคาต่ำสุดต้องไม่เกินราคาสูงสุด';
  }
  return '';
}

export function priceLabel({ minPrice, maxPrice, status }: PropertyFilters) {
  const min = minPrice?.toLocaleString('th-TH');
  const max = maxPrice?.toLocaleString('th-TH');
  const unit = status === 'rent' ? ' บาท/เดือน' : ' บาท';
  if (min && max) return min + ' – ' + max + unit;
  if (max) return 'ไม่เกิน ' + max + unit;
  if (min) return 'ตั้งแต่ ' + min + unit;
  return '';
}
