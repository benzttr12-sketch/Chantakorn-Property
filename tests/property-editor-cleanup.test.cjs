const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const load = require('./load-ts.cjs')();
const staff = { id: 'fixture-staff', full_name: 'ทีมงานทดสอบ', role: 'AGENT', email: 'staff@example.com', avatar_url: '' };
const photo = 'https://example.com/property-real.jpg';

function nodes(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...(node.children || []).flatMap(nodes)];
}
function text(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  return (Array.isArray(node) ? node : node.children || []).map(text).join('');
}
function field(tree, label) {
  const parent = nodes(tree).filter(node => node.type === 'div' && nodes(node).some(child => child.type === 'label' && text(child).includes(label)) && nodes(node).some(child => ['input', 'textarea', 'select'].includes(child.type))).at(-1);
  assert.ok(parent, `Expected field: ${label}`);
  const input = nodes(parent).find(node => ['input', 'textarea', 'select'].includes(node.type));
  assert.ok(input, `Expected control: ${label}`);
  return input;
}
function button(tree, label) {
  const result = nodes(tree).find(node => node.type === 'button' && text(node).includes(label));
  assert.ok(result, `Expected button: ${label}`);
  return result;
}
async function editor(existing, backend = 'firebase', catalogAgents = [{ id: staff.id, name: staff.full_name, title: 'นายหน้า', phone: '', line_id: '', email: '', photo_url: '', bio: '', is_public: true }], propertyResponse, inquirySource) {
  const saved = [], hydrated = [], hooks = [], effectQueue = [], elements = new Map();
  let profileReads = 0;
  let cursor = 0;
  const router = { push() {} };
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial;
      return [hooks[index], value => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value; }];
    },
    useRef(initial) { const index = cursor++; return hooks[index] ||= { current: initial }; },
    useEffect(effect, deps) {
      const index = cursor++;
      const previous = hooks[index];
      if (!previous || deps.some((value, i) => value !== previous[i])) effectQueue.push(effect);
      hooks[index] = deps;
    },
  };
  const mocks = {
    react,
    'next/navigation': { useRouter: () => router, useSearchParams: () => new URLSearchParams(existing ? `id=${existing.id}` : inquirySource ? 'inquiryId=lead&photos=1,2' : '') },
    'next/link': 'Link', 'next/image': 'Image',
    'lucide-react': new Proxy({}, { get: (_target, key) => key }),
    '@/lib/store/properties-store': {
      fetchInquiryById: async id => id === 'lead' ? inquirySource : null,
      fetchUsers: async () => { profileReads++; return [{ ...staff }]; }, fetchAdminPropertyById: async () => propertyResponse === undefined ? existing ?? null : propertyResponse,
      createProperty: async property => { saved.push(property); return { ...property, id: 'created' }; },
      updateProperty: async (id, property) => { saved.push(property); return { ...existing, ...property, id }; },
    },
    '@/lib/admin-operations': load('lib/admin-operations.ts'),
    '@/lib/admin-read': load('lib/admin-read.ts'),
    '@/lib/store/agents-store': { getAgents: () => [] },
    '@/lib/staff-api': { fetchStaffApi: async () => Response.json({}) },
    '@/lib/inquiry-listing': load('lib/inquiry-listing.ts'),
    '@/lib/consignment-input': load('lib/consignment-input.ts'),
    '@/lib/inquiry-media': require('./load-ts.cjs')({
      '@/lib/firebase/client': { db: null },
      'firebase/firestore': {},
    })('lib/inquiry-media.ts'),
    '@/lib/property-media': { loadStaffPropertyPhotos: async property => { hydrated.push(property); return property; } },
    '@/lib/cloudflare-properties': { useCloudflarePropertyBackend: backend === 'cloudflare', cloudflareCatalogAgents: async () => {
      if (catalogAgents instanceof Error) throw catalogAgents;
      return catalogAgents;
    } },
    '@/components/admin/StaffPropertyImage': 'StaffPropertyImage',
    '@/components/properties/property-link': { propertyHref: () => '/property-fixture' },
    '@/lib/auth-helpers': { getStoredUser: () => staff },
    '@/lib/utils': load('lib/utils.ts'),
    '@/data/locations': load('data/locations.ts'),
    '@/lib/image-compressor': { ...load('lib/image-compressor.ts'), compressImageFromUrl: async url => ({ dataUrl: url }) },
    '@/lib/nearby-landmarks': { calculateNearbyLandmarks: () => [] },
    '@/lib/feng-shui': load('lib/feng-shui.ts'),
    '@/lib/property-text-parser': load('lib/property-text-parser.ts'),
    '@/components/admin/SmartDescriptionGeneratorModal': 'SmartDescriptionGeneratorModal',
    '@/components/ui/VoiceDictationBar': 'VoiceDictationBar',
    '@/components/admin/PropertyFormProgress': 'PropertyFormProgress',
  };
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/app/admin/properties/new/page.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(source, {
    module, exports: module.exports, console, URLSearchParams, Response, AbortController, setTimeout() {},
    document: { getElementById: id => elements.get(id) || null },
    require(name) { if (Object.hasOwn(mocks, name)) return mocks[name]; throw new Error(name); },
  });
  const editorType = module.exports.default().children[0].type().type;
  function render() { cursor = 0; return editorType(); }
  async function settle() {
    for (let i = 0; i < 3; i++) {
      render();
      effectQueue.splice(0).forEach(effect => effect());
      await new Promise(resolve => setImmediate(resolve));
    }
    return render();
  }
  await settle();
  return { render, settle, saved, hydrated, elements, get profileReads() { return profileReads; } };
}
const existingProperty = optional => ({
  id: 'listing-fixture', title: 'บ้านทดสอบข้อมูลจริง', slug: 'real-property', price: 2500000,
  property_type: 'house', status: 'sale', province: 'สงขลา', district: 'หาดใหญ่', subdistrict: 'ควนลัง',
  latitude: 7.0084, longitude: 100.4705, images: [photo], cover_image: photo, published: false,
  agent_id: staff.id, agent: { id: staff.id, photo_url: '', name: staff.full_name }, ...optional,
});

test('full editor saves missing year, furniture and avatar without fabricated defaults', async () => {
  for (const existing of [undefined, existingProperty({})]) {
    const ui = await editor(existing);
    assert.equal(field(ui.render(), 'ปีที่สร้างเสร็จ').props.value, '');
    assert.equal(field(ui.render(), 'สภาพเฟอร์นิเจอร์').props.value, '');
    if (!existing) {
      field(ui.render(), 'ชื่อหัวข้อประกาศ').props.onChange({ target: { value: 'บ้านทดสอบข้อมูลจริง' } });
      field(ui.render(), 'ราคา (บาท)').props.onChange({ target: { value: '2500000' } });
      nodes(ui.render()).find(node => node.type === 'input' && node.props.placeholder === 'วางลิงก์รูปทรัพย์ https://…').props.onChange({ target: { value: photo } });
      await button(ui.render(), 'เพิ่มรูปจากลิงก์').props.onClick();
    }
    await nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.equal(ui.saved.length, 1);
    assert.equal(ui.saved[0].year_built, undefined);
    assert.equal(ui.saved[0].furniture, '');
    assert.equal(ui.saved[0].agent.photo_url, '');
  }
});

test('editing preserves actual optional specs, embedded agent photo and video in collapsed panels', async () => {
  const video = 'https://www.youtube.com/watch?v=actualtour1';
  const avatar = 'https://example.com/actual-agent.jpg';
  const ui = await editor(existingProperty({ year_built: 2018, furniture: 'เฟอร์นิเจอร์ตามรายการจริง', video_url: video, agent: { id: staff.id, name: staff.full_name, photo_url: avatar } }));
  const tree = ui.render();
  assert.equal(field(tree, 'ปีที่สร้างเสร็จ').props.value, '2018');
  assert.equal(field(tree, 'สภาพเฟอร์นิเจอร์').props.value, 'เฟอร์นิเจอร์ตามรายการจริง');
  const videoSection = nodes(tree).find(node => node.props.id === 'section-5-video');
  assert.equal(videoSection.type, 'details');
  assert.equal(videoSection.props.open, undefined);
  assert.ok(nodes(videoSection).some(node => node.type === 'input' && node.props.value === video));
  await nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved[0].year_built, 2018);
  assert.equal(ui.saved[0].furniture, 'เฟอร์นิเจอร์ตามรายการจริง');
  assert.equal(ui.saved[0].agent.photo_url, avatar);
  assert.equal(ui.saved[0].video_url, video);
});

test('map tools defer preview and jumps or invalid fields reveal closed sections', async () => {
  const ui = await editor();
  const smartToggle = nodes(ui.render()).find(node => node.props['aria-controls'] === 'property-smart-text');
  assert.equal(smartToggle.props['aria-expanded'], false);
  assert.equal(nodes(ui.render()).some(node => node.props.id === 'property-smart-text'), false);
  smartToggle.props.onClick();
  assert.equal(nodes(ui.render()).some(node => node.props.id === 'property-smart-text'), true);
  const map = () => nodes(ui.render()).find(node => node.props.id === 'section-2-map-tools');
  assert.equal(nodes(map()).some(node => node.type === 'iframe'), false);
  map().props.onToggle({ currentTarget: { open: true } });
  assert.equal(nodes(map()).some(node => node.type === 'iframe'), true);
  map().props.onToggle({ currentTarget: { open: false } });
  assert.equal(nodes(map()).some(node => node.type === 'iframe'), false);
  let scrolled = false, focused = false;
  const panel = { tagName: 'DETAILS', open: false, parentElement: null, scrollIntoView() { scrolled = true; }, querySelector: () => ({ focus() { focused = true; } }), classList: { add() {}, remove() {} } };
  ui.elements.set('section-5-video', panel);
  button(ui.render(), '5. วิดีโอพาทัวร์').props.onClick();
  assert.equal(panel.open, true);
  assert.equal(scrolled, true);
  assert.equal(focused, true);
  panel.open = false;
  let invalidFocused = false;
  nodes(ui.render()).find(node => node.type === 'form').props.onInvalidCapture({ target: { tagName: 'INPUT', parentElement: panel, focus() { invalidFocused = true; } } });
  assert.equal(panel.open, true);
  assert.equal(invalidFocused, true);
});

test('clearing an existing build year sends an explicit removal intent', async () => {
  const ui = await editor(existingProperty({ year_built: 2018 }));
  field(ui.render(), 'ปีที่สร้างเสร็จ').props.onChange({ target: { value: '' } });
  await nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved.length, 1);
  assert.equal(Object.hasOwn(ui.saved[0], 'year_built'), true);
  assert.equal(ui.saved[0].year_built, undefined);
});

test('D1 editor previews saved media without Firestore hydration and saves original URLs', async () => {
  const id = 'c1c00000-0000-4000-8000-000000000001';
  const image = 'https://staging-api.example.invalid/v1/media/properties/c1c00000-0000-4000-8000-000000000002';
  const property = existingProperty({ id, images: [image], cover_image: image });
  const ui = await editor(property, 'cloudflare');
  assert.equal(ui.hydrated.length, 0);
  const tree = ui.render();
  const preview = nodes(tree).find(node => node.type === 'StaffPropertyImage');
  assert.ok(preview);
  assert.equal(preview.props.src, image);
  assert.equal(preview.props.propertyId, id);
  await nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved.length, 1);
  assert.deepEqual(Array.from(ui.saved[0].images), [image]);
  assert.equal(ui.saved[0].cover_image, image);
  const firebase = await editor(property);
  assert.equal(firebase.hydrated.length, 1);
});

test('D1 editor selects the canonical registered agent ID instead of a matching Firebase profile', async () => {
  const canonical = { id: 'catalog-agent-two', name: staff.full_name, title: 'ที่ปรึกษา', phone: '0811111111', line_id: 'registered-agent' };
  const ui = await editor(existingProperty({ agent_id: canonical.id }), 'cloudflare', [
    { ...canonical, id: 'catalog-agent-one', name: 'Another catalog agent' }, canonical,
  ]);
  const picker = field(ui.render(), 'เลือกนายหน้าผู้ดูแลประกาศนี้');
  assert.equal(picker.props.value, canonical.id);
  assert.equal(ui.profileReads, 0);
  const ids = nodes(picker).filter(node => node.type === 'option').map(node => node.props.value);
  assert.ok(ids.includes(canonical.id));
  assert.ok(!ids.includes(staff.id));
  await nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved.length, 1);
  assert.equal(ui.saved[0].agent_id, canonical.id);
  assert.equal(ui.saved[0].agent.id, canonical.id);
  assert.equal(ui.saved[0].agent.title, canonical.title);
});

test('D1 editor never substitutes a profile or fallback agent when registration is missing or unavailable', async () => {
  for (const catalogAgents of [[], new Error('Catalog agents unavailable'), [{ id: 'different-agent', name: 'Registered', title: 'นายหน้า' }]]) {
    const ui = await editor(existingProperty({}), 'cloudflare', catalogAgents);
    assert.equal(ui.profileReads, 0);
    await nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.equal(ui.saved.length, 0);
    assert.ok(nodes(ui.render()).some(node => text(node).includes(catalogAgents instanceof Error ? 'โหลดรายชื่อนายหน้าไม่สำเร็จ' : 'นายหน้า')));
  }
});

test('D1 contacts remain read-only and follow canonical agent data when the list arrives after the listing', async () => {
  let resolveAgents;
  const waiting = new Promise(resolve => { resolveAgents = resolve; });
  const stale = { id: 'canonical-one', name: 'Old embedded agent', phone: '0899999999', line_id: 'old-line', facebook: 'https://facebook.com/old', photo_url: 'https://example.com/old.jpg' };
  const canonical = { id: stale.id, name: 'Registered agent', title: 'ที่ปรึกษา', phone: '0811111111', line_id: 'current-line', facebook: 'https://facebook.com/current', photo_url: 'https://example.com/current.jpg' };
  const other = { ...canonical, id: 'canonical-two', phone: '0822222222', line_id: 'second-line', facebook: '' };
  const ui = await editor(existingProperty({ agent_id: stale.id, agent: stale }), 'cloudflare', waiting);
  assert.equal(field(ui.render(), 'เบอร์โทรศัพท์ของนายหน้าผู้ดูแลทรัพย์').props.value, '');
  resolveAgents([canonical, other]);
  await ui.settle();
  for (const [label, value] of [
    ['เบอร์โทรศัพท์ของนายหน้าผู้ดูแลทรัพย์', canonical.phone],
    ['LINE ID หรือ ลิงก์ LINE', canonical.line_id], ['ลิงก์ Facebook หรือเพจเฟสบุ๊ค', canonical.facebook],
  ]) {
    assert.equal(field(ui.render(), label).props.value, value);
    assert.equal(field(ui.render(), label).props.readOnly, true);
  }
  const avatar = nodes(ui.render()).find(node => node.type === 'Image' && node.props.src === canonical.photo_url);
  assert.ok(avatar);
  field(ui.render(), 'เลือกนายหน้าผู้ดูแลประกาศนี้').props.onChange({ target: { value: other.id } });
  assert.equal(field(ui.render(), 'เบอร์โทรศัพท์ของนายหน้าผู้ดูแลทรัพย์').props.value, other.phone);
  assert.equal(field(ui.render(), 'ลิงก์ Facebook หรือเพจเฟสบุ๊ค').props.value, '');
  await nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved[0].agent_id, other.id);
  assert.equal(ui.saved[0].agent.phone, other.phone);
  assert.equal(ui.saved[0].agent.facebook, '');
  let resolveProperty;
  const lateProperty = new Promise(resolve => { resolveProperty = resolve; });
  const late = await editor(existingProperty({}), 'cloudflare', [canonical], lateProperty);
  resolveProperty(existingProperty({ agent_id: canonical.id, agent: stale }));
  await late.settle();
  assert.equal(field(late.render(), 'เบอร์โทรศัพท์ของนายหน้าผู้ดูแลทรัพย์').props.value, canonical.phone);
  assert.equal(field(late.render(), 'LINE ID หรือ ลิงก์ LINE').props.value, canonical.line_id);
  const firebase = await editor(existingProperty({ agent: stale }));
  assert.equal(field(firebase.render(), 'เบอร์โทรศัพท์ของนายหน้าผู้ดูแลทรัพย์').props.readOnly, false);
  field(firebase.render(), 'เบอร์โทรศัพท์ของนายหน้าผู้ดูแลทรัพย์').props.onChange({ target: { value: '0833333333' } });
  await nodes(firebase.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(firebase.saved[0].agent.phone, '0833333333');
});

test('D1 editor preserves a hidden registered assignment and explains that its contacts stay private', async () => {
  const hidden = { id: 'hidden-agent', name: 'Registered hidden agent', title: 'ที่ปรึกษา', phone: '0811111111', is_public: false };
  const ui = await editor(existingProperty({ agent_id: hidden.id }), 'cloudflare', [hidden]);
  const picker = field(ui.render(), 'เลือกนายหน้าผู้ดูแลประกาศนี้');
  assert.equal(picker.props.value, hidden.id);
  const option = nodes(picker).find(node => node.type === 'option' && node.props.value === hidden.id);
  assert.match(text(option), /ไม่แสดงข้อมูลติดต่อสาธารณะ/);
  assert.ok(nodes(ui.render()).some(node => node.props.role === 'status' && /ข้อมูลติดต่อจะไม่แสดงต่อสาธารณะ/.test(text(node))));
  assert.ok(nodes(ui.render()).some(node => node.props.hidden === true && text(node).includes('ข้อมูลติดต่อที่จะแสดงบนประกาศ')));
  await nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved[0].agent_id, hidden.id);
});

test('inquiry imports only selected photos into a new private draft and needs real coordinates', async () => {
  const photos = ['data:image/png;base64,QQ==', 'data:image/jpeg;base64,Qg==', 'data:image/webp;base64,Qw=='];
  const inquiry = {
    id: 'lead', inquiry_type: 'consignment_sell', name: 'Private Owner', phone: '0999999999', line_id: 'owner-line',
    message: 'ขายที่ดิน เนื้อที่ 1 ไร่ 3 งาน 95 ตารางวา โทร 0999999999 owner-line',
    consignment_details: { property_type: 'land', district: 'หาดใหญ่', subdistrict: 'ควนลัง', province: 'สงขลา', expected_price: 6900000, photos },
  };
  const ui = await editor(undefined, 'cloudflare', undefined, undefined, inquiry);
  const save = () => nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved.length, 0);
  assert.equal(field(ui.render(), 'Latitude').props.value, '');
  await save();
  assert.equal(ui.saved.length, 0);
  field(ui.render(), 'Latitude').props.onChange({ target: { value: '7.01' } });
  field(ui.render(), 'Longitude').props.onChange({ target: { value: '100.51' } });
  await save();
  assert.equal(ui.saved.length, 1);
  const property = ui.saved[0];
  assert.equal(property.property_type, 'land');
  assert.equal(property.price, 6900000);
  assert.equal(property.land_size, 795);
  assert.equal(property.district, 'หาดใหญ่');
  assert.equal(property.subdistrict, 'ควนลัง');
  assert.equal(property.published, false);
  assert.equal(property.cover_image, photos[1]);
  assert.deepEqual(Array.from(property.images), photos.slice(1));
  assert.doesNotMatch(JSON.stringify(property), /Private Owner|0999999999|owner-line/);
});

test('missing consignment details never open a blank publishable editor', async () => {
  const ui = await editor(undefined, 'firebase', undefined, undefined, { inquiry_type: 'viewing' });
  assert.equal(nodes(ui.render()).some(node => node.type === 'form'), false);
  assert.match(text(ui.render()), /ไม่พบคำขอฝากขาย/);
});

test('published D1 listings cannot queue media edits until the staff member confirms draft mode', async () => {
  const ui = await editor(existingProperty({ published: true }), 'cloudflare');
  const tree = ui.render();
  assert.ok(button(tree, 'ย้ายเป็นฉบับร่างเพื่อแก้รูป'));
  assert.equal(button(tree, 'เพิ่มรูปจากลิงก์').props.disabled, true);
  assert.equal(nodes(tree).find(node => node.props.id === 'property-image-upload').props.disabled, true);
  assert.equal(nodes(tree).find(node => node.props.title === 'ลบรูปภาพนี้').props.disabled, true);
  await button(tree, 'เพิ่มรูปจากลิงก์').props.onClick();
  assert.equal(ui.saved.length, 0);
});

test('the editor prevents an early save while preparing a new cover and can save after preparation', async () => {
  const ui = await editor(existingProperty({}), 'cloudflare');
  nodes(ui.render()).find(node => node.props.placeholder === 'วางลิงก์รูปทรัพย์ https://…').props.onChange({ target: { value: photo + '2' } });
  const adding = button(ui.render(), 'เพิ่มรูปจากลิงก์').props.onClick();
  await nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved.length, 0);
  await adding;
  await nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved.length, 1);
  assert.deepEqual(Array.from(ui.saved[0].images), [photo, photo + '2']);
  assert.equal(ui.saved[0].cover_image, photo);
});

test('an invalid D1 slug cannot be sent to the catalog', async () => {
  const ui = await editor(existingProperty({ slug: 'spaces in link' }), 'cloudflare');
  await nodes(ui.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(ui.saved.length, 0);
  assert.match(text(ui.render()), /120 ตัวอักษร/);
});
