const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { filtersFromQuery, locationFilters, searchLink, priceError, priceLabel } = load()('lib/property-search.ts');

test('buy map and advanced rental links preserve selected values including exact monthly budgets', () => {
  const sale = { type: 'land', status: 'sale', district: 'คลองหอยโข่ง', maxPrice: 8500000 };
  const rent = { type: 'condo', status: 'rent', district: 'หาดใหญ่', maxPrice: 10000, bedrooms: 2 };
  for (const filters of [sale, rent]) {
    const link = new URL(searchLink(filters, filters === sale ? 'map' : undefined), 'https://example.test');
    assert.equal(link.pathname, '/properties');
    assert.equal(link.searchParams.get('view'), filters === sale ? 'map' : null);
    const parsed = filtersFromQuery(link.search);
    for (const [key, value] of Object.entries(filters)) assert.equal(parsed[key], value);
  }
  assert.equal(priceLabel(rent), 'ไม่เกิน 10,000 บาท/เดือน');
  assert.equal(priceLabel(sale), 'ไม่เกิน 8,500,000 บาท');
  assert.equal(priceLabel({ maxPrice: 0 }), 'ไม่เกิน 0 บาท');
  assert.equal(priceLabel({}), '');
});

test('Hat Yai neighbourhoods and landmarks never become nonexistent districts', () => {
  for (const name of ['ควนลัง', 'คลองแห', 'บ้านพรุ', 'คอหงส์']) {
    const filters = filtersFromQuery('district=' + encodeURIComponent(name));
    assert.equal(filters.district, 'หาดใหญ่');
    assert.equal(filters.subdistrict, name);
    const link = searchLink(locationFilters(name));
    assert.equal(filtersFromQuery(link.split('?')[1]).subdistrict, name);
  }
  for (const name of ['สนามบิน', 'ม.อ.']) {
    const filters = filtersFromQuery('location=' + encodeURIComponent(name));
    assert.equal(filters.district, '');
    assert.equal(filters.searchQuery, name);
  }
  assert.equal(locationFilters('สะเดา').subdistrict, '');
  assert.equal(locationFilters('').district, '');
  assert.equal(filtersFromQuery('district=นาทวี').district, 'นาทวี');
});

test('invalid ranges fail before sending a request and clearing the budget restores normal search', () => {
  assert.match(priceError({ minPrice: 20000, maxPrice: 10000 }), /ราคาต่ำสุด/);
  for (const maxPrice of [-1, NaN, 0.001, 1e13]) assert.ok(priceError({ maxPrice }));
  assert.equal(priceError({ minPrice: 10000, maxPrice: 10000 }), '');
  assert.equal(priceError({}), '');
});

test('malformed stored comparison lists cannot break the property pages', () => {
  let raw;
  const store = load({ '@/lib/store/properties-store': {} }, {
    window: {}, localStorage: { getItem: () => raw },
  })('lib/store/compare-store.ts');
  for (const value of ['null', '{}', 'false', '{']) {
    raw = value;
    assert.equal(store.getCompareIds().length, 0);
  }
  raw = JSON.stringify(['x', 'x', 19, null, ' ', 'y', 'z', 'w', 'extra']);
  assert.deepEqual(Array.from(store.getCompareIds()), ['x', 'y', 'z', 'w']);
});

test('list and map URLs retain advanced filters, remove stale fields and preserve unrelated links', () => {
  const initial = 'view=map&q=old&location=old&minPrice=200&feature=old&utm_source=line';
  const filters = { ...filtersFromQuery(''), ...locationFilters('บ้านพรุ'), features: ['ที่จอดรถ', 'สวน'], hasVideo: true, sortBy: 'price_desc' };
  const url = new URL(searchLink(filters, 'grid', initial), 'https://example.test');
  assert.equal(url.searchParams.get('view'), 'grid');
  assert.equal(url.searchParams.get('utm_source'), 'line');
  for (const key of ['location', 'q', 'minPrice']) assert.equal(url.searchParams.has(key), false);
  const restored = filtersFromQuery(url.search);
  assert.deepEqual(Array.from(restored.features), filters.features);
  assert.equal(restored.hasVideo, true);
  assert.equal(restored.sortBy, filters.sortBy);
  assert.equal(restored.subdistrict, 'บ้านพรุ');
  assert.equal(searchLink(filtersFromQuery(''), 'split', url.search), '/properties?utm_source=line');
  assert.equal(searchLink({}, 'split', 'view=map'), '/properties');
});
