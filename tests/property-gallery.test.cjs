const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const load = require('./load-ts.cjs');

function compile(file) {
  return ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
}
const navigationModule = { exports: {} };
vm.runInNewContext(compile('src/lib/gallery-navigation.ts'), { module: navigationModule, exports: navigationModule.exports });
const navigation = navigationModule.exports;

test('gallery navigation wraps and safely handles empty or single-photo listings', () => {
  assert.equal(navigation.wrapImageIndex(5, 5), 0);
  assert.equal(navigation.wrapImageIndex(-1, 5), 4);
  assert.equal(navigation.wrapImageIndex(2, 1), 0);
  assert.equal(navigation.wrapImageIndex(-1, 0), 0);
});
test('swipe detection changes photos only for intentional horizontal gestures', () => {
  const start = { x: 100, y: 100 };
  assert.equal(navigation.swipeImageDelta(start, { x: 40, y: 105 }), 1);
  assert.equal(navigation.swipeImageDelta(start, { x: 165, y: 102 }), -1);
  for (const end of [{ x: 95, y: 101 }, { x: 60, y: 180 }, { x: 40, y: 160 }, { x: NaN, y: 100 }]) {
    assert.equal(navigation.swipeImageDelta(start, end), 0);
  }
});

function nodes(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...node.children.flatMap(nodes)];
}
function text(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  return (Array.isArray(node) ? node : node.children).map(text).join('');
}

function gallery(initialImages = ['https://test/image-1.jpg', 'https://test/image-2.jpg'], env = {}) {
  const hooks = [];
  let cursor = 0;
  let effects = [];
  let props = { id: 'property-1', title: 'Real land', images: initialImages };
  let output;
  const copiedLinks = [];
  const links = load({}, { process: { env } })('lib/property-link.ts');
  const listeners = new Map();
  const elements = new Map();
  const document = { body: { style: { overflow: 'auto' } }, activeElement: null };
  class Element {
    constructor(name) { this.name = name; this.scrollLeft = 0; this.scrollTop = 0; this.scrollWidth = 1000; this.clientWidth = 500; this.scrollHeight = 800; this.clientHeight = 400; }
    focus() { document.activeElement = this; }
    scrollTo(value) { this.lastScroll = value; }
    scrollIntoView() {}
    querySelector() { return new Element('thumb'); }
    querySelectorAll() { return nodes(output).filter(node => node.type === 'button' && !node.props.disabled && nodes(dialog()).includes(node)).map(node => element(node)); }
  }
  const originalFocus = new Element('opener');
  document.activeElement = originalFocus;
  function element(node) {
    const key = node.props['aria-label'] || text(node);
    if (!elements.has(key)) elements.set(key, new Element(key));
    return elements.get(key);
  }
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], value => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value; }];
    },
    useRef(initial) { const index = cursor++; if (!(index in hooks)) hooks[index] = { current: initial }; return hooks[index]; },
    useCallback(callback) { cursor++; return callback; },
    useMemo(factory) { cursor++; return factory(); },
    useEffect(effect, deps) {
      const index = cursor++;
      const previous = hooks[index];
      if (!previous || deps.some((value, i) => value !== previous.deps[i])) effects.push(() => { previous?.cleanup?.(); hooks[index] = { deps, cleanup: effect() }; });
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(compile('src/components/properties/PropertyGallery.tsx'), {
    module, exports: module.exports, console, document, HTMLElement: Element, setTimeout, clearTimeout,
    process: { env },
    navigator: { clipboard: { writeText: async value => { copiedLinks.push(value); } } },
    window: { location: { origin: 'https://site.example', href: 'https://site.example/properties/ขายที่ดิน-ชื่อประกาศยาว' }, addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener: name => listeners.delete(name) },
    require(name) {
      if (name === 'react') return react;
      if (name === 'react-dom') return { createPortal: node => node };
      if (name === 'next/image') return 'img';
      if (name === 'lucide-react') return new Proxy({}, { get: (_target, key) => key });
      if (name === '@/lib/gallery-navigation') return navigation;
      if (name === '@/lib/property-link') return links;
      if (name === '@/lib/cloudflare-media-url') return load({}, { URL, URLSearchParams })('lib/cloudflare-media-url.ts');
      if (name === '@/lib/store/properties-store') return { getFavoriteIds: () => [], toggleFavoriteId: () => true };
      throw Error(name);
    },
  });
  function render(update) {
    if (update) props = { ...props, ...update };
    cursor = 0; effects = [];
    output = module.exports.default(props);
    for (const node of nodes(output)) if (node.props.ref) node.props.ref.current = node.type === 'button' ? element(node) : new Element(node.props.role || 'viewport');
    effects.forEach(effect => effect());
    return output;
  }
  function dialog() { return nodes(output).find(node => node.props.role === 'dialog'); }
  function button(label, within = output) { return nodes(within).find(node => node.type === 'button' && (node.props['aria-label'] === label || text(node).includes(label))); }
  function key(key, shiftKey = false) { const event = { key, shiftKey, target: document.activeElement, preventDefault() { this.prevented = true; } }; listeners.get('keydown')?.(event); return event; }
  function gesture(start, end, within = output) {
    const container = nodes(within).find(node => node.props.onPointerDown);
    const target = { closest: () => null };
    const currentTarget = { scrollLeft: 0, scrollTop: 0, hasPointerCapture: () => false, setPointerCapture() {} };
    container.props.onPointerDown({ isPrimary: true, pointerType: 'touch', pointerId: 1, target, currentTarget, clientX: start.x, clientY: start.y });
    container.props.onPointerUp({ pointerId: 1, currentTarget, clientX: end.x, clientY: end.y });
  }
  render(); render();
  return { render, dialog, button, key, gesture, document, originalFocus, element, copiedLinks };
}

test('sharing from a legacy detail page copies the short property link', async () => {
  const app = gallery();
  app.render({ id: 'ck-rp6nqm' });
  await app.button('แชร์').props.onClick();
  assert.deepEqual(app.copiedLinks, ['https://site.example/properties/CK-RP6NQM']);
});

test('gallery sharing keeps the static site base path and uses the new-listing fallback', async () => {
  const app = gallery(undefined, { NEXT_PUBLIC_BASE_PATH: '/Chantakorn-Property', NEXT_PUBLIC_STATIC_EXPORT: 'true' });
  app.render({ id: 'ck-rp6nqm' });
  await app.button('แชร์').props.onClick();
  assert.deepEqual(app.copiedLinks, ['https://site.example/Chantakorn-Property/properties/detail/?slug=CK-RP6NQM']);
});

test('viewer zoom resets on photo navigation and Escape restores scrolling and opener focus', () => {
  const app = gallery();
  app.button('ดูรูปทั้งหมด').props.onClick(); app.render();
  assert.ok(app.dialog());
  assert.equal(app.document.body.style.overflow, 'hidden');
  app.button('ขยายภาพ 2 เท่า', app.dialog()).props.onClick(); app.render();
  assert.equal(app.button('ย่อภาพให้พอดีจอ', app.dialog()).props['aria-pressed'], true);
  app.key('ArrowRight'); app.render();
  assert.match(text(app.dialog()), /ภาพที่ 2 จาก 2/);
  assert.equal(app.button('ขยายภาพ 2 เท่า', app.dialog()).props['aria-pressed'], false);
  app.key('Escape'); app.render();
  assert.equal(app.dialog(), undefined);
  assert.equal(app.document.body.style.overflow, 'auto');
  assert.equal(app.document.activeElement, app.originalFocus);
});

test('Tab and Shift+Tab stay within the fullscreen viewer controls', () => {
  const app = gallery();
  app.button('ดูรูปทั้งหมด').props.onClick(); app.render();
  const first = app.element(app.button('ขยายภาพ 2 เท่า', app.dialog()));
  const last = app.element(app.button('ดูภาพที่ 2', app.dialog()));
  last.focus(); assert.equal(app.key('Tab').prevented, true); assert.equal(app.document.activeElement, first);
  first.focus(); assert.equal(app.key('Tab', true).prevented, true); assert.equal(app.document.activeElement, last);
});

test('a main-photo swipe changes selection without opening the viewer and a later tap still opens it', () => {
  const app = gallery();
  app.gesture({ x: 120, y: 80 }, { x: 40, y: 85 }); app.render();
  app.button('เปิดภาพ 2 แบบเต็มจอ').props.onClick(); app.render();
  assert.equal(app.dialog(), undefined);
  app.gesture({ x: 100, y: 80 }, { x: 100, y: 80 });
  app.button('เปิดภาพ 2 แบบเต็มจอ').props.onClick(); app.render();
  assert.ok(app.dialog());
});

test('swiping in the viewer cannot suppress the next main-photo click after closing', () => {
  const app = gallery();
  app.button('ดูรูปทั้งหมด').props.onClick(); app.render();
  app.gesture({ x: 120, y: 80 }, { x: 40, y: 85 }, app.dialog()); app.render();
  app.key('Escape'); app.render();
  app.button('เปิดภาพ 2 แบบเต็มจอ').props.onClick(); app.render();
  assert.ok(app.dialog());
});

test('removing gallery photos closes the viewer and never substitutes a stock property', () => {
  const app = gallery();
  app.button('ดูรูปทั้งหมด').props.onClick(); app.render();
  app.render({ images: [] }); const output = app.render();
  assert.equal(app.dialog(), undefined);
  assert.equal(app.document.body.style.overflow, 'auto');
  assert.match(text(output), /ยังไม่มีภาพทรัพย์/);
  assert.equal(nodes(output).filter(node => node.type === 'img').length, 0);
  assert.equal(app.button('ดูรูปทั้งหมด').props.disabled, true);
});

test('gallery skips broken originals, preserves the selected image and retries only on demand', () => {
  const app = gallery(['first.jpg', 'second.jpg', 'third.jpg']);
  const pictures = output => nodes(output).filter(node => node.type === 'img');
  app.button('ดูภาพที่ 2').props.onClick(); app.render();
  app.button('ดูรูปทั้งหมด').props.onClick(); app.render();
  const brokenThumb = pictures(app.dialog()).find(node => node.props.src === 'first.jpg');
  brokenThumb.props.onError();
  brokenThumb.props.onError();
  let output = app.render();
  assert.equal(pictures(app.dialog())[0].props.src, 'second.jpg');
  assert.equal(pictures(output).some(node => node.props.src === 'first.jpg'), false);
  assert.match(text(output), /โหลดไม่ได้ 1 รูป/);
  pictures(app.dialog())[0].props.onError();
  output = app.render();
  assert.equal(pictures(output)[0].props.src, 'third.jpg');
  pictures(output)[0].props.onError();
  app.render(); output = app.render();
  assert.equal(app.dialog(), undefined);
  assert.equal(app.document.body.style.overflow, 'auto');
  assert.equal(pictures(output).length, 0);
  assert.match(text(output), /โหลดรูปทรัพย์ไม่สำเร็จ/);
  app.button('ลองโหลดรูปอีกครั้ง').props.onClick();
  output = app.render();
  assert.equal(pictures(output)[0].props.src, 'first.jpg');
  assert.equal(app.button('ลองโหลดรูปอีกครั้ง'), undefined);
});

test('a broken cover falls back to another photo and failures reset for a new listing', () => {
  const app = gallery(['a.jpg', 'b.jpg']);
  const main = () => nodes(app.render()).find(node => node.type === 'img');
  main().props.onError();
  assert.equal(main().props.src, 'b.jpg');
  app.render({ id: 'another-listing' });
  assert.equal(main().props.src, 'a.jpg');
});

test('published images bypass the optimizer and the media origin is allowed in the image policy', async () => {
  const { default: config } = await import('../next.config.mjs');
  assert.equal(config.images.unoptimized, true);
  const rules = await config.headers();
  const csp = rules.find(rule => rule.source === '/:path*').headers.find(h => h.key === 'Content-Security-Policy');
  assert.match(csp.value, /img-src [^;]*https:\/\/\*\.workers\.dev/);
});
