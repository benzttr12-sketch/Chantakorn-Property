const test = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./load-ts.cjs');

const preview = 'https://branch.example';
const {
  MAX_POST_LOG_ENTRIES,
  appendPostLog,
  canonicalizeFacebookDraft,
  createFacebookGroup,
  facebookGroupUrl,
  facebookListing,
  normalizeFacebookGroupUrl,
  parseSavedGroups,
  postStatus,
  validateFacebookGroups,
} = loader({}, {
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

test('normalizeFacebookGroupUrl accepts valid Facebook group URLs, numeric IDs, and normalizes them', () => {
  assert.equal(
    normalizeFacebookGroupUrl('https://m.facebook.com/groups/12345/?ref=share'),
    'https://www.facebook.com/groups/12345/',
  );
  assert.equal(
    normalizeFacebookGroupUrl('facebook.com/groups/hatyai.home'),
    'https://www.facebook.com/groups/hatyai.home/',
  );
  assert.equal(
    normalizeFacebookGroupUrl('http://web.facebook.com/groups/songkhla_property/permalink/999#top'),
    'https://www.facebook.com/groups/songkhla_property/',
  );
  assert.equal(
    normalizeFacebookGroupUrl('mbasic.facebook.com/groups/hatyai-123/'),
    'https://www.facebook.com/groups/hatyai-123/',
  );
  assert.equal(
    normalizeFacebookGroupUrl('987654321'),
    'https://www.facebook.com/groups/987654321/',
  );
});

test('normalizeFacebookGroupUrl rejects page URLs, disallowed hosts, bad schemes, and empty strings', () => {
  assert.equal(normalizeFacebookGroupUrl('https://www.facebook.com/chantakornproperty'), null);
  assert.equal(normalizeFacebookGroupUrl('https://evil.com/groups/1'), null);
  assert.equal(normalizeFacebookGroupUrl('javascript:alert(1)'), null);
  assert.equal(normalizeFacebookGroupUrl(''), null);
  assert.equal(normalizeFacebookGroupUrl('   '), null);
  assert.equal(normalizeFacebookGroupUrl('https://www.facebook.com/groups/'), null);
});

test('createFacebookGroup rejects empty names, invalid URLs, and duplicate normalized URLs', () => {
  assert.throws(() => createFacebookGroup('   ', 'https://facebook.com/groups/123', []));
  assert.throws(() => createFacebookGroup('ซื้อขายบ้าน', 'https://evil.com/groups/123', []));
  assert.throws(() => createFacebookGroup('ซื้อขายบ้าน', 'https://facebook.com/page', []));

  const first = createFacebookGroup('ซื้อขายบ้านหาดใหญ่', 'https://m.facebook.com/groups/hatyai.home/?ref=share', []);
  assert.equal(first.name, 'ซื้อขายบ้านหาดใหญ่');
  assert.equal(first.url, 'https://www.facebook.com/groups/hatyai.home/');
  assert.ok(first.id.length > 0);

  assert.throws(() => createFacebookGroup('ชื่อซ้ำ', 'facebook.com/groups/hatyai.home', [first]));
});

test('appendPostLog sorts newest first and caps at MAX_POST_LOG_ENTRIES', () => {
  const baseTime = Date.parse('2026-12-01T00:00:00.000Z');
  let log = [];
  for (let i = 0; i < MAX_POST_LOG_ENTRIES + 25; i += 1) {
    log = appendPostLog(log, {
      groupId: `g-${i}`,
      propertyId: 'prop-1',
      postedAt: new Date(baseTime + i * 60_000).toISOString(),
    });
  }

  assert.equal(log.length, MAX_POST_LOG_ENTRIES);
  assert.equal(log[0].groupId, `g-${MAX_POST_LOG_ENTRIES + 24}`);
  assert.equal(log[log.length - 1].groupId, 'g-25');
});

test('postStatus classifies never, recent (2 days), and old (10 days)', () => {
  const now = Date.parse('2026-12-30T12:00:00.000Z');
  const day = 24 * 60 * 60 * 1000;
  const log = [
    { groupId: 'recent-group', propertyId: 'p1', postedAt: new Date(now - 2 * day).toISOString() },
    { groupId: 'old-group', propertyId: 'p1', postedAt: new Date(now - 10 * day).toISOString() },
  ];

  assert.deepEqual(JSON.parse(JSON.stringify(postStatus(log, 'never-group', 'p1', now))), { kind: 'never' });
  assert.deepEqual(JSON.parse(JSON.stringify(postStatus(log, 'recent-group', 'p1', now))), { kind: 'recent', daysAgo: 2 });
  assert.deepEqual(JSON.parse(JSON.stringify(postStatus(log, 'old-group', 'p1', now))), { kind: 'old', daysAgo: 10 });
});

test('validateFacebookGroups drops invalid entries, normalizes URLs, and deduplicates', () => {
  const validated = validateFacebookGroups([
    null,
    'not-an-object',
    { id: '', name: 'ไม่มี id', url: 'https://facebook.com/groups/a' },
    { id: '1', name: '   ', url: 'https://facebook.com/groups/b' },
    { id: '2', name: 'ลิงก์ผิด', url: 'https://evil.com/groups/c' },
    { id: '3', name: 'กลุ่มจริง', url: 'https://m.facebook.com/groups/hatyai1/?ref=1' },
    { id: '4', name: 'กลุ่มซ้ำ', url: 'facebook.com/groups/hatyai1' },
    { id: '3', name: 'id ซ้ำ', url: 'https://facebook.com/groups/other' },
  ]);

  assert.deepEqual(JSON.parse(JSON.stringify(validated)), [
    { id: '3', name: 'กลุ่มจริง', url: 'https://www.facebook.com/groups/hatyai1/' },
  ]);
});

test('canonicalizeFacebookDraft rewrites preview URLs only for published listings', () => {
  const draft = `ขายบ้านสวย\n${preview}/properties/test-id`;
  assert.equal(
    canonicalizeFacebookDraft({ id: 'test-id', published: true }, draft),
    'ขายบ้านสวย\nhttps://chantakornproperty.com/properties/test-id',
  );
  assert.equal(
    canonicalizeFacebookDraft({ id: 'test-id', published: false }, draft),
    draft,
  );
});
