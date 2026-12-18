const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the homepage controls with a deterministic public catalog.
async function homepage(rows) {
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
    const nodes = flatten(exports.default());
    effects.splice(0).forEach(fn => fn());
    return nodes;
  }
  render();
  await new Promise(resolve => setImmediate(resolve));
  return {
    cards: () => render().filter(node => node.type === 'Card').map(node => node.props),
    button: prefix => render().find(node => node.type === 'button' && label(node).startsWith(prefix)),
    status: () => label(render().find(node => node.props.role === 'status')),
    requests: () => requests,
  };
}

test('homepage displays nine listings and adds six at a time without reloading or losing featured order', async () => {
  const rows = Array.from({ length: 17 }, (_, id) => ({ id, property_type: 'land', featured: id % 2 === 1 }));
  const ui = await homepage(rows);
  const initial = ui.cards();
  assert.deepEqual(initial.map(card => card.id), [1, 3, 5, 7, 9, 11, 13, 15, 0]);
  assert.equal(initial.filter(card => card.imagePriority).length, 3);
  assert.equal(initial.filter(card => card.featured).length, 8);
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

test('each category has its own remaining count and switching resets the initial selection', async () => {
  const rows = Array.from({ length: 15 }, (_, id) => ({ id, property_type: id < 10 ? 'land' : 'house' }));
  const ui = await homepage(rows);
  ui.button('ดูทรัพย์เพิ่มอีก 6 รายการ').props.onClick();
  assert.equal(ui.cards().length, 15);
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
  assert.equal(ui.cards().length, 9);
  assert.equal(ui.requests(), 1);
});
