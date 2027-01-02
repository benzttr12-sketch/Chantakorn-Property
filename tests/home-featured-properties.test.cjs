const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the homepage controls with a deterministic public catalog.
async function homepage(rows, initialProperties) {
  const hooks = [], effects = [];
  let index, requests = 0;
  const react = {
    createElement(type, props, ...children) {
      if (typeof type === 'function') return type(props);
      return { type, props: props || {}, children: children.flat(Infinity) };
    },
    useState(initial) {
      const key = index++;
      if (!(key in hooks)) hooks[key] = initial;
      return [hooks[key], next => { hooks[key] = typeof next === 'function' ? next(hooks[key]) : next; }];
    },
    useMemo: fn => fn(),
    useRef: () => ({ current: null }),
    useEffect(fn, deps) {
      const key = index++;
      if (!hooks[key] || deps.some((dep, i) => dep !== hooks[key][i])) effects.push(fn);
      hooks[key] = deps;
    },
  };
  const mocks = {
    react, 'next/link': 'Link', 'lucide-react': {},
    '@/components/properties/PropertyCard': 'Card',
    '@/lib/store/properties-store': { fetchProperties: async () => { requests++; return rows; } },
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/components/home/FeaturedProperties.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => mocks[name] });
  const flatten = node => node?.children ? [node, ...node.children.flatMap(flatten)] : [];
  const label = node => node?.children ? node.children.map(label).join('') : String(node ?? '');
  function render() {
    index = 0;
    const nodes = flatten(exports.default({ initialProperties }));
    effects.splice(0).forEach(fn => fn());
    return nodes;
  }
  render();
  await new Promise(resolve => setImmediate(resolve));
  return {
    cards: () => render().filter(node => node.type === 'Card').map(node => node.props),
    button: prefix => render().find(node => node.type === 'button' && label(node).startsWith(prefix)),
    status: () => label(render().find(node => node.props.role === 'status')),
    sort: value => render().find(node => node.type === 'select').props.onChange({ target: { value } }),
    requests: () => requests,
  };
}

test('homepage groups featured listings by category and expands into full category pagination without reloading', async () => {
  const rows = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: `h-${i}`, property_type: 'house', featured: i < 2 })),
    ...Array.from({ length: 17 }, (_, i) => ({ id: `l-${i}`, property_type: 'land', featured: i % 2 === 1 })),
  ];
  const ui = await homepage(rows);
  // Default 'all' view shows at most 3 featured-first cards per non-empty category.
  const initial = ui.cards();
  assert.deepEqual(initial.map(card => card.id), ['h-0', 'h-1', 'h-2', 'l-1', 'l-3', 'l-5']);
  assert.equal(initial.filter(card => card.imagePriority).length, 2);
  assert.match(ui.status(), /แยกตามประเภท · 2 ประเภท · ทั้งหมด 22 รายการ/);

  // Clicking category expand button switches to that category's paginated grid (9 -> 15 -> 17).
  ui.button('ดูที่ดินทั้งหมด (17)').props.onClick();
  const landInitial = ui.cards();
  assert.deepEqual(landInitial.map(card => card.id), ['l-1', 'l-3', 'l-5', 'l-7', 'l-9', 'l-11', 'l-13', 'l-15', 'l-0']);
  assert.equal(landInitial.filter(card => card.imagePriority).length, 3);
  assert.match(ui.status(), /แสดง 9 จาก 17 รายการ/);
  ui.button('ดูทรัพย์เพิ่มอีก 6 รายการ').props.onClick();
  assert.equal(ui.cards().length, 15);
  assert.match(ui.status(), /แสดง 15 จาก 17 รายการ/);
  ui.button('ดูทรัพย์เพิ่มอีก 2 รายการ').props.onClick();
  assert.equal(ui.cards().length, 17);
  assert.equal(new Set(ui.cards().map(card => card.id)).size, 17);
  assert.equal(ui.button('ดูทรัพย์เพิ่มอีก'), undefined);
  assert.equal(ui.requests(), 1);
});

test('a server-provided preview starts with real cards, including a valid empty result, without refetching', async () => {
  const ui = await homepage([], [{ id: 'a', property_type: 'land', price: 1500000, facing_direction: 'ทิศเหนือ' }]);
  assert.deepEqual(ui.cards().map(card => card.id), ['a']);
  assert.equal(ui.cards()[0].facingDirection, undefined);
  ui.button('ที่ดิน').props.onClick();
  assert.match(ui.status(), /ที่ดิน · 1 รายการ/);
  assert.equal(ui.requests(), 0);
  const empty = await homepage([{ id: 'b', property_type: 'house' }], []);
  assert.equal(empty.cards().length, 0);
  assert.equal(empty.requests(), 0);
});

test('each category has its own remaining count and switching resets the initial selection', async () => {
  const rows = Array.from({ length: 15 }, (_, id) => ({ id, property_type: id < 10 ? 'land' : 'house' }));
  const ui = await homepage(rows);
  assert.equal(ui.cards().length, 6); // 3 houses + 3 land on grouped 'all' view
  ui.button('ที่ดิน').props.onClick();
  assert.equal(ui.cards().length, 9);
  ui.button('ดูทรัพย์เพิ่มอีก 1 รายการ').props.onClick();
  assert.equal(ui.cards().length, 10);
  assert.ok(ui.cards().every(card => card.type === 'land'));
  ui.button('บ้าน').props.onClick();
  assert.equal(ui.cards().length, 5);
  assert.equal(ui.button('ดูทรัพย์เพิ่มอีก'), undefined);
  ui.button('คอนโด').props.onClick();
  assert.equal(ui.cards().length, 0);
  assert.equal(ui.button('ดูทรัพย์เพิ่มอีก'), undefined);
  ui.button('ดูรายการทั้งหมด').props.onClick();
  assert.equal(ui.cards().length, 6);
  assert.equal(ui.requests(), 1);
});

test('sorting respects the category, keeps unknown prices last and restores the featured order', async () => {
  const ui = await homepage([
    { id: 'a', property_type: 'land', price: 4500000, created_at: '2026-01-02' },
    { id: 'b', property_type: 'land', price: 0, created_at: '2026-02-02' },
    { id: 'c', property_type: 'land', price: 1600000, featured: true, created_at: '2026-01-01' },
    { id: 'd', property_type: 'house', price: 1000000, created_at: '2026-01-07' },
  ]);
  ui.button('ที่ดิน').props.onClick();
  const ids = () => ui.cards().map(card => card.id);
  ui.sort('lowest');
  assert.deepEqual(ids(), ['c', 'a', 'b']);
  ui.sort('highest');
  assert.deepEqual(ids(), ['a', 'c', 'b']);
  ui.sort('newest');
  assert.deepEqual(ids(), ['b', 'a', 'c']);
  ui.sort('featured');
  assert.deepEqual(ids(), ['c', 'a', 'b']);
  assert.equal(ui.requests(), 1);
});

test('homepage previews unique photos, wraps, skips broken media and shows Thai deed units', () => {
  const hooks = [];
  let index;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    useState(initial) {
      const key = index++;
      if (!(key in hooks)) hooks[key] = initial;
      return [hooks[key], next => { hooks[key] = typeof next === 'function' ? next(hooks[key]) : next; }];
    },
    useEffect() {},
  };
  const load = require('./load-ts.cjs')();
  const mocks = {
    react, 'next/link': 'Link', 'next/image': 'Image', 'lucide-react': {},
    '@/components/properties/property-link': { propertyHref: ({ id }) => '/properties/' + id },
    '@/lib/utils': load('lib/utils.ts'), '@/lib/consignment-input': load('lib/consignment-input.ts'),
    '@/lib/store/properties-store': { toggleFavoriteId: id => id === 'one' },
    '@/lib/cloudflare-media-url': load('lib/cloudflare-media-url.ts'),
    '@/components/properties/SendToLineButton': 'Line',
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/components/properties/PropertyCard.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => mocks[name] });
  const flatten = node => node?.children ? [node, ...node.children.flatMap(flatten)] : [];
  function render(homePreview = true, overrides = {}) {
    index = 0;
    return flatten(exports.default({
      id: 'one', title: 'ที่ดิน', status: 'sale', district: 'หาดใหญ่', province: 'สงขลา', price: 6900000,
      type: 'land', landSize: 795, coverImage: '/cover', images: ['/cover', '/two', '/three', '/two'], homePreview, ...overrides,
    }));
  }
  const photo = () => render().find(node => node.type === 'Image')?.props;
  const arrow = (label, home = true) => render(home).find(node => node.props['aria-label']?.startsWith(label));
  const text = rows => rows.flatMap(node => node.children).filter(child => typeof child === 'string').join(' ').replace(/\s+/g, ' ');
  assert.match(text(render()), /ขาย · ที่ดิน/);
  assert.match(text(render()), /฿6,900,000/);
  assert.match(text(render(true, { status: 'rent', price: 12500 })), /฿12,500 \/ เดือน/);
  assert.match(text(render(true, { price: 0 })), /สอบถามราคา/);
  assert.doesNotMatch(text(render(false)), /ขาย · ที่ดิน/);
  assert.doesNotMatch(text(render(false, { facingDirection: 'ทิศตะวันตกเฉียงเหนือ' })), /ทิศตะวันตกเฉียงเหนือ|☯/);
  // Only the favorite toggle is needed on both the home and standard cards.
  const toggles = home => render(home).filter(node => node.type === 'button' && 'aria-pressed' in node.props);
  for (const home of [true, false]) {
    assert.deepEqual(toggles(home).map(node => node.props['aria-label']), ['บันทึกในรายการโปรด']);
  }
  toggles(true)[0].props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.equal(toggles(true)[0].props['aria-pressed'], true);
  assert.equal(toggles(true)[0].props['aria-label'], 'ลบออกจากรายการโปรด');
  assert.equal(arrow('รูปถัดไป', false), undefined);
  assert.equal(photo().src, '/cover');
  assert.ok(render().some(node => node.children.includes('1 ไร่ 3 งาน 95 ตร.ว.')));
  arrow('รูปก่อนหน้า').props.onClick();
  assert.equal(photo().src, '/three');
  arrow('รูปถัดไป').props.onClick();
  assert.equal(photo().src, '/cover');
  arrow('รูปถัดไป').props.onClick();
  assert.equal(photo().src, '/two');
  photo().onError();
  assert.equal(photo().src, '/three');
  photo().onError();
  assert.equal(photo().src, '/cover');
  assert.equal(arrow('รูปถัดไป'), undefined);
  photo().onError();
  assert.equal(photo(), undefined);
  assert.ok(render().some(node => node.props.href === '/properties/one'));
});


test('home search keeps type and location, resets the price on rent and links consignment to the team', () => {
  const state = [];
  let index, url;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    useState(initial) {
      const key = index++;
      if (!(key in state)) state[key] = initial;
      return [state[key], value => { state[key] = value; }];
    },
  };
  const mocks = {
    react, 'next/link': 'Link', 'lucide-react': {},
    'next/navigation': { useRouter: () => ({ push: next => { url = next; } }) },
    '@/data/locations': { DISTRICTS_LIST: ['หาดใหญ่'] },
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/components/home/FloatingSearchBox.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, React: react, URLSearchParams, require: name => mocks[name] });
  const flatten = node => node?.children ? [node, ...node.children.flatMap(flatten)] : [];
  function render() {
    index = 0;
    return flatten(exports.default());
  }
  const select = (id, value) => render().find(node => node.props.id === 'home-search-' + id).props.onChange({ target: { value } });
  const tab = label => render().find(node => node.type === 'button' && node.children.includes(label)).props.onClick();
  function search() {
    render().find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
    const parsed = new URL(url, 'https://example.test');
    assert.equal(parsed.pathname, '/properties');
    return Object.fromEntries(parsed.searchParams);
  }
  select('type', 'house');
  select('district', 'หาดใหญ่');
  select('budget', '3500000');
  assert.deepEqual(search(), { status: 'sale', type: 'house', district: 'หาดใหญ่', maxPrice: '3500000' });
  tab('เช่า');
  assert.deepEqual(search(), { status: 'rent', type: 'house', district: 'หาดใหญ่' });
  tab('ขายฝาก / จำนอง');
  assert.equal(render().some(node => node.type === 'form'), false);
  assert.ok(render().some(node => node.type === 'Link' && node.props.href === '/sell'));
});
