const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const React = { createElement: (type, props, ...children) => ({ type, props: props || {}, children }) };
const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/components/admin/AdminNavigation.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;

function loadNavigation(env = {}) {
  const moduleUnderTest = { exports: {} };
  vm.runInNewContext(source, {
    module: moduleUnderTest, exports: moduleUnderTest.exports, React, process: { env },
    require(name) {
      if (name === 'next/link') return 'Link';
      if (name === 'lucide-react') return new Proxy({}, { get: (_target, key) => key });
      throw new Error(name);
    },
  });
  return moduleUnderTest.exports;
}

const { default: AdminNavigation, getAdminPageTitle } = loadNavigation();

function nodes(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...node.children.flatMap(nodes)];
}
function render(pathname, role = 'ADMIN', pendingCount = 0, onNavigate = () => {}) {
  return AdminNavigation({ pathname, role, pendingCount, onNavigate });
}

test('streamlined navigation shows all core admin pages directly without collapsed accordions', () => {
  const output = render('/admin/properties/new');
  assert.equal(nodes(output).filter(node => node.type === 'details').length, 0);
  const hrefs = nodes(output).filter(node => node.type === 'Link').map(node => node.props.href);
  assert.deepEqual(hrefs, [
    '/admin',
    '/admin/properties',
    '/admin/inquiries',
    '/admin/automation',
    '/admin/facebook-queue',
    '/admin/portfolio',
    '/admin/agents',
    '/admin/users',
    '/admin/settings',
  ]);
  assert.equal(getAdminPageTitle('/admin/properties/new'), 'เพิ่มหรือแก้ไขทรัพย์');
});

test('nested routes identify the active destination and page title', () => {
  for (const [pathname, destination, title] of [
    ['/admin/settings/line', '/admin/settings', 'ตั้งค่า LINE'],
    ['/admin/properties/new', '/admin/properties', 'เพิ่มหรือแก้ไขทรัพย์'],
  ]) {
    const output = render(pathname);
    const selected = nodes(output).filter(node => node.type === 'Link' && node.props['aria-current']);
    assert.equal(selected.length, 1);
    assert.equal(selected[0].props.href, destination);
    assert.equal(selected[0].props['aria-current'], 'location');
    assert.equal(getAdminPageTitle(pathname), title);
  }
  assert.equal(nodes(render('/admin/automation')).find(node => node.type === 'Link' && node.props.href === '/admin/automation').props['aria-current'], 'page');
  assert.equal(getAdminPageTitle('/admin/automation'), 'ช่วยเขียนโพสต์');
  assert.equal(nodes(render('/admin/facebook-queue')).find(node => node.type === 'Link' && node.props.href === '/admin/facebook-queue').props['aria-current'], 'page');
  assert.equal(getAdminPageTitle('/admin/facebook-queue'), 'คิวโพสต์ Facebook');
  assert.equal(getAdminPageTitle('/admin/profile'), 'โปรไฟล์ของฉัน');
});

test('agent navigation retains inquiry count and hides administrator pages', () => {
  let navigations = 0;
  const output = render('/admin/inquiries', 'AGENT', 12, () => { navigations++; });
  const links = nodes(output).filter(node => node.type === 'Link');
  assert.equal(links.some(node => node.props.href === '/admin/users'), false);
  assert.equal(links.some(node => node.props.href === '/admin/portfolio'), false);
  assert.ok(links.some(node => node.props.href === '/admin/settings'));
  assert.ok(links.some(node => node.props.href === '/admin/facebook-queue'));
  const inquiries = links.find(node => node.props.href === '/admin/inquiries');
  assert.ok(nodes(inquiries).some(node => node.props['aria-label'] === '12 รายการใหม่'));
  inquiries.props.onClick();
  assert.equal(navigations, 1);
});

test('portfolio management is active for administrators and unavailable in static exports', () => {
  const portfolioLink = nodes(render('/admin/portfolio')).find(node => node.type === 'Link' && node.props.href === '/admin/portfolio');
  assert.equal(portfolioLink.props['aria-current'], 'page');
  assert.equal(getAdminPageTitle('/admin/portfolio'), 'จัดการผลงาน');

  const { default: StaticNavigation } = loadNavigation({ NEXT_PUBLIC_STATIC_EXPORT: 'true' });
  const staticNav = StaticNavigation({ pathname: '/admin', role: 'ADMIN', pendingCount: 0, onNavigate() {} });
  assert.equal(nodes(staticNav).some(node => node.type === 'Link' && node.props.href === '/admin/portfolio'), false);
});
