const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/components/home/HeroSection.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
}).outputText;

function mount(properties = []) {
  let frame, effect, current = 0, category, ref;
  const window = Object.assign(new EventTarget(), {
    scrollY: 0, scrollTo: ({ top }) => scroll(top),
  });
  const track = {
    offsetHeight: 1650, style: { setProperty() {} },
    getBoundingClientRect: () => ({ top: 102 - window.scrollY }),
  };
  const stage = { offsetHeight: 650 };
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    useState: () => [current, next => { current = next; }],
    useRef: () => ({ current: ref++ ? stage : track }),
    useEffect: cb => { effect = cb; },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports, React, window, process: { env: {} }, getComputedStyle: () => ({ top: '65px' }),
    requestAnimationFrame(cb) { frame = cb; return 1; }, cancelAnimationFrame() { frame = null; },
    require: name => name === 'react' ? React : { default: {} },
  });
  const flatten = node => node?.children ? [node, ...node.children.flatMap(flatten)] : [];
  function render() {
    ref = 0;
    return flatten(exports.default({ properties, onCategory: value => { category = value; } }));
  }
  function scroll(y) {
    window.scrollY = y;
    window.dispatchEvent(new Event('scroll'));
    const update = frame;
    frame = null;
    update?.();
  }
  render();
  const cleanup = effect();
  return {
    track, scroll, cleanup, render,
    active: () => render().find(node => node.props['data-active'])?.props['data-scene'],
    videoActive: () => render().find(node => node.props.videoSrc).props.active,
    category: () => category,
  };
}

test('scrolling and chapter navigation share the measured sticky range, in both directions', () => {
  const ui = mount();
  assert.equal(ui.active(), 'all');
  assert.equal(ui.videoActive(), true);
  ui.scroll(270);
  assert.equal(ui.active(), 'all');
  ui.scroll(537);
  assert.equal(ui.active(), 'house');
  assert.equal(ui.videoActive(), false);
  ui.scroll(2000);
  assert.equal(ui.active(), 'land');
  ui.scroll(600);
  assert.equal(ui.active(), 'house');
  const buttons = ui.render().filter(node => node.type === 'button');
  buttons[0].props.onClick();
  assert.equal(ui.active(), 'all');
  assert.equal(ui.videoActive(), true);
  buttons[2].props.onClick();
  assert.equal(ui.active(), 'land');
  // A short viewport lets all three chapters flow normally.
  ui.track.offsetHeight = 650;
  ui.scroll(1200);
  assert.equal(ui.active(), 'all');
  ui.cleanup();
});

test('chapter actions filter the same catalog and featured examples respect location and sale status', () => {
  const house = { id: 'a', property_type: 'house', status: 'sale', district: 'หาดใหญ่' };
  const land = { id: 'b', property_type: 'land', status: 'sale', province: 'สงขลา' };
  const ui = mount([
    { ...house, id: 'rent', featured: true, status: 'rent' },
    { ...land, id: 'other', featured: true, province: 'ตรัง' },
    house, land, { ...land, id: 'featured', featured: true },
  ]);
  assert.deepEqual(ui.render().filter(node => node.props.property).map(node => node.props.property.id), ['a', 'featured']);
  const actions = ui.render().filter(node => node.props.href === '#home-properties');
  assert.equal(actions.length, 3);
  actions[2].props.onClick();
  assert.equal(ui.category(), 'land');
  actions[1].props.onClick();
  assert.equal(ui.category(), 'house');
  actions[0].props.onClick();
  assert.equal(ui.category(), 'all');
  ui.cleanup();
});
