const assert = require('node:assert/strict');
const test = require('node:test');
const loader = require('./load-ts.cjs');

const published = {
  id: 'published',
  title: 'ผลงานเผยแพร่',
  description: 'รายละเอียดตัวอย่างสำหรับหน้าเว็บไซต์',
  completedOn: '2026-12-03',
  published: true,
};
const draft = { ...published, id: 'draft', title: 'ฉบับร่าง', published: false };

function request({ admin = false, token, body } = {}) {
  const url = new URL('/api/portfolio', 'https://example.com');
  if (admin) url.searchParams.set('admin', '1');
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (body === undefined) return new Request(url, { headers });
  headers.set('Content-Type', 'application/json');
  return new Request(url, { method: 'PUT', headers, body: JSON.stringify(body) });
}

function fixture({ env, initial = { revision: 3, items: [published, draft] } } = {}) {
  const accounts = {
    admin: { role: 'ADMIN', emailVerified: true },
    agent: { role: 'AGENT', emailVerified: true },
    customer: { role: 'USER', emailVerified: true },
    unverified: { role: 'ADMIN', emailVerified: false },
    disabled: { role: 'ADMIN', emailVerified: true, disabled: true },
  };
  let state = structuredClone(initial);
  let queue = Promise.resolve();
  const storage = { calls: 0, writes: 0 };

  function snapshot() {
    return { exists: state !== null, data: () => structuredClone(state) };
  }

  const document = { async get() { return snapshot(); } };
  const db = {
    collection(name) {
      assert.equal(name, 'server_public_portfolio');
      return {
        doc(id) {
          assert.equal(id, 'v1');
          return document;
        },
      };
    },
    runTransaction(update) {
      // A transaction sees the previous committed revision even when two saves arrive together.
      const operation = queue.then(async () => {
        let next;
        const result = await update({
          async get(ref) {
            assert.equal(ref, document);
            return snapshot();
          },
          set(ref, value) {
            assert.equal(ref, document);
            next = structuredClone(value);
          },
        });
        if (next !== undefined) {
          state = next;
          storage.writes++;
        }
        return result;
      });
      queue = operation.catch(() => undefined);
      return operation;
    },
  };

  const load = loader({
    '@/lib/server-firestore': { serverFirestore() { storage.calls++; return db; } },
  }, {
    process: { env: {
      VERCEL_ENV: 'production',
      NEXT_PUBLIC_DATA_BACKEND: 'firebase',
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-portfolio',
      NEXT_PUBLIC_FIREBASE_API_KEY: 'fixture-key',
      ...env,
    } },
    async fetch(input, options) {
      const url = new URL(input);
      if (url.hostname === 'identitytoolkit.googleapis.com') {
        assert.equal(url.pathname, '/v1/accounts:lookup');
        const { idToken } = JSON.parse(options.body);
        const account = accounts[idToken];
        if (!account) return new Response(null, { status: 401 });
        return Response.json({ users: [{ localId: idToken, emailVerified: account.emailVerified, disabled: account.disabled }] });
      }
      assert.equal(url.hostname, 'firestore.googleapis.com');
      const token = options.headers.Authorization.slice('Bearer '.length);
      assert.match(url.pathname, /^\/v1\/projects\/demo-portfolio\/databases\/[^/]+\/documents\/profiles\//);
      assert.equal(url.pathname.split('/').at(-1), token);
      return Response.json({ fields: { role: { stringValue: accounts[token].role } } });
    },
  });

  return { api: load('app/api/portfolio/route.ts'), storage };
}

test('the public API returns only published portfolio items and keeps responses out of shared caches', async () => {
  const { api } = fixture({ initial: { revision: 3, items: [draft, { ...published, note: 'internal fixture' }] } });
  const response = await api.GET(request());
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Cache-Control'), /\bno-store\b/);
  assert.deepEqual(await response.json(), { items: [published] });
});

test('only an enabled and verified administrator can read drafts or save', async () => {
  const { api, storage } = fixture();
  const body = { revision: 3, items: [published] };

  for (const [token, status] of [[undefined, 401], ['expired', 401], ['customer', 403], ['agent', 403], ['unverified', 403], ['disabled', 403]]) {
    const read = await api.GET(request({ admin: true, token }));
    assert.equal(read.status, status, token);
    assert.match(read.headers.get('Cache-Control'), /\bno-store\b/);
    assert.equal((await api.PUT(request({ token, body }))).status, status, token);
  }
  assert.equal(storage.calls, 0);

  const response = await api.GET(request({ admin: true, token: 'admin' }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Cache-Control'), /\bno-store\b/);
  assert.deepEqual(await response.json(), { revision: 3, items: [published, draft], readOnly: false });
});

test('invalid portfolio fields are rejected before storage is accessed', async () => {
  const { api, storage } = fixture();

  for (const items of [[{ ...published, completedOn: '2026-02-30' }], [{ ...published, title: '   ' }], [{ ...published, published: 'yes' }], [published, published]]) {
    const response = await api.PUT(request({ token: 'admin', body: { revision: 3, items } }));
    assert.equal(response.status, 400);
  }
  assert.equal(storage.calls, 0);
});

test('preview, development and local mode use a read-only fixture and never open the portfolio datastore', async () => {
  for (const env of [{ VERCEL_ENV: 'preview' }, { VERCEL_ENV: undefined }, { NEXT_PUBLIC_DATA_BACKEND: 'local' }]) {
    const { api, storage } = fixture({ env });
    const response = await api.GET(request({ admin: true, token: 'admin' }));
    assert.equal(response.status, 200);
    const fixtureState = await response.json();
    assert.equal(fixtureState.readOnly, true);
    assert.equal(fixtureState.revision, 0);
    assert.equal(fixtureState.items.length, 1);
    assert.equal((await api.PUT(request({ token: 'admin', body: fixtureState }))).status, 403);
    assert.equal(storage.calls, 0);
  }
});

test('the first save starts at revision zero and later saves cannot overwrite a newer revision', async () => {
  const { api, storage } = fixture({ initial: null });
  const save = (revision, items) => api.PUT(request({ token: 'admin', body: { revision, items } }));
  const initial = await api.GET(request({ admin: true, token: 'admin' }));
  assert.equal((await initial.json()).revision, 0);
  assert.equal(storage.writes, 0);

  const saved = await save(0, [published, draft]);
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { revision: 1, items: [published, draft] });

  const responses = await Promise.all([save(1, [draft]), save(1, [])]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  const newest = await responses.find(response => response.ok).json();
  const adminRead = await api.GET(request({ admin: true, token: 'admin' }));
  assert.deepEqual(await adminRead.json(), { ...newest, readOnly: false });
  assert.equal(newest.revision, 2);
  assert.equal(storage.writes, 2);

  const publicRead = await api.GET(request());
  assert.deepEqual(await publicRead.json(), { items: [] });
});

test('repeated public portfolio reads reuse in-memory cache while admin reads remain live', async () => {
  const { api, storage } = fixture();
  const [first, second] = await Promise.all([api.GET(request()), api.GET(request())]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(storage.calls, 1);
  const third = await api.GET(request());
  assert.equal(third.status, 200);
  assert.equal(storage.calls, 1);
  const adminRead = await api.GET(request({ admin: true, token: 'admin' }));
  assert.equal(adminRead.status, 200);
  assert.equal(storage.calls, 2);
});
