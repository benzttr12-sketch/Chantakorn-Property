const test = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./load-ts.cjs');

const {
  buildAiDescriptionPayload,
  formatAiFacebookPost,
  mapMarketingToneToAiTone,
} = loader({}, {
  process: { env: { NEXT_PUBLIC_PROPERTY_STORAGE_BACKEND: 'cloudflare' } },
})('lib/facebook-ai-draft.ts');

const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\uFE0E\uFE0F\u200D\u20E3]/u;

test('mapMarketingToneToAiTone maps every Facebook marketing tone to a supported API tone', () => {
  assert.equal(mapMarketingToneToAiTone('hot_deal'), 'high_converting');
  assert.equal(mapMarketingToneToAiTone('luxury'), 'luxury');
  assert.equal(mapMarketingToneToAiTone('friendly'), 'social_media');
  assert.equal(mapMarketingToneToAiTone('investor'), 'investor');
});

test('buildAiDescriptionPayload omits hidden agents and bounds text and list fields', () => {
  const payload = buildAiDescriptionPayload({
    id: 'prop-99',
    title: 'A'.repeat(600),
    property_type: 'house',
    status: 'sale',
    price: 2500000,
    district: 'หาดใหญ่',
    subdistrict: 'คอหงส์',
    address: '',
    bedrooms: 3,
    bathrooms: 2,
    parking: 2,
    land_size: 50,
    usable_area: 160,
    furniture: '',
    facing_direction: 'ทิศเหนือ',
    features: Array.from({ length: 40 }, (_, i) => `feature-${i}`),
    agent: {
      id: 'hidden-agent',
      name: 'Hidden Agent',
      phone: '080-000-0000',
      line_id: '@hidden',
      is_public: false,
    },
  }, 'investor');

  assert.equal(payload.tone, 'investor');
  assert.equal(payload.title.length, 500);
  assert.equal(payload.address, undefined);
  assert.equal(payload.furniture, undefined);
  assert.equal(payload.facingDirection, undefined);
  assert.equal(payload.agentName, undefined);
  assert.equal(payload.agentPhone, undefined);
  assert.equal(payload.agentLine, undefined);
  assert.equal(payload.features.length, 32);
  assert.equal(payload.landmarks, undefined);
});

test('formatAiFacebookPost strips emojis, appends canonical URL and hashtags once', () => {
  const result = formatAiFacebookPost(
    { id: 'prop-99', published: true },
    {
      description: 'ขายบ้านเดี่ยวหาดใหญ่\n\n\nราคา 2,500,000 บาท',
      hashtags: ['#บ้านหาดใหญ่', 'invalid-tag', '#ChantakornProperty', '#บ้านหาดใหญ่'],
    },
  );

  assert.doesNotMatch(result, emoji);
  assert.equal(result.match(/https:\/\/chantakornproperty\.com\/properties\/prop-99/g)?.length, 1);
  assert.equal(result.match(/#บ้านหาดใหญ่/g)?.length, 1);
  assert.match(result, /#ChantakornProperty/);
  assert.doesNotMatch(result, /invalid-tag/);
  assert.equal(
    formatAiFacebookPost({ id: 'prop-99', published: true }, { description: '   ' }),
    '',
  );
});
