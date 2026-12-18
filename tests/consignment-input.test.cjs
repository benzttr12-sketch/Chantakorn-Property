const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const loader = require('./load-ts.cjs');
const load = loader();
const { readLandFields, landLabel, askingPrice, usableSquareMetres, validContactPhone, locationLabel } = load('lib/consignment-input.ts');
const { consignmentDraft } = load('lib/inquiry-listing.ts');
const { validateInquiry } = load('lib/inquiry-validation.ts');
const read = (rai = '', ngan = '', sqWah = '') => readLandFields({ rai, ngan, sqWah });
const plain = value => JSON.parse(JSON.stringify(value));

test('separate deed fields retain each unit, Thai digits, partial fields and decimal wah', () => {
  assert.deepEqual(plain(read()), {});
  for (const [rai, ngan, wah, total, label] of [
    ['1', '3', '95', 795, '1 ไร่ 3 งาน 95 ตร.ว.'],
    ['9', '2', '10', 3810, '9 ไร่ 2 งาน 10 ตร.ว.'],
    ['4', '3', '7', 1907, '4 ไร่ 3 งาน 7 ตร.ว.'],
    ['๒ ไร่', '', '', 800, '2 ไร่'],
    ['', '๑ งาน', '', 100, '1 งาน'],
    ['', '', '๕๒ ตร.ว.', 52, '52 ตร.ว.'],
    ['0', '0', '0.0001', 0.0001, '0.0001 ตร.ว.'],
    ['1,000', '3', '99.9999', 400399.9999, '1,000 ไร่ 3 งาน 99.9999 ตร.ว.'],
  ]) {
    assert.equal(read(rai, ngan, wah).squareWah, total);
    assert.equal(landLabel(total), label);
  }
});

test('bad fields never carry over to another unit, round away a typo or submit zero', () => {
  for (const bad of ['-1', '1.5', '1-3-95', '1 ไร่ 2 งาน', '1e2', 'Infinity', '2500001', '0']) {
    assert.equal(read(bad).invalid, 'rai');
  }
  for (const bad of ['4', '๔', '1.5', '-1', 'ไร่']) assert.equal(read('', bad).invalid, 'ngan');
  for (const bad of ['100', '107', '-5', '1.00009', '5 ไร่', '1,5']) assert.equal(read('', '', bad).invalid, 'sqWah');
});

test('price, usable area, phone and location use explicit units without fallback locations', () => {
  for (const price of ['6900000', '฿ ๖,๙๐๐,๐๐๐ บาท', '6.9 ล้าน', '6.9 ล้านบาท', '6,900,000.00']) {
    assert.equal(askingPrice(price), 6900000);
  }
  for (const bad of ['6.9', '6,9', '-1', '0', '1e6', '1,00,000', '123abc', '0.0000001 ล้าน', '1000000000001']) {
    assert.equal(askingPrice(bad), undefined);
  }
  assert.equal(usableSquareMetres('๑๘๐.๕ ตร.ม.'), 180.5);
  assert.equal(usableSquareMetres('2,000.25 m²'), 2000.25);
  for (const bad of ['-1', '0', '15 ไร่', '23 ตร.ว.', '2.00001']) assert.equal(usableSquareMetres(bad), undefined);
  assert.ok(validContactPhone('๐๘๙-๐๐๐-๐๐๐๐'));
  assert.ok(validContactPhone('+66 89 000 0000'));
  for (const bad of ['---------', '1234', '081-xxx-xxxx', '12+3456789']) assert.equal(validContactPhone(bad), false);
  assert.equal(locationLabel({}), 'ไม่ระบุทำเล');
});

test('authoritative fields override free text and ambiguous legacy numbers stay private', () => {
  const record = {
    inquiry_type: 'consignment_sell', message: 'เนื้อที่ 2 ไร่ โทร 0999999999',
    consignment_details: { property_type: 'land', expected_price: 6900000, district: 'หาดใหญ่',
      province: 'สงขลา', subdistrict: 'ต.ควนลัง', land_size: 795.125, land_size_unit: 'sq_wah', usable_area: 180.55 },
  };
  const draft = consignmentDraft(record);
  assert.equal(draft.land.squareWah, 795.125);
  assert.equal(draft.subdistrict, 'ควนลัง');
  assert.match(draft.post, /1 ไร่ 3 งาน 95\.125 ตร\.ว\./);
  assert.match(draft.post, /180\.55 ตร\.ม\./);
  assert.doesNotMatch(draft.post, /2 ไร่|0999999999/);
  delete record.consignment_details.land_size_unit;
  record.message = 'เลขอ้างอิง 795';
  assert.equal(consignmentDraft(record).land, undefined);
  record.message = 'เนื้อที่ ๑ ไร่ ๓ งาน ๙๕ ตารางวา';
  assert.equal(consignmentDraft(record).land.squareWah, 795);
});

// Render the actual page and exercise its event handlers without contacting a live inbox.
function renderSell() {
  const state = [], bodies = [];
  let index = 0, focus;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    useState(initial) {
      const key = index++;
      if (!(key in state)) state[key] = initial;
      return [state[key], next => { state[key] = typeof next === 'function' ? next(state[key]) : next; }];
    },
  };
  const client = loader({ './api-url': { apiUrl: url => url } }, {
    fetch: async (url, options) => {
      assert.equal(url, '/api/inquiries');
      const body = JSON.parse(options.body);
      bodies.push(body);
      return Response.json({ inquiry: validateInquiry(body) });
    },
  })('lib/inquiry-submit.ts');
  const mocks = {
    react, 'lucide-react': {}, '@/lib/image-compressor': {},
    '@/lib/store/properties-store': { submitInquiry: client.submitFirebaseInquiry },
  };
  const result = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/app/sell/page.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(source, {
    exports: result, require: name => Object.hasOwn(mocks, name) ? mocks[name] : load(name.slice(2) + '.ts'),
    document: { getElementById: id => ({ focus() { focus = id; } }) },
  });
  function nodes(node) {
    return node && typeof node === 'object' ? [node, ...node.children.flatMap(nodes)] : [];
  }
  function all() { index = 0; return nodes(result.default()); }
  function field(name) { return all().find(node => node.props.id === 'sell-' + name).props; }
  const set = (name, value) => field(name).onChange({ target: { value } });
  const submit = () => all().find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  return { all, field, set, submit, bodies, focused: () => focus };
}

test('sell form to serialized API body, receipt, LINE and next customer starts clean', async () => {
  const ui = renderSell();
  for (const name of ['type', 'district', 'rai', 'ngan', 'sqWah']) assert.equal(ui.field(name).value, '');
  ui.set('district', 'สะเดา');
  ui.set('subdistrict', 'สะเดา');
  ui.set('district', 'หาดใหญ่');
  assert.equal(ui.field('subdistrict').value, '');
  for (const [key, value] of Object.entries({
    name: '  ทดสอบ  ', phone: '๐๘๙-๐๐๐-๐๐๐๐', line: '  Test.AA  ', type: 'land',
    subdistrict: 'ต.ควนลัง', price: '๖,๙๐๐,๐๐๐', rai: '๑', ngan: '4', sqWah: '95',
    usable: '180.25 ตร.ม.', description: 'ข้อมูลทดสอบ\nบรรทัดที่สอง',
  })) ui.set(key, value);
  await ui.submit();
  assert.equal(ui.focused(), 'sell-ngan');
  assert.equal(ui.bodies.length, 0);
  ui.set('ngan', '3');
  assert.match(ui.all().find(node => node.props.id === 'sell-land-help').children[0].children.join(''), /รวม 795 ตร\.ว\. \(3,180 ตร\.ม\.\)/);
  await ui.submit();
  assert.equal(ui.bodies.length, 1);
  const [body] = ui.bodies;
  assert.equal(body.name, 'ทดสอบ');
  assert.equal(body.phone, '089-000-0000');
  assert.equal(body.line_id, 'Test.AA');
  assert.equal(body.message, 'ข้อมูลทดสอบ\nบรรทัดที่สอง');
  assert.deepEqual(body.consignment_details, {
    property_type: 'land', province: 'สงขลา', district: 'หาดใหญ่', subdistrict: 'ควนลัง',
    expected_price: 6900000, land_size: 795, land_size_unit: 'sq_wah', usable_area: 180.25, photos_count: 0, photos: [],
  });
  const message = decodeURIComponent(ui.all().find(node => node.props.href?.includes('oaMessage')).props.href);
  for (const part of ['ที่ดิน', 'ต.ควนลัง อ.หาดใหญ่ จ.สงขลา', '1 ไร่ 3 งาน 95 ตร.ว.', '180.25 ตร.ม.', '6,900,000', 'Test.AA']) {
    assert.ok(message.includes(part), part);
  }
  ui.all().find(node => node.type === 'button' && node.children.join('').includes('รายการอื่น')).props.onClick();
  for (const name of ['name', 'phone', 'line', 'type', 'district', 'subdistrict', 'price', 'rai', 'ngan', 'sqWah', 'usable', 'description']) {
    assert.equal(ui.field(name).value, '', name);
  }
});
