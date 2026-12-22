const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');
const loader = require('./load-ts.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const nodes = node => !node || typeof node !== 'object' ? [] : [node, ...(node.children || []).flat(Infinity).flatMap(nodes)];
const text = node => node == null ? '' : typeof node !== 'object' ? String(node) : (node.children || []).flat(Infinity).map(text).join('');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

// Render the actual route components with synthetic data and explicitly ordered responses.
function screen(file, data, query = '') {
  const params = new URLSearchParams(query);
  const hooks = [], effects = [], timers = new Map(), destinations = [];
  let cursor = 0, timer = 0;
  const schedule = fn => { timers.set(++timer, fn); return timer; };
  const cancel = id => timers.delete(id);
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) {
      const slot = cursor++;
      if (!(slot in hooks)) hooks[slot] = typeof initial === 'function' ? initial() : initial;
      return [hooks[slot], next => { hooks[slot] = typeof next === 'function' ? next(hooks[slot]) : next; }];
    },
    useRef(initial) { return hooks[cursor++] ||= { current: initial }; },
    useCallback(fn, deps) {
      const slot = cursor++;
      if (!hooks[slot] || deps.some((d, i) => d !== hooks[slot].deps[i])) hooks[slot] = { fn, deps };
      return hooks[slot].fn;
    },
    useEffect(fn, deps) {
      const slot = cursor++, old = hooks[slot];
      if (!old || !deps || deps.some((d, i) => d !== old.deps[i])) {
        effects.push(() => { old?.cleanup?.(); hooks[slot] = { deps, cleanup: fn() }; });
      }
    },
  };
  const mocks = {
    react: { ...react, default: react, __esModule: true },
    'next/navigation': { useSearchParams: () => params, useRouter: () => ({ replace: url => destinations.push(url) }) },
    'next/link': 'Link', 'next/dynamic': () => 'Dynamic',
    'lucide-react': new Proxy({}, { get: (_, key) => String(key) }),
    '@/components/admin/CollapsiblePropertyCard': 'PropertyCard',
    '@/components/admin/StaffPropertyImage': 'Photo',
    '@/components/admin/AdminMonthlyActivity': 'Monthly',
    '@/lib/format-code': {}, '@/lib/backend': { dataBackend: 'firebase' },
    '@/lib/store/properties-store': data, '@/lib/auth-helpers': data,
    '@/lib/cloudflare-properties': { useCloudflarePropertyBackend: true },
    '@/lib/cloudflare-property-preview': {},
    '@/lib/admin-read': loader({ react })('lib/admin-read.ts'),
    '@/lib/admin-operations': loader()('lib/admin-operations.ts'),
    '@/lib/utils': { DISTRICTS_LIST: [], formatPropertyCode: id => id, formatPrice: price => String(price), propertyHref: () => '#' },
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/app', file, 'page.tsx'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, URLSearchParams, setTimeout: schedule, clearTimeout: cancel,
    window: { setTimeout: schedule, clearTimeout: cancel },
    require: name => { if (!Object.hasOwn(mocks, name)) throw Error(name); return mocks[name]; },
  });
  const outer = module.exports.default;
  const route = file === 'admin' ? outer : nodes(outer()).find(node => typeof node.type === 'function').type;
  return {
    render() {
      cursor = 0;
      const tree = route();
      effects.splice(0).forEach(fn => fn());
      return tree;
    },
    flush() { const pending = Array.from(timers.values()); timers.clear(); pending.forEach(fn => fn()); },
    destinations,
  };
}

test('the dashboard still shows the catalog and retries only the failed inquiry source', async () => {
  let reads = 0, fail = true;
  const app = screen('admin', {
    fetchAdminCatalog: async () => { reads++; return [{ id: 'one', title: 'Example lot', price: 200, published: true }]; },
    fetchInquiries: async () => { if (fail) throw Error('offline'); return []; },
  });
  app.render(); await tick();
  const tree = app.render();
  assert.match(text(tree), /Example lot/);
  assert.match(text(tree), /โหลดรายชื่อลูกค้าไม่สำเร็จ/);
  fail = false;
  nodes(tree).find(n => n.type === 'button' && text(n) === 'โหลดรายชื่อลูกค้าอีกครั้ง').props.onClick();
  await tick();
  assert.match(text(app.render()), /ยังไม่มีรายการผู้ติดต่อ/);
  assert.equal(reads, 1);
});

test('an older search cannot replace the newest filtered listings or their tab total', async () => {
  const first = deferred(), second = deferred();
  const page = id => ({ data: [{ id, title: 'Example ' + id }], nextCursor: null, total: 27, counts: { all: 27, draft: 1 } });
  const ui = screen('admin/properties', { fetchAdminPropertiesPage: q => q.searchQuery ? second.promise : first.promise }, 'filter=draft');
  const tree = ui.render(); ui.flush();
  nodes(tree).find(n => n.props.id === 'admin-property-search').props.onChange({ target: { value: 'new' } });
  ui.render(); ui.flush();
  second.resolve(page('new')); await tick();
  first.resolve(page('old')); await tick();
  const final = ui.render();
  assert.equal(nodes(final).find(n => n.type === 'PropertyCard').props.property.id, 'new');
  assert.match(text(final), /แสดง 1 จาก 1 รายการ/);
});

test('login recovers from timeout and ignores the earlier pending session', async () => {
  const earlier = deferred();
  let attempts = 0;
  const ui = screen('login', {
    getCurrentUserProfile: async () => ++attempts === 1 ? earlier.promise : { role: 'ADMIN' },
  }, 'redirect=%2Fadmin%2Fproperties%3Ffilter%3Ddraft');
  ui.render(); ui.flush();
  const retry = nodes(ui.render()).find(n => n.type === 'button' && text(n) === 'ตรวจสอบอีกครั้ง');
  retry.props.onClick(); ui.render(); await tick();
  earlier.resolve({ role: 'USER' }); await tick();
  assert.deepEqual(ui.destinations, ['/admin/properties?filter=draft']);
});
