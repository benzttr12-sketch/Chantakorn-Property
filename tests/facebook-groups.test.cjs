const test = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./load-ts.cjs');

const {
  MAX_POST_LOG_ENTRIES,
  appendPostLog,
  createFacebookGroup,
  normalizeFacebookGroupUrl,
  postStatus,
  validateFacebookGroups,
} = loader()('lib/facebook-groups.ts');

test('normalizeFacebookGroupUrl accepts valid Facebook group URLs and normalizes them', () => {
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
