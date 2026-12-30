const test = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./load-ts.cjs');
const preview = 'https://branch.example';
const { facebookGroupUrl, parseSavedGroups, facebookListing } = loader({}, {
  process: { env: { NEXT_PUBLIC_PROPERTY_STORAGE_BACKEND: 'cloudflare' } },
  window: { location: { origin: preview } },
})('lib/facebook-groups.ts');

test('Facebook group destinations support mobile links, numeric IDs and group shares only', () => {
  const expected = 'https://www.facebook.com/groups/123456/';
  assert.equal(facebookGroupUrl('123456'), expected);
  assert.equal(facebookGroupUrl('m.facebook.com/groups/123456/posts/9876?ref=example'), expected);
  assert.equal(facebookGroupUrl('https://facebook.com/groups/land.hatyai/?ref=test'), 'https://www.facebook.com/groups/land.hatyai/');
  assert.equal(facebookGroupUrl('https://www.facebook.com/share/g/Abc_42/?mibextid=example'), 'https://www.facebook.com/share/g/Abc_42/');
  for (const value of ['', 'javascript:alert(1)', 'https://facebook.com.example/groups/123',
    'https://user@facebook.com/groups/123', 'facebook.com/groups/feed/', 'facebook.com/marketplace',
    'facebook.com/groups/', 'facebook.com/groups/%2F', 'facebook.com/groups/../']) {
    assert.equal(facebookGroupUrl(value), null, value);
  }
});

test('saved shortcuts are revalidated and duplicate targets collapse', () => {
  assert.equal(parseSavedGroups('not json').length, 0);
  const items = parseSavedGroups(JSON.stringify([
    { url: 'https://outside.example/groups/123' }, null, { name: ' สงขลา ', url: '123456' },
    { url: 'facebook.com/groups/123456/' },
  ]));
  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'สงขลา');
  assert.equal(items[0].url, 'https://www.facebook.com/groups/123456/');
});

test('published group drafts use the customer domain and do not put the caption in the Facebook share URL', () => {
  const property = { id: 'test-id', published: true };
  const draft = 'เนื้อหาที่แก้ไขแล้ว\n' + preview + '/properties/test-id';
  const post = facebookListing(property, draft);
  const publicUrl = 'https://chantakornproperty.com/properties/test-id';
  assert.equal(post.text, 'เนื้อหาที่แก้ไขแล้ว\n' + publicUrl);
  const url = new URL(post.shareUrl);
  assert.equal(url.origin, 'https://www.facebook.com');
  assert.deepEqual([...url.searchParams], [['u', publicUrl]]);
  assert.equal(facebookListing({ ...property, published: false }, draft), null);
  assert.equal(facebookListing({ ...property, id: '' }, draft), null);
});
