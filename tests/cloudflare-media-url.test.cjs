const test = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./load-ts.cjs');

const { toPropertyThumbUrl } = loader({}, { URL, URLSearchParams })('lib/cloudflare-media-url.ts');

test('toPropertyThumbUrl appends ?variant=thumb only to Cloudflare property media URLs', () => {
  const id = '4c17a746-ea69-4507-846c-4214ec097a46';
  assert.equal(
    toPropertyThumbUrl(`https://chantakorn-property-api.chantakorn-property.workers.dev/v1/media/properties/${id}`),
    `https://chantakorn-property-api.chantakorn-property.workers.dev/v1/media/properties/${id}?variant=thumb`,
  );
  assert.equal(
    toPropertyThumbUrl(`/v1/media/properties/${id}`),
    `/v1/media/properties/${id}?variant=thumb`,
  );
  // Idempotent when already set
  assert.equal(
    toPropertyThumbUrl(`/v1/media/properties/${id}?variant=thumb`),
    `/v1/media/properties/${id}?variant=thumb`,
  );
  // Leaves external, data, and private inquiry URLs untouched
  assert.equal(toPropertyThumbUrl('https://images.unsplash.com/photo-123'), 'https://images.unsplash.com/photo-123');
  assert.equal(toPropertyThumbUrl('data:image/jpeg;base64,/9j/4AAQ'), 'data:image/jpeg;base64,/9j/4AAQ');
  assert.equal(toPropertyThumbUrl(`/v1/media/inquiries/${id}`), `/v1/media/inquiries/${id}`);
  assert.equal(toPropertyThumbUrl(''), '');
});
