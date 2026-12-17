const test = require('node:test');
const assert = require('node:assert/strict');
const { unzipSync } = require('fflate');
const load = require('./load-ts.cjs');
const { consignmentDraft } = load()('lib/inquiry-listing.ts');

const png = 'data:image/png;base64,AQID';
const jpg = 'data:image/jpeg;base64,BAUG';
const mediaId = '20000000-0000-4000-8000-000000000001';
const lead = {
  id: 'request', name: 'Private Owner', phone: '0999999999', line_id: 'owner-line',
  inquiry_type: 'consignment_sell', message: 'Private Owner โทร 0999999999 LINE owner-line',
  consignment_details: { property_type: 'land', province: 'สงขลา', district: 'หาดใหญ่', expected_price: 6900000, land_size: 3 },
};

function media(record = { inquiry_id: lead.id, data_url: png }) {
  const downloads = [], reads = [];
  class TestURL extends URL {
    static createObjectURL(blob) { downloads.push({ blob }); return 'blob:test'; }
  }
  const api = load({
    '@/lib/firebase/client': { db: {} },
    'firebase/firestore': {
      doc(_db, collection, id) { reads.push([collection, id]); return { id }; },
      getDocFromServer: async () => ({ data: () => record }),
    },
  }, {
    Blob, URL: TestURL, setTimeout() {},
    document: {
      body: { appendChild() {} },
      createElement() { return { click() { downloads.at(-1).name = this.download; }, remove() {} }; },
    },
  })('lib/inquiry-media.ts');
  return { api, downloads, reads };
}

test('public copy contains official contacts and only confirmed listing facts', () => {
  const draft = consignmentDraft(lead);
  assert.match(draft.post, /ขายที่ดิน อ.หาดใหญ่ จ.สงขลา/);
  assert.match(draft.post, /6,900,000 บาท/);
  assert.match(draft.post, /081-604-0097/);
  assert.match(draft.post, /@930xzcyi/);
  assert.doesNotMatch(draft.post, /Private Owner|0999999999|owner-line|request|ไร่|ตร\.ว\.|\/properties\//);
  assert.equal(draft.land, undefined);
  assert.equal(consignmentDraft({ ...lead, inquiry_type: 'viewing' }), null);
  const unknown = consignmentDraft({ ...lead, consignment_details: {
    ...lead.consignment_details, property_type: 'other', expected_price: 0, subdistrict: 'owner-line',
  } });
  assert.equal(unknown.propertyType, undefined);
  assert.doesNotMatch(unknown.post, /owner-line|0 บาท|ขายฝาก/);
});

test('staff hydration enforces the inquiry parent and rejects scripts, arbitrary IDs and invalid selections', async () => {
  const { api, reads } = media();
  assert.equal(await api.resolveInquiryPhoto(lead.id, mediaId), png);
  assert.deepEqual(reads, [['inquiry_media', mediaId]]);
  await assert.rejects(api.resolveInquiryPhoto('foreign', mediaId));
  await assert.rejects(api.resolveInquiryPhoto(lead.id, 'data:image/svg+xml;base64,AAAA'));
  await assert.rejects(api.resolveInquiryPhoto(lead.id, 'https://user:pass@example.test/photo'));
  await assert.rejects(api.resolveInquiryPhoto(lead.id, 'other/path'));
  assert.equal(reads.length, 2);
  for (const selection of ['-1', '1,1', '0,', '2', '0.5', 'x']) {
    await assert.rejects(api.listingImages(lead.id, [png, jpg], selection));
  }
  assert.equal((await api.listingImages(lead.id, [mediaId], '')).length, 0);
  assert.deepEqual(Array.from(await api.listingImages(lead.id, [mediaId, jpg], '1')), [jpg]);
  assert.equal(reads.length, 2);
});

test('single file and selected ZIP retain bytes, source numbers and extensions', async () => {
  const { api, downloads } = media();
  const signal = new AbortController().signal;
  const photos = [png, jpg, png, jpg, png];
  await api.downloadInquiryPhotos(photos, [3], false, signal);
  assert.equal(downloads[0].name, 'chantakorn-04.jpg');
  assert.deepEqual([...new Uint8Array(await downloads[0].blob.arrayBuffer())], [4, 5, 6]);
  for (const indices of [[0, 1, 2, 3, 4], [1, 4]]) {
    await api.downloadInquiryPhotos(photos, indices, true, signal);
    const zip = downloads.at(-1);
    assert.equal(zip.blob.type, 'application/zip');
    const files = unzipSync(new Uint8Array(await zip.blob.arrayBuffer()));
    assert.equal(Object.keys(files).length, indices.length);
    assert.deepEqual([...files['chantakorn-02.jpg']], [4, 5, 6]);
    assert.deepEqual([...files['chantakorn-05.png']], [1, 2, 3]);
  }
});

test('no partial archive on missing photo or cancellation, working photos remain usable', async () => {
  const { api, downloads } = media();
  const controller = new AbortController();
  await assert.rejects(api.downloadInquiryPhotos([png, null], [0, 1], true, controller.signal), /รูปที่ 2/);
  assert.equal(downloads.length, 0);
  await api.downloadInquiryPhotos([png, null], [0], false, controller.signal);
  assert.equal(downloads.length, 1);
  controller.abort();
  await assert.rejects(api.downloadInquiryPhotos([png], [0], true, controller.signal));
  assert.equal(downloads.length, 1);
});
