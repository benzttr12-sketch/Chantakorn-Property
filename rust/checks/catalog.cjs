// Read-only smoke test. Only request a single public photo, from the configured production catalog.
const assert = require('node:assert/strict');
const origin = 'http://127.0.0.1:3000';
const worker = 'https://chantakorn-property-api.chantakorn-property.workers.dev';
async function get(url) {
  const response = await fetch(url, { redirect:'error', signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, new URL(url).pathname);
  return response;
}
async function run() {
  const {properties} = await (await get(origin+'/api/properties?sortBy=newest')).json();
  assert(properties.length > 0);
  assert(properties.every(p => p.published && !Object.hasOwn(p,'internal_notes')));
  const property = properties.find(p => p.cover_image?.startsWith(worker+'/v1/media/properties/'));
  assert(property, 'No public R2 cover on first page');
  const id = property.code || property.id;
  const detail = await (await get(origin+'/api/properties/'+encodeURIComponent(id))).json();
  assert.equal(detail.id,property.id);
  assert.equal(detail.price,property.price);
  const html = await (await get(origin+'/properties/'+encodeURIComponent(id))).text();
  assert(html.includes('property="og:image"') && html.includes('class="gallery"'));
  const image = new URL(detail.cover_image);
  assert.equal(image.origin,worker);
  assert.match(image.pathname,/^\/v1\/media\/properties\/[A-Za-z0-9-]+$/);
  const photo = await get(image);
  assert.match(photo.headers.get('content-type'),/^image\//);
  assert((await photo.arrayBuffer()).byteLength > 500);
  console.log('PASS public catalog ('+properties.length+' listings sampled), matching detail, OG image and R2 cover');
}
run().catch(error => {console.error(error); process.exitCode=1;});
