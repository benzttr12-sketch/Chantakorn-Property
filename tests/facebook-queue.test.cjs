const test = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./load-ts.cjs');

const queue = loader({}, {
  process: { env: { NEXT_PUBLIC_PROPERTY_STORAGE_BACKEND: 'cloudflare' } },
})('lib/facebook-queue.ts');

const photoHelpers = loader({
  '@/lib/firebase/client': { db: null },
  'firebase/firestore': { doc: () => ({}), getDocFromServer: async () => ({ data: () => null }) },
  '@/lib/cloudflare-property-preview': {
    cloudflarePropertyPreviewUrl: () => null,
    fetchStaffPropertyPreview: async () => new Blob(),
  },
}, {
  Blob, URL,
  process: { env: { NEXT_PUBLIC_PROPERTY_STORAGE_BACKEND: 'cloudflare' } },
})('lib/property-photo-download.ts');

const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\uFE0E\uFE0F\u200D\u20E3]/u;
const DAY_MS = 24 * 60 * 60 * 1000;

function makeProperty(overrides = {}) {
  return {
    id: 'prop-1',
    title: 'บ้านเดี่ยวหาดใหญ่',
    slug: 'hatyai-house',
    description: 'รายละเอียดจากเจ้าของบ้าน',
    property_type: 'house',
    status: 'sale',
    price: 3500000,
    province: 'สงขลา',
    district: 'หาดใหญ่',
    subdistrict: 'คอหงส์',
    bedrooms: 3,
    bathrooms: 2,
    parking: 2,
    land_size: 55,
    usable_area: 180,
    furniture: 'เฟอร์นิเจอร์บางส่วน',
    features: ['ใกล้ตลาด', 'ถนนกว้าง'],
    cover_image: 'https://example.test/cover.jpg',
    images: ['https://example.test/1.jpg'],
    featured: false,
    published: true,
    created_at: '2026-12-20T08:00:00.000Z',
    ...overrides,
  };
}

const groups = [
  { id: 'g1', name: 'ซื้อขายบ้านหาดใหญ่', url: 'https://www.facebook.com/groups/hatyai.home/' },
  { id: 'g2', name: 'ที่ดินสงขลา', url: 'https://www.facebook.com/groups/songkhla.land/' },
  { id: 'g3', name: 'อสังหาภาคใต้', url: 'https://www.facebook.com/groups/south.property/' },
];

test('clampDailyPostLimit and validateQueueSettings enforce 1..50 bounds and safe defaults', () => {
  assert.equal(queue.clampDailyPostLimit(undefined), 10);
  assert.equal(queue.clampDailyPostLimit('abc'), 10);
  assert.equal(queue.clampDailyPostLimit(NaN), 10);
  assert.equal(queue.clampDailyPostLimit(0), 1);
  assert.equal(queue.clampDailyPostLimit(-5), 1);
  assert.equal(queue.clampDailyPostLimit(99), 50);
  assert.equal(queue.clampDailyPostLimit('15.8'), 15);
  assert.deepEqual(JSON.parse(JSON.stringify(queue.validateQueueSettings(null))), { dailyLimit: 10 });
  assert.deepEqual(JSON.parse(JSON.stringify(queue.validateQueueSettings({ dailyLimit: 25 }))), { dailyLimit: 25 });
  assert.deepEqual(JSON.parse(JSON.stringify(queue.validateQueueSettings({ dailyLimit: 200 }))), { dailyLimit: 50 });
});

test('bangkokDayKey and countPostsToday respect the UTC+7 midnight boundary', () => {
  // 2027-01-01T16:59:59Z is 2027-01-01 23:59:59 in Bangkok
  const beforeMidnight = Date.parse('2027-01-01T16:59:59.000Z');
  // 2027-01-01T17:00:01Z is 2027-01-02 00:00:01 in Bangkok
  const afterMidnight = Date.parse('2027-01-01T17:00:01.000Z');

  assert.equal(queue.bangkokDayKey(beforeMidnight), '2027-01-01');
  assert.equal(queue.bangkokDayKey(afterMidnight), '2027-01-02');

  const log = [
    { groupId: 'g1', propertyId: 'p1', postedAt: '2027-01-01T16:59:59.000Z' },
    { groupId: 'g2', propertyId: 'p1', postedAt: '2027-01-01T17:00:01.000Z' },
    { groupId: 'g3', propertyId: 'p1', postedAt: '2027-01-02T03:00:00.000Z' },
    { groupId: 'g1', propertyId: 'p2', postedAt: 'invalid-date' },
  ];

  assert.equal(queue.countPostsToday(log, beforeMidnight), 1);
  assert.equal(queue.countPostsToday(log, afterMidnight), 2);
});

test('buildPostingMatrix excludes unpublished listings and classifies never, recent, and old accurately', () => {
  const now = Date.parse('2027-01-10T05:00:00.000Z');
  const properties = [
    makeProperty({ id: 'pub-1', published: true }),
    makeProperty({ id: 'draft-1', published: false }),
  ];
  const log = [
    { groupId: 'g1', propertyId: 'pub-1', postedAt: new Date(now - 2 * DAY_MS).toISOString() },
    { groupId: 'g2', propertyId: 'pub-1', postedAt: new Date(now - 8 * DAY_MS).toISOString() },
  ];

  const matrix = queue.buildPostingMatrix(properties, groups, log, now, 10);
  assert.equal(matrix.summary.activePropertiesCount, 1);
  assert.equal(matrix.summary.skippedUnpublishedCount, 1);
  assert.equal(matrix.summary.totalCells, 3);
  assert.equal(matrix.summary.neverCount, 1);
  assert.equal(matrix.summary.recentCount, 1);
  assert.equal(matrix.summary.oldCount, 1);
  assert.equal(matrix.summary.eligibleCount, 2);
  assert.equal(matrix.summary.postedTodayCount, 0);
  assert.equal(matrix.summary.remainingToday, 10);

  const row = matrix.rows[0];
  assert.equal(row.postedCount, 2);
  assert.equal(row.neverCount, 1);
  assert.equal(row.readyCount, 2);
  assert.equal(row.cells[0].status.kind, 'recent');
  assert.equal(row.cells[0].eligibleToday, false);
  assert.equal(row.cells[1].status.kind, 'old');
  assert.equal(row.cells[1].eligibleToday, true);
  assert.equal(row.cells[2].status.kind, 'never');
  assert.equal(row.cells[2].eligibleToday, true);
});

test('buildDailyPostingQueue puts never before old, excludes recent and drafts, respects daily limit and skippedKeys', () => {
  const now = Date.parse('2027-01-10T05:00:00.000Z');
  const properties = [
    makeProperty({ id: 'p1', created_at: '2026-12-25T00:00:00.000Z' }),
    makeProperty({ id: 'p2', created_at: '2026-12-24T00:00:00.000Z' }),
    makeProperty({ id: 'p3', published: false }),
  ];
  const log = [
    { groupId: 'g1', propertyId: 'p1', postedAt: new Date(now - 10 * DAY_MS).toISOString() },
    { groupId: 'g2', propertyId: 'p1', postedAt: new Date(now - 1 * DAY_MS).toISOString() },
    { groupId: 'g1', propertyId: 'p2', postedAt: new Date(now - 0.01 * DAY_MS).toISOString() },
    { groupId: 'g2', propertyId: 'p2', postedAt: new Date(now - 14 * DAY_MS).toISOString() },
  ];

  // Eligible pairs:
  // never: p1::g3, p2::g3
  // old: p2::g2 (14d), p1::g1 (10d)
  // excluded recent: p1::g2 (1d), p2::g1 (today)
  // excluded draft: p3::*
  // postedTodayCount: 1 (p2::g1)
  const limited = queue.buildDailyPostingQueue(properties, groups, log, { now, dailyLimit: 3 });
  assert.equal(limited.postedTodayCount, 1);
  assert.equal(limited.remainingToday, 2);
  assert.equal(limited.totalEligibleCount, 4);
  assert.equal(limited.items.length, 2);
  assert.ok(limited.items.every(item => item.priorityReason === 'never'));

  const all = queue.buildDailyPostingQueue(properties, groups, log, {
    now,
    dailyLimit: 3,
    includeBeyondLimit: true,
  });
  assert.equal(all.items.length, 4);
  assert.equal(all.items[0].priorityReason, 'never');
  assert.equal(all.items[1].priorityReason, 'never');
  assert.equal(all.items[2].priorityReason, 'repost_ready');
  assert.equal(all.items[3].priorityReason, 'repost_ready');
  // Avoid repeating the same property back-to-back across tier boundary
  assert.notEqual(all.items[2].property.id, all.items[1].property.id);

  // When only repost-ready items exist, oldest (14d) comes before newer (10d)
  const oldOnly = queue.buildDailyPostingQueue(
    properties,
    groups.filter(g => g.id !== 'g3'),
    log,
    { now, dailyLimit: 5 },
  );
  assert.equal(oldOnly.items.length, 2);
  assert.equal(oldOnly.items[0].key, 'p2::g2');
  assert.equal(oldOnly.items[1].key, 'p1::g1');

  const withSkipped = queue.buildDailyPostingQueue(properties, groups, log, {
    now,
    dailyLimit: 3,
    skippedKeys: new Set(['p1::g3']),
    includeBeyondLimit: true,
  });
  assert.equal(withSkipped.totalEligibleCount, 3);
  assert.equal(withSkipped.items.some(item => item.key === 'p1::g3'), false);
});

test('buildDailyPostingQueue spreads consecutive posts across properties and groups and covers under-posted listings first', () => {
  const now = Date.parse('2027-01-10T05:00:00.000Z');
  const properties = [
    makeProperty({ id: 'p-covered', created_at: '2026-12-26T00:00:00.000Z' }),
    makeProperty({ id: 'p-fresh', created_at: '2026-12-20T00:00:00.000Z' }),
    makeProperty({ id: 'p-fresh-2', created_at: '2026-12-21T00:00:00.000Z' }),
  ];
  const log = [
    { groupId: 'g1', propertyId: 'p-covered', postedAt: new Date(now - 2 * DAY_MS).toISOString() },
    { groupId: 'g2', propertyId: 'p-covered', postedAt: new Date(now - 2 * DAY_MS).toISOString() },
  ];

  const result = queue.buildDailyPostingQueue(properties, groups, log, { now, dailyLimit: 10 });
  assert.notEqual(result.items[0].property.id, 'p-covered');
  for (let i = 1; i < Math.min(result.items.length, 3); i += 1) {
    assert.notEqual(result.items[i].property.id, result.items[i - 1].property.id);
    assert.notEqual(result.items[i].group.id, result.items[i - 1].group.id);
  }
});

test('generateGroupVariantPost varies output safely without emojis, markdown bold, hidden agents, or invented facts', () => {
  const land = makeProperty({
    id: 'land-1',
    title: 'ที่ดินเปล่าสทิงพระ',
    property_type: 'land',
    price: 900000,
    district: 'สทิงพระ',
    bedrooms: 3,
    bathrooms: 2,
    parking: 1,
    land_size: 400,
    usable_area: 0,
    furniture: 'เก่า',
    features: ['ติดถนนคอนกรีต'],
    agent: {
      id: 'hidden',
      name: 'PRIVATE_AGENT',
      phone: '0899990000',
      line_id: 'private-line',
      email: 'private@example.test',
      photo_url: '',
      bio: '',
      title: 'นายหน้า',
      is_public: false,
    },
  });

  const variants = [0, 1, 2, 3].map(step => queue.generateGroupVariantPost(land, groups[0], step));
  const uniqueTexts = new Set(variants.map(v => v.text));
  assert.equal(uniqueTexts.size, 4);

  for (const variant of variants) {
    assert.doesNotMatch(variant.text, emoji);
    assert.doesNotMatch(variant.text, /\*\*/);
    assert.doesNotMatch(variant.text, /PRIVATE_AGENT|0899990000|private-line|ห้องนอน|ห้องน้ำ|ที่จอดรถ|การตกแต่ง/);
    assert.match(variant.text, /https:\/\/chantakornproperty\.com\/properties\/land-1/);
    assert.match(variant.text, /081-604-0097/);
  }
});

test('parseBulkFacebookGroups parses names, URLs, numeric IDs, share links, duplicates, invalid rows, and cap', () => {
  const existing = [
    { id: 'existing-1', name: 'กลุ่มเดิม', url: 'https://www.facebook.com/groups/existing.group/' },
  ];
  const raw = [
    'บ้านหาดใหญ่ | https://m.facebook.com/groups/hatyai.home/?ref=share',
    'กลุ่มที่ดิน - 1234567890',
    'https://www.facebook.com/share/g/AbCdEf123/',
    'ซ้ำกลุ่มเดิม | facebook.com/groups/existing.group',
    'ซ้ำในชุดเดียวกัน | https://www.facebook.com/groups/hatyai.home/',
    'ลิงก์ผิด | https://evil.example/groups/999',
    '   ',
    'facebook.com/marketplace',
  ].join('\n');

  const result = queue.parseBulkFacebookGroups(raw, existing);
  assert.equal(result.added.length, 3);
  assert.equal(result.added[0].name, 'บ้านหาดใหญ่');
  assert.equal(result.added[0].url, 'https://www.facebook.com/groups/hatyai.home/');
  assert.equal(result.added[1].name, 'กลุ่มที่ดิน');
  assert.equal(result.added[1].url, 'https://www.facebook.com/groups/1234567890/');
  assert.equal(result.added[2].url, 'https://www.facebook.com/share/g/AbCdEf123/');
  assert.equal(result.duplicates.length, 2);
  assert.equal(result.invalid.length, 2);
  assert.equal(result.capped.length, 0);

  const nearCap = Array.from({ length: queue.MAX_FACEBOOK_GROUPS - 1 }, (_, i) => ({
    id: `g-${i}`,
    name: `Group ${i}`,
    url: `https://www.facebook.com/groups/group${i}/`,
  }));
  const capResult = queue.parseBulkFacebookGroups(
    'https://www.facebook.com/groups/extra1/\nhttps://www.facebook.com/groups/extra2/',
    nearCap,
  );
  assert.equal(capResult.added.length, 1);
  assert.equal(capResult.capped.length, 1);
});

test('collectPropertyPhotos returns deduplicated cover-first photo URLs', () => {
  const photos = photoHelpers.collectPropertyPhotos({
    cover_image: 'https://example.test/cover.jpg',
    images: [
      'https://example.test/1.jpg',
      'https://example.test/cover.jpg',
      '',
      '   ',
      'https://example.test/2.jpg',
      'https://example.test/1.jpg',
    ],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(photos)), [
    'https://example.test/cover.jpg',
    'https://example.test/1.jpg',
    'https://example.test/2.jpg',
  ]);
});
