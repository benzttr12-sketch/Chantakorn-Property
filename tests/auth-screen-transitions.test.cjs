const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const tick = () => new Promise(resolve => setImmediate(resolve));
const profile = (id, role = 'USER') => ({ id, role, full_name: `Member ${id}`, email: `${id}@example.invalid`, avatar_url: '' });
const nodes = node => !node || typeof node !== 'object' ? [] : [node, ...(node.children || []).flat(Infinity).flatMap(nodes)];
const text = node => node == null ? '' : typeof node !== 'object' ? String(node) : (node.children || []).flat(Infinity).map(text).join('');

function component(relative, helpers = {}, extras = {}) {
  const hooks = [], effects = [], cleanups = [], destinations = [], listeners = new Map(), timers = new Map();
  let cursor = 0, stateWrites = 0, authListener, timerId = 0;
  const router = { replace: value => destinations.push(['replace', value]), push: value => destinations.push(['push', value]) };
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: initial => {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], next => { stateWrites++; hooks[index] = typeof next === 'function' ? next(hooks[index]) : next; }];
    },
    useCallback: callback => callback,
    useRef: initial => { const index = cursor++; return hooks[index] ||= { current: initial }; },
    useEffect: effect => { const index = cursor++; if (!hooks[index]) { hooks[index] = true; effects.push(effect); } },
  };
  const mocks = {
    react: { ...react, default: react, __esModule: true },
    'next/link': 'Link',
    '@/components/profile/AvatarEditor': 'AvatarEditor',
    '@/lib/admin-read': require('./load-ts.cjs')({ react })('lib/admin-read.ts'),
    'next/image': 'Image',
    'next/navigation': { useRouter: () => router, usePathname: () => '/profile' },
    'lucide-react': new Proxy({}, { get: (_object, name) => String(name) }),
    '@/lib/backend': { dataBackend: 'firebase' },
    '@/lib/firebase/client': { auth: {} },
    '@/lib/store/properties-store': { getFavoriteIds: () => [] },
    'firebase/auth': { onAuthStateChanged: (_auth, listener) => { authListener = listener; return () => {}; } },
    '@/lib/auth-helpers': { getStoredUser: () => null, getCurrentUserProfile: async () => null, linkedAgentCards: async () => [], ...helpers },
    ...extras,
  };
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', relative), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(source, {
    module, exports: module.exports,
    window: {
      scrollY: 0,
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: name => listeners.delete(name),
    },
    setTimeout: callback => { const id = ++timerId; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id),
    require: name => { if (Object.hasOwn(mocks, name)) return mocks[name]; throw new Error(name); },
  });
  return {
    render: (props = {}) => { cursor = 0; return module.exports.default(props); },
    mount: () => { for (const effect of effects.splice(0)) { const cleanup = effect(); if (cleanup) cleanups.push(cleanup); } },
    unmount: () => { for (const cleanup of cleanups.splice(0)) cleanup(); },
    auth: user => authListener(user),
    event: (name, event) => listeners.get(name)?.(event),
    destinations,
    writes: () => stateWrites,
    runTimers: () => { for (const callback of timers.values()) callback(); timers.clear(); },
  };
}

test('Google redirect landing on signup restores staff and member destinations without starting another sign-in', async () => {
  for (const [role, destination] of [['ADMIN', '/admin'], ['AGENT', '/admin'], ['USER', '/favorites']]) {
    const session = deferred();
    const page = component('app/register/page.tsx', {
      getCurrentUserProfile: options => { assert.equal(options.surfaceRedirectError, true); return session.promise; },
      signInWithGoogle: () => { throw new Error('Unexpected duplicate Google flow'); },
    });
    assert.ok(nodes(page.render()).filter(node => node.type === 'button').every(node => node.props.disabled));
    page.mount();
    session.resolve(profile('restored', role));
    await tick();
    assert.deepEqual(page.destinations, [['replace', destination]]);
  }
});

test('signup allows Google retry after session restoration fails and uses replace on success', async () => {
  const page = component('app/register/page.tsx', {
    getCurrentUserProfile: async () => { throw new Error('Session unavailable'); },
    signInWithGoogle: async () => profile('fresh', 'ADMIN'),
  });
  page.render(); page.mount(); await tick();
  const tree = page.render();
  assert.ok(text(tree).includes('Session unavailable'));
  const google = nodes(tree).find(node => node.type === 'button' && node.props.type === 'button');
  assert.equal(google.props.disabled, false);
  await google.props.onClick();
  assert.deepEqual(page.destinations, [['replace', '/admin']]);
});

test('signup ignores a delayed redirect result after leaving the page', async () => {
  const session = deferred();
  const page = component('app/register/page.tsx', { getCurrentUserProfile: () => session.promise });
  page.render(); page.mount(); page.unmount();
  const writes = page.writes();
  session.resolve(profile('old', 'ADMIN')); await tick();
  assert.deepEqual(page.destinations, []);
  assert.equal(page.writes(), writes);
});

test('email registration preserves its success message and delayed destination, and cancels navigation on unmount', async () => {
  for (const leave of [false, true]) {
    const page = component('app/register/page.tsx', { registerWithEmail: async () => profile('new') });
    page.render(); page.mount(); await tick();
    const form = nodes(page.render()).find(node => node.type === 'form');
    await form.props.onSubmit({ preventDefault() {} });
    assert.ok(text(page.render()).includes('สมัครสมาชิกสำเร็จเรียบร้อยแล้ว'));
    assert.deepEqual(page.destinations, []);
    if (leave) page.unmount();
    page.runTimers();
    assert.deepEqual(page.destinations, leave ? [] : [['push', '/favorites']]);
  }
});

for (const relative of ['components/layout/Header.tsx', 'components/profile/ProfileEditor.tsx']) {
  test(`${relative} does not restore a signed-out account after its profile read finishes`, async () => {
    const oldRead = deferred();
    const page = component(relative, { syncFirebaseUserProfile: () => oldRead.promise });
    page.render(); page.mount();
    const pending = page.auth({ uid: 'old' });
    await page.auth(null);
    oldRead.resolve(profile('old', 'ADMIN')); await pending;
    const tree = page.render();
    assert.ok(!text(tree).includes('Member old'));
    assert.ok(!nodes(tree).some(node => node.type === 'input' && node.props.value === 'Member old'));
  });

  test(`${relative} keeps the new account when older reads resolve or reject later`, async () => {
    for (const failOld of [false, true]) {
      const oldRead = deferred(), newRead = deferred();
      const page = component(relative, { syncFirebaseUserProfile: user => user.uid === 'old' ? oldRead.promise : newRead.promise });
      page.render(); page.mount();
      const older = page.auth({ uid: 'old' });
      const newer = page.auth({ uid: 'new' });
      newRead.resolve(profile('new')); await newer;
      if (failOld) oldRead.reject(new Error('Old account lookup failed'));
      else oldRead.resolve(profile('old', 'ADMIN'));
      await older;
      const tree = page.render();
      assert.ok(text(tree).includes('Member new') || nodes(tree).some(node => node.type === 'input' && node.props.value === 'Member new'));
      assert.ok(!text(tree).includes('Member old'));
      assert.ok(!nodes(tree).some(node => node.type === 'input' && node.props.value === 'Member old'));
    }
  });

  test(`${relative} ignores profile completion after unmount`, async () => {
    const read = deferred();
    const page = component(relative, { syncFirebaseUserProfile: () => read.promise });
    page.render(); page.mount();
    const pending = page.auth({ uid: 'old' });
    page.unmount();
    const writes = page.writes();
    read.resolve(profile('old', 'ADMIN')); await pending;
    assert.equal(page.writes(), writes);
  });
}

test('Header does not trust an arbitrary auth-change event to grant its display role', () => {
  const page = component('components/layout/Header.tsx');
  page.render(); page.mount();
  page.event('chantakorn_auth_change', { detail: profile('forged', 'ADMIN') });
  assert.ok(!text(page.render()).includes('Member forged'));
});

test('profile editor defaults to private and only submits changed contact fields for the selected public card', async () => {
  const saved = [];
  let member = { ...profile('A', 'ADMIN'), phone: 'private-phone', line_id: 'old' };
  const page = component('components/profile/ProfileEditor.tsx', {
    syncFirebaseUserProfile: async () => member,
    linkedAgentCards: async () => [{ id: 'card-A', name: 'Public name' }],
    updateCurrentUserProfile: async (fields, options) => {
      saved.push(JSON.parse(JSON.stringify([fields, options])));
      member = { ...member, ...fields };
      return member;
    },
  });
  page.render(); page.mount();
  await page.auth({ uid: 'A' }); await tick();
  const find = predicate => nodes(page.render()).find(predicate);
  const optIn = () => find(n => n.props.type === 'checkbox');
  const submit = () => find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(optIn().props.checked, false);
  find(n => n.props.id === 'profile-facebook-input').props.onChange({ target: { value: ' new-name ' } });
  await submit();
  assert.deepEqual(saved[0], [{ facebook: 'new-name' }, { expectedUserId: 'A', agentId: '' }]);
  find(n => n.type === 'AvatarEditor').props.onChange('data:image/jpeg;base64,YQ==');
  optIn().props.onChange({ target: { checked: true } });
  await submit();
  assert.deepEqual(saved[1], [{ avatar_url: 'data:image/jpeg;base64,YQ==' }, { expectedUserId: 'A', agentId: 'card-A' }]);
  assert.equal(optIn().props.checked, false);
  assert.equal(find(n => n.props.id === 'save-profile-btn').props.disabled, true);
});

test('avatar upload blocks oversized and non-photo files, compresses without a listing watermark and handles errors', async () => {
  const changes = [], busy = [];
  const page = component('components/profile/AvatarEditor.tsx', {}, {
    '@/lib/image-compressor': { compressImageFile: async (file, options) => {
      assert.equal(options.enableWatermark, false);
      assert.ok(options.targetMaxBytes < 500000);
      if (file.name === 'bad.jpg') throw Error('invalid photo');
      return { dataUrl: 'data:image/jpeg;base64,YQ==' };
    } },
  });
  const send = async file => {
    const input = nodes(page.render({ value: '', onChange: value => changes.push(value), onBusy: value => busy.push(value) })).find(n => n.props.type === 'file');
    const target = { files: [file], value: file.name };
    input.props.onChange({ target });
    assert.equal(target.value, '');
    await tick();
  };
  const photo = { name: 'ok.jpg', type: 'image/jpeg', size: 150000 };
  await send({ ...photo, size: 11 * 1024 * 1024 });
  await send({ ...photo, type: 'image/svg+xml' });
  assert.equal(busy.length, 0);
  await send({ ...photo, name: 'bad.jpg' });
  assert.equal(changes.length, 0);
  await send(photo);
  assert.deepEqual(changes, ['data:image/jpeg;base64,YQ==']);
  assert.deepEqual(busy, [true, false, true, false]);
});

test('agent form displays its saved link and accepts LINE-only contacts without made-up ratings', async () => {
  const card = { id: 'card', user_id: 'A', name: 'Public', phone: '', line_id: 'office', title: 'Agent', rating: 0, closedDeals: 0, experienceYears: 0 };
  const member = profile('A', 'ADMIN');
  const saves = [];
  const page = component('app/admin/agents/page.tsx', { getStoredUser: () => member }, {
    '@/lib/store/properties-store': { fetchUsers: async () => [member] },
    '@/lib/store/agents-store': {
      fetchAgents: async () => [card],
      updateAgent: async (...args) => { saves.push(args); return [card]; },
    },
  });
  page.render(); page.mount(); await tick();
  const find = predicate => nodes(page.render()).find(predicate);
  find(n => n.type === 'button' && text(n) === 'แก้ไขข้อมูล').props.onClick();
  assert.equal(find(n => n.props.id === 'linked-member').props.value, 'A');
  assert.equal(find(n => n.props.type === 'checkbox').props.checked, false);
  const metrics = nodes(page.render()).filter(n => n.props.type === 'number');
  assert.equal(metrics.length, 3);
  assert.ok(metrics.every(n => n.props.min === '0'));
  await find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(saves.length, 1);
  assert.equal(saves[0][1].line_id, 'office');
  assert.equal(saves[0][2], false);
});

test('a failed linked card read can be retried without discarding private edits', async () => {
  let tries = 0;
  const page = component('components/profile/ProfileEditor.tsx', {
    syncFirebaseUserProfile: async () => profile('A', 'AGENT'),
    linkedAgentCards: async () => {
      if (++tries === 1) throw Error('offline');
      return [{ id: 'card-A', name: 'Public name' }];
    },
  });
  page.render(); page.mount();
  await page.auth({ uid: 'A' }); await tick();
  const find = predicate => nodes(page.render()).find(predicate);
  find(n => n.props.id === 'profile-facebook-input').props.onChange({ target: { value: 'unsaved' } });
  find(n => n.type === 'button' && text(n) === 'ตรวจสอบบัตรอีกครั้ง').props.onClick();
  await tick();
  assert.equal(find(n => n.props.id === 'profile-facebook-input').props.value, 'unsaved');
  assert.equal(find(n => n.props.type === 'checkbox').props.checked, false);
  assert.equal(tries, 2);
  page.unmount();
});

test('staff can retry the member list, find incomplete records, and see save errors in the editor', async () => {
  const member = { id: 'old', role: 'USER', email: 'name@example.invalid' };
  let reads = 0, writes = 0;
  const request = deferred();
  const page = component('app/admin/users/page.tsx', {}, {
    '@/lib/store/properties-store': {
      fetchUsers: async () => {
        if (++reads === 1) throw Error('offline');
        return [member];
      },
      updateUserProfile: async (_id, values) => {
        writes++;
        assert.equal('email' in values, false);
        return request.promise;
      },
    },
    '@/lib/store/agents-store': {},
  });
  const find = predicate => nodes(page.render()).find(predicate);
  assert.match(text(page.render()), /กำลังโหลดรายชื่อ/);
  page.mount(); await tick();
  assert.doesNotMatch(text(page.render()), /ไม่พบรายชื่อผู้ใช้/);
  await find(n => n.type === 'button' && text(n) === 'โหลดรายชื่ออีกครั้ง').props.onClick();
  await tick();
  assert.doesNotMatch(text(page.render()), /เพิ่มสมาชิก/);
  find(n => n.props.placeholder?.includes('ค้นหาชื่อ')).props.onChange({ target: { value: ' Name@ ' } });
  find(n => n.props.title === 'แก้ไขข้อมูลผู้ใช้').props.onClick();
  assert.equal(find(n => n.props.type === 'email').props.readOnly, true);
  find(n => n.props.placeholder === 'ชื่อ-นามสกุล').props.onChange({ target: { value: 'New name' } });
  const save = find(n => n.type === 'form').props.onSubmit;
  const first = save({ preventDefault() {} });
  await save({ preventDefault() {} });
  assert.equal(writes, 1);
  request.reject(Error('offline')); await first;
  const form = find(n => n.type === 'form');
  assert.match(text(form), /บันทึกข้อมูลผู้ใช้ไม่สำเร็จ/);
  assert.equal(find(n => n.props.placeholder === 'ชื่อ-นามสกุล').props.value, 'New name');
  page.unmount();
});
