const test = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./load-ts.cjs');
const { filtersFromQuery, filtersToQuery, locationFilters, budgetLabel } = loader()('lib/property-search.ts');

test('search links restore selected filters and resetting removes old and legacy criteria only', () => {
  const source = 'utm_source=line&location=ควนลัง&q=ที่ดิน&type=land&status=sale&maxPrice=2000000';
  const filters = filtersFromQuery(source);
  assert.equal(filters.subdistrict, 'ควนลัง');
  assert.equal(filters.district, '');
  assert.equal(filters.searchQuery, 'ที่ดิน');
  const updated = { ...filters, ...locationFilters('บ้านพรุ'), sortBy: 'price_asc',
    features: ['ที่จอดรถ', 'ติดถนนใหญ่'], bathrooms: 2, bedrooms: 1, hasVideo: true };
  const query = filtersToQuery(updated, source);
  const parsed = filtersFromQuery(query);
  assert.equal(JSON.stringify(parsed), JSON.stringify(updated));
  assert.equal(filtersToQuery(filtersFromQuery(''), query), 'utm_source=line');
  assert.equal(filtersToQuery(filtersFromQuery(''), source), 'utm_source=line');
  assert.equal(filtersFromQuery('type=bad&maxPrice=-5').maxPrice, undefined);
});

test('area pills distinguish subdistricts and keep the budget readable for rentals', () => {
  for (const area of ['คลองแห', 'ควนลัง', 'บ้านพรุ']) {
    const params = new URLSearchParams(filtersToQuery(locationFilters(area)));
    assert.equal(params.get('subdistrict'), area);
    assert.equal(params.has('district'), false);
  }
  assert.equal(locationFilters('หาดใหญ่').district, 'หาดใหญ่');
  assert.equal(locationFilters('หาดใหญ่').subdistrict, '');
  assert.equal(budgetLabel({ status: 'rent', maxPrice: 10000 }), 'ไม่เกิน 10,000 บาท/เดือน');
  assert.equal(budgetLabel({ minPrice: 0, maxPrice: 2000000 }), '0–2,000,000 บาท');
  assert.equal(budgetLabel({}), '');
});

function preview(fetch, stage = 'preview') {
  const env = { VERCEL_ENV: stage, NEXT_PUBLIC_PREVIEW_CATALOG: stage === 'preview' ? 'true' : 'false',
    NEXT_PUBLIC_CLOUDFLARE_API_ORIGIN: 'https://catalog.example' };
  return loader({ '@/lib/firestore-rest': {}, '@/lib/firebase/client': {} }, { process: { env }, fetch });
}

test('preview pagination uses the same site and forwards only public filters to the fixed catalog', async () => {
  const calls = [];
  const load = preview(async (url, options) => {
    calls.push({ url, options });
    if (url.startsWith('/api/')) return load('app/api/preview-catalog/route.ts').GET(new Request('https://branch.example' + url + '&admin=true', {
      headers: { cookie: 'client=example', authorization: 'Bearer example' },
    }));
    return Response.json({ data: [
      { id: 'listed', published: true, title: 'ที่ดิน', internal_notes: 'omit' },
      { id: 'draft', published: false },
      { id: 'deleted', published: true, deleted_at: '2026-12-01' },
    ], next_cursor: 'next' });
  });
  const { cloudflarePropertyPage } = load('lib/cloudflare-properties.ts');
  const page = await cloudflarePropertyPage({ ...locationFilters('คลองแห'), maxPrice: 2000000, type: 'land' }, 'previous');
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /^\/api\/preview-catalog\?/);
  const upstream = new URL(calls[1].url);
  assert.equal(upstream.origin + upstream.pathname, 'https://catalog.example/v1/properties');
  assert.equal(upstream.searchParams.get('subdistrict'), 'คลองแห');
  assert.equal(upstream.searchParams.get('maxPrice'), '2000000');
  assert.equal(upstream.searchParams.get('cursor'), 'previous');
  assert.equal(upstream.searchParams.has('admin'), false);
  assert.equal(calls[1].options.credentials, 'omit');
  assert.equal(calls[1].options.headers, undefined);
  assert.equal(page.data.length, 1);
  assert.equal(page.data[0].id, 'listed');
  assert.equal(page.data[0].internal_notes, undefined);
  assert.equal(page.nextCursor, 'next');
});

test('preview rejects malformed pages without claiming zero matches and is disabled in production', async () => {
  const req = new Request('https://branch.example/api/preview-catalog?limit=999&cursor=same');
  const bad = preview(async () => Response.json({ data: [], next_cursor: 'same' }));
  assert.equal((await bad('app/api/preview-catalog/route.ts').GET(req)).status, 503);
  const prod = preview(async url => {
    assert.match(url, /^https:\/\/catalog\.example\/v1\/properties\?/);
    return Response.json({ data: [], next_cursor: null });
  }, 'production');
  assert.equal((await prod('app/api/preview-catalog/route.ts').GET(req)).status, 404);
  const page = await prod('lib/cloudflare-properties.ts').cloudflarePropertyPage({});
  assert.equal(page.data.length, 0);
});
