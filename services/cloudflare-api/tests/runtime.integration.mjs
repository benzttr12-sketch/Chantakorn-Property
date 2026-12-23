import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

// Fully local workerd + actual D1/R2 bindings. All external requests are intercepted;
// these synthetic Firebase identities can never authenticate against a real project.
test('local Worker HTTP / D1 / R2 / Firebase authorization contract', async t => {
  const project = 'chantakorn-runtime-test';
  const origin = 'https://admin.example.test';
  const uid = 'synthetic-admin';
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'local-test', alg: 'RS256', use: 'sig' };
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ email_verified: true, auth_time: now - 60 })
    .setProtectedHeader({ alg: 'RS256', kid: 'local-test' })
    .setIssuer(`https://securetoken.google.com/${project}`).setAudience(project)
    .setSubject(uid).setIssuedAt(now - 30).setExpirationTime(now + 600).sign(privateKey);
  let account = { localId: uid, disabled: false, emailVerified: true, validSince: '0' };
  let lookupFailure = false;
  let publicationRace = null;
  let observedPropertyPuts = 0;
  // The wrapper changes only this local test's binding. Its callback pauses the
  // real R2 put before the app's conditional metadata insert, allowing a precise
  // publication race without adding test-only hooks to production routes.
  const bundled = await build({ stdin: { resolveDir: process.cwd(), contents: `
    import app from './src/index.ts';
    export default { async fetch(request, env, context) {
      if (request.headers.get('X-Test-Observe-Property-Put') === 'true') {
        const bucket = env.PROPERTY_MEDIA;
        const wrapped = new Proxy(bucket, { get(target, name) {
          if (name === 'put') return async (...args) => {
            const result = await target.put(...args);
            await fetch('https://local-r2-test.invalid/after-put', {
              method: 'POST', body: JSON.stringify({ key: args[0] }),
            });
            return result;
          };
          const value = Reflect.get(target, name, target);
          return typeof value === 'function' ? value.bind(target) : value;
        } });
        return app.fetch(request, { ...env, PROPERTY_MEDIA: wrapped }, context);
      }
      return app.fetch(request, env, context);
    } };
  ` }, bundle: true, write: false,
    format: 'esm', platform: 'browser', target: 'es2022' });
  // The pure sweep module is bundled separately so the test can call it with the
  // real local D1/R2 bindings; the scheduled wrapper only adds opt-in/logging.
  const sweepBundle = await build({ stdin: { resolveDir: process.cwd(),
    contents: "export { sweepPropertyMediaOrphans } from './src/media-orphan-sweep.ts';" },
    bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'es2022' });
  const { sweepPropertyMediaOrphans: sweep } = await import('data:text/javascript;base64,' +
    Buffer.from(sweepBundle.outputFiles[0].text).toString('base64'));
  assert.equal(typeof sweep, 'function', 'sweep module must load from its esbuild bundle');
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: bundled.outputFiles[0].text, compatibilityDate: '2026-10-01',
    d1Databases: ['DB'], r2Buckets: ['PROPERTY_MEDIA', 'PRIVATE_MEDIA'],
    bindings: { ALLOWED_ORIGIN: origin, FIREBASE_PROJECT_ID: project,
      FIREBASE_WEB_API_KEY: 'synthetic-key-for-local-tests-only',
      PUBLIC_CATALOG_CACHE_ENABLED: 'true', PROPERTY_WRITES_ENABLED: 'true', PROPERTY_PUBLICATION_ENABLED: 'false',
      MEDIA_WRITES_ENABLED: 'true', MEDIA_SWEEP_ENABLED: 'true', MEDIA_UPLOAD_SESSIONS_REQUIRED: 'false' },
    outboundService: async request => {
      const url = new URL(request.url);
      if (url.origin === 'https://local-r2-test.invalid' && url.pathname === '/after-put') {
        assert.equal(request.method, 'POST');
        const { key } = await request.json();
        assert.ok(await publicBucket.head(key), 'the R2 object must exist before the callback');
        observedPropertyPuts++;
        if (publicationRace) {
          assert.ok(key.startsWith('properties/' + publicationRace.ownerId + '/'));
          await db.prepare('UPDATE properties SET published=1 WHERE id=?').bind(publicationRace.ownerId).run();
          publicationRace.objectKey = key;
        }
        return new Response(null, { status: 204 });
      }
      if (url.origin === 'https://www.googleapis.com' &&
          url.pathname === '/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
        return Response.json({ keys: [jwk] });
      if (url.origin === 'https://identitytoolkit.googleapis.com' && url.pathname === '/v1/accounts:lookup') {
        assert.equal(request.method, 'POST');
        assert.equal((await request.json()).idToken, token);
        return lookupFailure ? new Response('', { status: 503 }) : Response.json({ users: [account] });
      }
      throw new Error('Unexpected external request: ' + url.origin);
    },
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('DB');
  for (const file of (await readdir('migrations')).filter(x => x.endsWith('.sql')).sort()) {
    const source = (await readFile('migrations/' + file, 'utf8')).replace(/^\s*--(?!> statement-breakpoint).*$/gm, '');
    const statements = source.includes('--> statement-breakpoint')
      ? source.split('--> statement-breakpoint') : source.split(';');
    for (const statement of statements.map(x => x.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean))
      await db.prepare(statement).run();
  }
  const headers = { Authorization: 'Bearer ' + token, Origin: origin, 'Content-Type': 'application/json' };
  const fetchApi = (path, options) => mf.dispatchFetch('https://worker.example.test' + path, options);
  const insertProperty = async (id, slug, published, deleted = null) => db.prepare(
    'INSERT INTO properties (id,code,slug,title,property_type,status,price,province,district,published,deleted_at,internal_notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).bind(id, 'CK-' + slug, slug, 'Synthetic listing ' + slug, 'house', 'sale', 500000,
    'เธเธฃเธธเธเน€เธ—เธเธกเธซเธฒเธเธเธฃ', 'เธเธฒเธเธฃเธฑเธ', published, deleted, 'PRIVATE-SYNTHETIC-NOTE',
    '2026-10-20T00:00:00.000Z', '2026-10-20T00:00:00.000Z').run();
  const publicId = '00000000-0000-4000-8000-000000000001';
  const draftId = '00000000-0000-4000-8000-000000000002';
  const deletedId = '00000000-0000-4000-8000-000000000003';
  const mediaId = '00000000-0000-4000-8000-000000000010';
  const privateId = '00000000-0000-4000-8000-000000000011';
  const inquiryId = '00000000-0000-4000-8000-000000000020';

  await t.test('fresh migrations contain zero old listings', async () => {
    const response = await fetchApi('/v1/properties');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: [], next_cursor: null });
  });
  await insertProperty(publicId, 'published', 1);
  await insertProperty(draftId, 'draft', 0);
  await insertProperty(deletedId, 'deleted', 1, '2026-10-20T00:00:00.000Z');
  await insertProperty('00000000-0000-4000-8000-000000000004', 'published-two', 1);
  await db.prepare('INSERT INTO profiles(uid,full_name,role,created_at,updated_at) VALUES (?,?,?,?,?)')
    .bind(uid, 'Synthetic staff', 'ADMIN', '2026-10-20', '2026-10-20').run();
  await db.prepare('INSERT INTO inquiries(id,name,created_at,updated_at) VALUES (?,?,?,?)')
    .bind(inquiryId, 'SYNTHETIC CUSTOMER', '2026-10-20', '2026-10-20').run();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWM4IafxHwAEzgIOn8aNIQAAAABJRU5ErkJggg==', 'base64');
  // A structurally valid PNG carrying a private tEXt chunk: the upload must be
  // rejected before any R2 write instead of storing camera/editor metadata.
  const metadataPng = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
    const crc = buffer => { let c = 0xffffffff; for (const byte of buffer) c = table[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const parts = []; let i = 8;
    while (i + 12 <= png.length) { const length = png.readUInt32BE(i); parts.push(png.subarray(i, i + 12 + length)); i += 12 + length; }
    const data = Buffer.from('Comment\0synthetic metadata', 'latin1'); const type = Buffer.from('tEXt', 'ascii');
    const chunk = Buffer.alloc(12 + data.length);
    chunk.writeUInt32BE(data.length, 0); type.copy(chunk, 4); data.copy(chunk, 8);
    chunk.writeUInt32BE(crc(Buffer.concat([type, data])), 8 + data.length);
    return Buffer.concat([png.subarray(0, 8), ...parts.slice(0, -1), chunk, parts[parts.length - 1]]);
  })();
  const publicBucket = await mf.getR2Bucket('PROPERTY_MEDIA');
  const privateBucket = await mf.getR2Bucket('PRIVATE_MEDIA');
  await publicBucket.put('properties/published/test.png', png);
  await privateBucket.put('inquiries/private/test.png', png);
  await db.prepare('INSERT INTO property_media(id,property_id,object_key,public_url,content_type,byte_size,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(mediaId, publicId, 'properties/published/test.png', '/v1/media/properties/' + mediaId, 'image/png', png.length, '2026-10-20').run();
  await db.prepare('INSERT INTO inquiry_media(id,inquiry_id,object_key,content_type,byte_size,created_at) VALUES (?,?,?,?,?,?)')
    .bind(privateId, inquiryId, 'inquiries/private/test.png', 'image/png', png.length, '2026-10-20').run();

  await t.test('public SQL filters and cursor pagination exclude private fields', async () => {
    const first = await fetchApi('/v1/properties?limit=1');
    assert.equal(first.headers.get('Cache-Control'), 'no-store');
    const a = await first.json();
    const b = await (await fetchApi('/v1/properties?limit=1&cursor=' + encodeURIComponent(a.next_cursor))).json();
    assert.equal(a.data.length, 1); assert.equal(b.data.length, 1);
    assert.notEqual(a.data[0].id, b.data[0].id); assert.equal(b.next_cursor, null);
    assert.deepEqual([a.data[0].id, b.data[0].id].sort(), [publicId, '00000000-0000-4000-8000-000000000004']);
    assert.equal(JSON.stringify([a, b]).includes('PRIVATE-SYNTHETIC-NOTE'), false);
    assert.equal((await fetchApi('/v1/properties/draft')).status, 404);
    assert.equal((await fetchApi('/v1/properties/deleted')).status, 404);
    assert.equal((await fetchApi('/v1/properties?limit=999')).status, 400);
  });
  await t.test('all catalog sorts paginate globally with ties and full server filters', async () => {
    const extraIds = ['00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000032'];
    for (const [i, id] of extraIds.entries()) {
      await insertProperty(id, 'search-' + i, 1);
      await db.prepare('UPDATE properties SET price=?,featured=?,bedrooms=?,bathrooms=?,features_json=?,video_url=?,subdistrict=? WHERE id=?')
        .bind((i + 1) * 100, i, i + 1, i + 1, JSON.stringify(['เธชเธฃเธฐเธงเนเธฒเธขเธเนเธณ', 'เธชเธงเธ']), 'https://example.test/video', 'เธ—เธ”เธชเธญเธ', id).run();
    }
    try {
      for (const sort of ['newest', 'price_asc', 'price_desc', 'popular']) {
        let cursor = null;
        const seen = [];
        do {
          const params = new URLSearchParams({ limit: '1', sortBy: sort });
          if (cursor) params.set('cursor', cursor);
          const response = await fetchApi('/v1/properties?' + params);
          assert.equal(response.status, 200);
          const page = await response.json();
          seen.push(...page.data); cursor = page.next_cursor;
          assert.ok(seen.length <= 4, 'cursor must terminate');
        } while (cursor);
        assert.equal(new Set(seen.map(x => x.id)).size, 4);
        if (sort === 'price_asc') assert.deepEqual(seen.map(x => x.price), [100, 200, 500000, 500000]);
        if (sort === 'price_desc') assert.deepEqual(seen.map(x => x.price), [500000, 500000, 200, 100]);
        if (sort === 'popular') assert.deepEqual(seen.map(x => x.featured), [true, false, false, false]);
      }
      const params = new URLSearchParams({ bedrooms: '2', bathrooms: '2', hasVideo: 'true', featured: 'true',
        subdistrict: 'เธ—เธ”', searchQuery: 'search-', features: JSON.stringify(['เธชเธฃเธฐ', 'เธชเธงเธ']) });
      const filtered = await (await fetchApi('/v1/properties?' + params)).json();
      assert.deepEqual(filtered.data.map(x => x.id), [extraIds[1]]);
      const literal = await (await fetchApi('/v1/properties?searchQuery=%25')).json();
      assert.equal(literal.data.length, 0, 'percent is literal, not a LIKE wildcard');
    } finally {
      for (const id of extraIds) await db.prepare('DELETE FROM properties WHERE id=?').bind(id).run();
    }
  });
  await t.test('catalog cache hits only validated public queries and invalidates on committed writes', async () => {
    const path = '/v1/properties?limit=30';
    assert.equal((await fetchApi(path)).headers.get('X-Catalog-Cache'), 'MISS');
    const hit = await fetchApi(path, { headers: { Origin: origin } });
    assert.equal(hit.headers.get('X-Catalog-Cache'), 'HIT');
    assert.equal(hit.headers.get('Cache-Control'), 'no-store');
    assert.equal(hit.headers.get('Access-Control-Allow-Origin'), origin);
    assert.match(hit.headers.get('Vary') || '', /\bOrigin\b/i);
    const otherOrigin = await fetchApi(path, { headers: { Origin: 'https://other.example.test' } });
    assert.equal(otherOrigin.headers.get('X-Catalog-Cache'), 'HIT');
    assert.equal(otherOrigin.headers.get('Access-Control-Allow-Origin'), null);
    assert.match(otherOrigin.headers.get('Vary') || '', /\bOrigin\b/i);
    assert.equal((await fetchApi(path, { headers })).headers.get('X-Catalog-Cache'), 'BYPASS');
    assert.equal((await fetchApi(path, { headers: { Cookie: 'session=synthetic' } })).headers.get('X-Catalog-Cache'), 'BYPASS');
    assert.equal((await fetchApi(path + '&limit=30')).status, 400);
    assert.equal((await fetchApi(path + '&__catalog_generation=forged')).status, 400);
    assert.equal((await fetchApi(path + '&type=land')).headers.get('X-Catalog-Cache'), 'MISS');
    await fetchApi('/v1/properties/published');
    assert.equal((await fetchApi('/v1/properties/published')).headers.get('X-Catalog-Cache'), 'HIT');
    const updated = await fetchApi('/v1/admin/properties/' + publicId, { method: 'PATCH', headers,
      body: JSON.stringify({ updates: { published: false }, expected_updated_at: '2026-10-20T00:00:00.000Z' }) });
    assert.equal(updated.status, 200);
    const after = await fetchApi(path);
    assert.equal(after.headers.get('X-Catalog-Cache'), 'MISS');
    assert.ok(!(await after.json()).data.some(row => row.id === publicId));
    assert.equal((await fetchApi('/v1/properties/published')).status, 404);
    // Direct SQL also invalidates, for operator maintenance outside the HTTP routes.
    await db.prepare('UPDATE properties SET published=1 WHERE id=?').bind(publicId).run();
    assert.equal((await fetchApi('/v1/properties/published')).status, 200);
    const version = (await db.prepare('SELECT version FROM catalog_generation WHERE id=1').first()).version;
    await db.prepare("UPDATE catalog_generation SET version='broken' WHERE id=1").run();
    const failed = await fetchApi(path);
    assert.equal(failed.status, 503); assert.equal(failed.headers.get('Cache-Control'), 'no-store');
    await db.prepare('UPDATE catalog_generation SET version=? WHERE id=1').bind(version).run();
  });
  await t.test('catalog agent picker returns canonical paginated IDs accepted by the property foreign key', async () => {
    const path = '/v1/admin/agents';
    assert.equal((await fetchApi(path)).status, 401);
    assert.deepEqual(await (await fetchApi(path, { headers })).json(), { data: [], next_cursor: null });
    for (const [id, name, visible] of [['catalog-agent-one', 'First agent', 1], ['catalog-agent-two', 'Second agent', 0]]) {
      await db.prepare(`INSERT INTO agents
        (id,uid,name,title,phone,line_id,email,is_public,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(id, uid, name, 'ที่ปรึกษา', '0811111111', 'agent-line',
          'catalog-agent@example.test', visible, '2026-10-20', '2026-10-20').run();
    }
    let listingId;
    try {
      const first = await fetchApi(path + '?limit=1', { headers });
      assert.equal(first.status, 200);
      assert.equal(first.headers.get('Cache-Control'), 'private, no-store');
      assert.equal(first.headers.get('Access-Control-Allow-Origin'), origin);
      const page = await first.json();
      assert.equal(page.data[0].id, 'catalog-agent-one');
      assert.equal(page.data[0].line_id, 'agent-line');
      assert.equal('uid' in page.data[0], false);
      assert.equal('role' in page.data[0], false);
      assert.equal(page.data[0].is_public, true, 'staff picker can explain whether assigned contacts will be public');
      assert.equal(page.next_cursor, 'catalog-agent-one');
      const second = await (await fetchApi(path + '?limit=1&cursor=' + page.next_cursor, { headers })).json();
      assert.equal(second.data[0].id, 'catalog-agent-two');
      assert.equal(second.data[0].is_public, false);
      assert.equal(second.next_cursor, null);
      for (const query of ['limit=0', 'limit=101', 'limit=01', 'limit=1&limit=2', 'cursor=', 'cursor=../profile', 'unknown=1'])
        assert.equal((await fetchApi(path + '?' + query, { headers })).status, 400);
      const payload = { title: 'Catalog assignment', slug: 'catalog-assignment', property_type: 'house', status: 'sale',
        price: 123, province: 'Test', district: 'Test', agent_id: second.data[0].id };
      const saved = await fetchApi('/v1/admin/properties', { method: 'POST', headers, body: JSON.stringify(payload) });
      assert.equal(saved.status, 201);
      const listing = (await saved.json()).data;
      listingId = listing.id;
      assert.equal(listing.agent_id, 'catalog-agent-two');
      assert.equal((await db.prepare('SELECT agent_id FROM properties WHERE id=?').bind(listing.id).first()).agent_id, 'catalog-agent-two');
      const rejected = await fetchApi('/v1/admin/properties/' + listing.id, { method: 'PATCH', headers,
        body: JSON.stringify({ updates: { agent_id: uid }, expected_updated_at: listing.updated_at }) });
      assert.equal(rejected.status, 400, 'a Firebase staff UID is not a catalog agent ID');
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('AGENT', uid).run();
      assert.equal((await fetchApi(path, { headers })).status, 200);
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('USER', uid).run();
      assert.equal((await fetchApi(path, { headers })).status, 403);
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
      account.disabled = true;
      assert.equal((await fetchApi(path, { headers })).status, 403);
    } finally {
      account.disabled = false;
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
      if (listingId) await db.prepare('DELETE FROM properties WHERE id=?').bind(listingId).run();
      await db.prepare("DELETE FROM agents WHERE id IN ('catalog-agent-one','catalog-agent-two')").run();
    }
  });
  await t.test('assigned D1 contacts survive saves and invalidate public caches on agent edits or hiding', async () => {
    const canonical = {
      id: 'contact-agent', name: 'Canonical contact', title: 'Property advisor', phone: '0811111111',
      line_id: 'canonical-line', facebook: 'https://facebook.com/canonical-test',
      email: 'canonical@example.test', photo_url: 'https://example.test/avatar.jpg', bio: 'Approved biography',
    };
    for (const [id, visible] of [[canonical.id, 1], ['hidden-contact-agent', 0]]) {
      await db.prepare(`INSERT INTO agents
        (id,uid,name,title,phone,line_id,facebook,email,photo_url,bio,is_public,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, uid, canonical.name, canonical.title, canonical.phone,
        canonical.line_id, canonical.facebook, canonical.email, canonical.photo_url, canonical.bio,
        visible, '2026-10-20', '2026-10-20').run();
    }
    let listingId;
    try {
      const payload = { title: 'Contact projection listing', slug: 'contact-projection', property_type: 'house',
        status: 'sale', price: 123, province: 'Test', district: 'Test', agent_id: canonical.id };
      const spoofed = await fetchApi('/v1/admin/properties', { method: 'POST', headers,
        body: JSON.stringify({ ...payload, agent: { id: canonical.id, phone: 'CALLER-CONTROLLED' } }) });
      assert.equal(spoofed.status, 400, 'catalog agent contacts are not client-editable property fields');
      const created = await fetchApi('/v1/admin/properties', { method: 'POST', headers, body: JSON.stringify(payload) });
      assert.equal(created.status, 201);
      let listing = (await created.json()).data;
      listingId = listing.id;
      assert.deepEqual(listing.agent, { ...canonical, is_public: true }, 'create response resolves the persisted D1 foreign key and staff visibility');
      assert.equal(JSON.stringify(listing.agent).includes(uid), false);
      const admin = '/v1/admin/properties/' + listing.id;
      assert.deepEqual((await (await fetchApi(admin, { headers })).json()).data.agent, { ...canonical, is_public: true });
      const adminList = await (await fetchApi('/v1/admin/properties?searchQuery=Contact%20projection', { headers })).json();
      assert.deepEqual(adminList.data.find(row => row.id === listing.id).agent, { ...canonical, is_public: true });

      const assignedHidden = await fetchApi(admin, { method: 'PATCH', headers,
        body: JSON.stringify({ updates: { agent_id: 'hidden-contact-agent' }, expected_updated_at: listing.updated_at }) });
      assert.equal(assignedHidden.status, 200);
      listing = (await assignedHidden.json()).data;
      assert.deepEqual(listing.agent, { ...canonical, id: 'hidden-contact-agent', is_public: false }, 'staff can inspect hidden contact assignments without treating them as public marketing contacts');
      const reassigned = await fetchApi(admin, { method: 'PATCH', headers,
        body: JSON.stringify({ updates: { agent_id: canonical.id }, expected_updated_at: listing.updated_at }) });
      assert.equal(reassigned.status, 200);
      listing = (await reassigned.json()).data;
      assert.deepEqual(listing.agent, { ...canonical, is_public: true }, 'update response uses the new canonical assignment');

      await db.prepare('UPDATE properties SET published=1 WHERE id=?').bind(listing.id).run();
      const detail = '/v1/properties/' + listing.id;
      const list = '/v1/properties?searchQuery=Contact%20projection';
      assert.deepEqual((await (await fetchApi(detail)).json()).data.agent, canonical);
      assert.equal((await fetchApi(detail)).headers.get('X-Catalog-Cache'), 'HIT');
      assert.deepEqual((await (await fetchApi(list)).json()).data[0].agent, canonical);
      assert.equal((await fetchApi(list)).headers.get('X-Catalog-Cache'), 'HIT');
      await db.prepare('UPDATE agents SET phone=? WHERE id=?').bind('0822222222', canonical.id).run();
      for (const path of [detail, list]) {
        const refreshed = await fetchApi(path);
        assert.equal(refreshed.headers.get('X-Catalog-Cache'), 'MISS');
        const body = await refreshed.json();
        assert.deepEqual((Array.isArray(body.data) ? body.data[0] : body.data).agent, { ...canonical, phone: '0822222222' });
      }
      await db.prepare('UPDATE agents SET is_public=0 WHERE id=?').bind(canonical.id).run();
      for (const path of [detail, list]) {
        const hidden = await fetchApi(path);
        assert.equal(hidden.headers.get('X-Catalog-Cache'), 'MISS');
        const body = await hidden.json();
        const row = Array.isArray(body.data) ? body.data[0] : body.data;
        assert.equal(Object.hasOwn(row, 'agent'), false, 'a hidden agent must not leak contacts through a listing or cached payload');
      }
      const privateAgent = (await (await fetchApi(admin, { headers })).json()).data.agent;
      assert.equal(privateAgent.phone, '0822222222');
      assert.equal(privateAgent.is_public, false, 'staff metadata retains the hidden state for marketing consumers');
      await db.prepare('DELETE FROM agents WHERE id=?').bind(canonical.id).run();
      const removed = (await (await fetchApi(detail)).json()).data;
      assert.equal(Object.hasOwn(removed, 'agent'), false);
      assert.equal(Object.hasOwn(removed, 'agent_id'), false);
    } finally {
      if (listingId) await db.prepare('DELETE FROM properties WHERE id=?').bind(listingId).run();
      await db.prepare("DELETE FROM agents WHERE id IN ('contact-agent','hidden-contact-agent')").run();
    }
  });
  await t.test('public /v1/agents and admin agent CRUD persist extended fields, enforce ADMIN writes, audit, and invalidate cache', async () => {
    const publicPath = '/v1/agents';
    const createdId = 'featured-agent-one';
    const hiddenId = 'featured-agent-hidden';
    const agentPayload = {
      id: createdId,
      user_id: uid,
      name: 'ที่ปรึกษา หาดใหญ่',
      rank: 'แอดมิน',
      title: 'หัวหน้าทีมที่ปรึกษา',
      phone: '081-604-0097',
      line_id: '@930xzcyi',
      facebook: 'https://facebook.com/chantakorn',
      email: 'advisor@chantakornproperty.com',
      photo_url: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
      bio: 'ดูแลซื้อขายบ้านและที่ดินหาดใหญ่-สงขลา',
      specialty: 'บ้านเดี่ยว, ที่ดิน',
      zone: 'หาดใหญ่ – สงขลา',
      experienceYears: 7,
      closedDeals: 32,
      rating: 4.9,
      languages: ['ไทย', 'อังกฤษ'],
      is_public: true,
    };
    try {
      const created = await fetchApi(`/v1/admin/agents/${createdId}`, {
        method: 'PUT', headers, body: JSON.stringify(agentPayload),
      });
      assert.equal(created.status, 201);
      assert.equal(created.headers.get('Cache-Control'), 'private, no-store');
      const createdBody = (await created.json()).data;
      assert.equal(createdBody.id, createdId);
      assert.equal(createdBody.specialty, 'บ้านเดี่ยว, ที่ดิน');
      assert.equal(createdBody.closedDeals, 32);
      assert.deepEqual(createdBody.languages, ['ไทย', 'อังกฤษ']);
      assert.equal('uid' in createdBody, false);
      assert.equal('user_id' in createdBody, false);

      const hiddenRes = await fetchApi(`/v1/admin/agents/${hiddenId}`, {
        method: 'PUT', headers, body: JSON.stringify({ ...agentPayload, id: hiddenId, name: 'Hidden advisor', is_public: false }),
      });
      assert.equal(hiddenRes.status, 201);

      const firstPublic = await fetchApi(`${publicPath}?limit=10`);
      assert.equal(firstPublic.status, 200);
      assert.equal(firstPublic.headers.get('X-Catalog-Cache'), 'MISS');
      const firstPage = await firstPublic.json();
      assert.equal(firstPage.data.length, 1);
      assert.equal(firstPage.data[0].id, createdId);
      assert.equal(firstPage.data[0].zone, 'หาดใหญ่ – สงขลา');
      assert.equal(firstPage.data[0].experienceYears, 7);
      assert.equal(firstPage.data[0].rating, 4.9);
      assert.equal('uid' in firstPage.data[0], false);
      assert.equal('is_public' in firstPage.data[0], false);
      assert.equal((await fetchApi(`${publicPath}?limit=10`)).headers.get('X-Catalog-Cache'), 'HIT');

      const updated = await fetchApi(`/v1/admin/agents/${createdId}`, {
        method: 'PUT', headers, body: JSON.stringify({ ...agentPayload, closedDeals: 33 }),
      });
      assert.equal(updated.status, 200);
      assert.equal((await updated.json()).data.closedDeals, 33);

      const afterUpdate = await fetchApi(`${publicPath}?limit=10`);
      assert.equal(afterUpdate.headers.get('X-Catalog-Cache'), 'MISS');
      assert.equal((await afterUpdate.json()).data[0].closedDeals, 33);

      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('AGENT', uid).run();
      assert.equal((await fetchApi(`/v1/admin/agents/${createdId}`, {
        method: 'PUT', headers, body: JSON.stringify({ ...agentPayload, closedDeals: 99 }),
      })).status, 403);
      assert.equal((await fetchApi(`/v1/admin/agents/${createdId}`, { method: 'DELETE', headers })).status, 403);
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();

      const deleted = await fetchApi(`/v1/admin/agents/${createdId}`, { method: 'DELETE', headers });
      assert.equal(deleted.status, 200);
      assert.equal((await fetchApi(`/v1/admin/agents/${createdId}`, { method: 'DELETE', headers })).status, 404);
      const afterDelete = await fetchApi(`${publicPath}?limit=10`);
      assert.equal(afterDelete.headers.get('X-Catalog-Cache'), 'MISS');
      assert.deepEqual((await afterDelete.json()).data, []);

      const audits = await db.prepare("SELECT action FROM audit_events WHERE category='agent' AND target_id=? ORDER BY rowid ASC")
        .bind(createdId).all();
      assert.deepEqual(audits.results.map(row => row.action), ['created', 'updated', 'deleted']);
    } finally {
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
      await db.prepare("DELETE FROM agents WHERE id IN ('featured-agent-one','featured-agent-hidden')").run();
      await db.prepare("DELETE FROM audit_events WHERE category='agent' AND target_id IN ('featured-agent-one','featured-agent-hidden')").run();
    }
  });
  await t.test('private R2 read requires active signed Firebase staff identity', async () => {
    const anonymous = await fetchApi('/v1/media/inquiries/' + privateId);
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.headers.get('Cache-Control'), 'private, no-store');
    const staff = await fetchApi('/v1/staff/me', { headers });
    assert.equal(staff.status, 200); assert.equal(staff.headers.get('Cache-Control'), 'private, no-store');
    assert.deepEqual(await staff.json(), { uid, full_name: 'Synthetic staff', role: 'ADMIN' });
    const good = await fetchApi('/v1/media/inquiries/' + privateId, { headers });
    assert.equal(good.status, 200); assert.equal(good.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(good.headers.get('Access-Control-Allow-Origin'), origin);
    assert.match(good.headers.get('Vary') || '', /\bOrigin\b/i);
    assert.deepEqual(Buffer.from(await good.arrayBuffer()), png);
    for (const requestOrigin of [undefined, 'https://untrusted.invalid']) {
      const image = await fetchApi('/v1/media/inquiries/' + privateId, {
        headers: { Authorization: headers.Authorization, ...(requestOrigin ? { Origin: requestOrigin } : {}) },
      });
      assert.equal(image.status, 200);
      assert.equal(image.headers.get('Access-Control-Allow-Origin'), null);
      assert.match(image.headers.get('Vary') || '', /\bOrigin\b/i);
      assert.equal(image.headers.get('Cache-Control'), 'private, no-store');
      assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
    }
    account.disabled = true;
    const disabled = await fetchApi('/v1/media/inquiries/' + privateId, { headers });
    assert.equal(disabled.status, 403); assert.equal(disabled.headers.get('Cache-Control'), 'private, no-store');
    assert.equal((await fetchApi('/v1/staff/me', { headers })).status, 403);
    account.disabled = false; account.validSince = String(now);
    assert.equal((await fetchApi('/v1/media/inquiries/' + privateId, { headers })).status, 403);
    account.validSince = '0'; lookupFailure = true;
    const failed = await fetchApi('/v1/media/inquiries/' + privateId, { headers });
    assert.equal(failed.status, 401); assert.equal(failed.headers.get('Cache-Control'), 'private, no-store');
    lookupFailure = false;
    await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('USER', uid).run();
    assert.equal((await fetchApi('/v1/media/inquiries/' + privateId, { headers })).status, 403);
    await db.prepare('DELETE FROM profiles WHERE uid=?').bind(uid).run();
    assert.equal((await fetchApi('/v1/media/inquiries/' + privateId, { headers })).status, 403);
    await db.prepare('INSERT INTO profiles(uid,full_name,role,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(uid, 'Synthetic staff', 'ADMIN', '2026-10-20', '2026-10-20').run();
  });
  await t.test('staff preview keeps draft media private and rechecks live identity and parent', async () => {
    const previewMedia = '00000000-0000-4000-8000-000000000012';
    const key = 'properties/private-draft/preview.png';
    await publicBucket.put(key, png);
    await db.prepare('INSERT INTO property_media(id,property_id,object_key,public_url,content_type,byte_size,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(previewMedia, draftId, key, '/v1/media/properties/' + previewMedia, 'image/png', png.length, '2026-10-20').run();
    const path = `/v1/admin/properties/${draftId}/media/${previewMedia}`;
    const preview = () => fetchApi(path, { headers });
    try {
      assert.equal((await fetchApi('/v1/media/properties/' + previewMedia)).status, 404);
      assert.equal((await fetchApi(path)).status, 401);
      const response = await preview();
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
      assert.equal(response.headers.get('Content-Type'), 'image/png');
      assert.equal(response.headers.get('Cross-Origin-Resource-Policy'), 'same-site');
      // Unlike c.json catalog responses, these successful image routes return
      // raw Responses. Browser fetch still needs CORS on the actual GET body.
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
      assert.match(response.headers.get('Vary') || '', /\bOrigin\b/i);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
      for (const requestOrigin of [undefined, 'https://untrusted.invalid']) {
        const image = await fetchApi(path, {
          headers: { Authorization: headers.Authorization, ...(requestOrigin ? { Origin: requestOrigin } : {}) },
        });
        assert.equal(image.status, 200);
        assert.equal(image.headers.get('Access-Control-Allow-Origin'), null);
        assert.match(image.headers.get('Vary') || '', /\bOrigin\b/i);
        assert.equal(image.headers.get('Cache-Control'), 'private, no-store');
        assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
      }
      assert.equal((await fetchApi(`/v1/admin/properties/${publicId}/media/${previewMedia}`, { headers })).status, 404);
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('AGENT', uid).run();
      assert.equal((await preview()).status, 200);
      account.disabled = true;
      assert.equal((await preview()).status, 403);
      account.disabled = false; account.emailVerified = false;
      assert.equal((await preview()).status, 403);
      account.emailVerified = true; account.validSince = String(now);
      assert.equal((await preview()).status, 403);
      account.validSince = '0'; lookupFailure = true;
      assert.equal((await preview()).status, 401);
      lookupFailure = false;
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('USER', uid).run();
      assert.equal((await preview()).status, 403);
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
      await db.prepare('UPDATE properties SET deleted_at=? WHERE id=?').bind('2026-10-20', draftId).run();
      assert.equal((await preview()).status, 404);
      const badOrigin = await fetchApi(path, { method: 'OPTIONS', headers: { Origin: 'https://untrusted.invalid' } });
      assert.equal(badOrigin.status, 403);
      assert.equal(badOrigin.headers.get('Access-Control-Allow-Origin'), null);
      const allowedOrigin = await fetchApi(path, { method: 'OPTIONS', headers: { Origin: origin } });
      assert.equal(allowedOrigin.status, 204);
      assert.equal(allowedOrigin.headers.get('Access-Control-Allow-Origin'), origin);
    } finally {
      account = { localId: uid, disabled: false, emailVerified: true, validSince: '0' };
      lookupFailure = false;
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
      await db.prepare('UPDATE properties SET deleted_at=NULL WHERE id=?').bind(draftId).run();
      await db.prepare('DELETE FROM property_media WHERE id=?').bind(previewMedia).run();
      await publicBucket.delete(key);
    }
  });
  await t.test('R2 public delivery supports edge cache, 304, thumb variant and stops after unpublishing', async () => {
    const first = await fetchApi('/v1/media/properties/' + mediaId);
    assert.equal(first.status, 200);
    // Published photos use a short browser-only cache: repeat views skip the
    // network, and no shared cache can serve an unpublished photo later.
    assert.equal(first.headers.get('Cache-Control'), 'private, max-age=180');
    assert.equal(first.headers.get('X-Media-Variant'), 'full');
    const etag = first.headers.get('ETag');
    assert.ok(etag);
    const second = await fetchApi('/v1/media/properties/' + mediaId);
    assert.equal(second.status, 200);
    assert.equal(second.headers.get('X-Media-Cache'), 'HIT');
    const notModified = await fetchApi('/v1/media/properties/' + mediaId, { headers: { 'If-None-Match': etag } });
    assert.equal(notModified.status, 304);
    assert.equal(notModified.headers.get('Cache-Control'), 'private, max-age=180');

    // Missing thumbnail falls back cleanly to full image.
    const fallbackThumb = await fetchApi('/v1/media/properties/' + mediaId + '?variant=thumb');
    assert.equal(fallbackThumb.status, 200);
    assert.equal(fallbackThumb.headers.get('X-Media-Variant'), 'full');

    // When a thumbnail exists in R2, ?variant=thumb serves it and caches it.
    const thumbBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    await publicBucket.put(`thumbnails/${publicId}/${mediaId}.jpg`, thumbBytes, { httpMetadata: { contentType: 'image/jpeg' } });
    await db.prepare('UPDATE catalog_generation SET version = lower(hex(randomblob(16))) WHERE id = 1').run();
    const thumbResp = await fetchApi('/v1/media/properties/' + mediaId + '?variant=thumb');
    assert.equal(thumbResp.status, 200);
    assert.equal(thumbResp.headers.get('X-Media-Variant'), 'thumb');
    assert.equal((await thumbResp.arrayBuffer()).byteLength, thumbBytes.byteLength);
    const thumbHit = await fetchApi('/v1/media/properties/' + mediaId + '?variant=thumb');
    assert.equal(thumbHit.status, 200);
    assert.equal(thumbHit.headers.get('X-Media-Cache'), 'HIT');

    // Unpublishing invalidates catalog_generation atomically so both full and thumb immediately 404.
    await db.prepare('UPDATE properties SET published=0 WHERE id=?').bind(publicId).run();
    assert.equal((await fetchApi('/v1/media/properties/' + mediaId)).status, 404);
    assert.equal((await fetchApi('/v1/media/properties/' + mediaId + '?variant=thumb')).status, 404);
    await publicBucket.delete(`thumbnails/${publicId}/${mediaId}.jpg`);
  });
  let created;
  await t.test('admin creates draft, refuses publication and stale revision', async () => {
    const response = await fetchApi('/v1/admin/properties', { method: 'POST', headers, body: JSON.stringify({
      title: 'เธ—เธฃเธฑเธเธขเนเธ—เธ”เธชเธญเธเนเธซเธกเน', slug: 'new-local', property_type: 'house', status: 'sale',
      price: 100000, province: 'เธเธฃเธธเธเน€เธ—เธเธกเธซเธฒเธเธเธฃ', district: 'เธเธฒเธเธฃเธฑเธ', published: true,
    }) });
    assert.equal(response.status, 201); created = (await response.json()).data;
    assert.equal(created.published, false);
    const publish = await fetchApi('/v1/admin/properties/' + created.id, { method: 'PATCH', headers,
      body: JSON.stringify({ updates: { published: true }, expected_updated_at: created.updated_at }) });
    assert.equal(publish.status, 503);
    const edited = await fetchApi('/v1/admin/properties/' + created.id, { method: 'PATCH', headers,
      body: JSON.stringify({ updates: { price: 200000 }, expected_updated_at: created.updated_at }) });
    assert.equal(edited.status, 200);
    const stale = await fetchApi('/v1/admin/properties/' + created.id, { method: 'PATCH', headers,
      body: JSON.stringify({ updates: { price: 300000 }, expected_updated_at: created.updated_at }) });
    assert.equal(stale.status, 409); created = (await edited.json()).data;
    const rows = await db.prepare('SELECT action FROM audit_events WHERE target_id=?').bind(created.id).all();
    assert.deepEqual(rows.results.map(r => r.action), ['created', 'updated']);
    const competing = await Promise.all([400000, 500000].map(price => fetchApi('/v1/admin/properties/' + created.id,
      { method: 'PATCH', headers, body: JSON.stringify({ updates: { price }, expected_updated_at: created.updated_at }) })));
    assert.deepEqual(competing.map(r => r.status).sort(), [200, 409]);
    created = (await (await fetchApi('/v1/admin/properties/' + created.id, { headers })).json()).data;
  });
  await t.test('admin listing supports filters, sorting, totals and keyset pagination', async () => {
    const fixtures = [
      { id: '00000000-0000-4000-8000-000000000051', slug: 'admin-page-alpha', price: 900000, area: 50,
        district: 'หาดใหญ่', type: 'house', status: 'sale', published: 0, createdAt: '2026-10-24T00:00:01.000Z' },
      { id: '00000000-0000-4000-8000-000000000052', slug: 'admin-page-beta', price: 300000, area: 200,
        district: 'เมืองสงขลา', type: 'land', status: 'sale', published: 1, createdAt: '2026-10-24T00:00:02.000Z' },
      { id: '00000000-0000-4000-8000-000000000053', slug: 'admin-page-gamma', price: 900000, area: 90,
        district: 'หาดใหญ่', type: 'condo', status: 'rent', published: 0, createdAt: '2026-10-24T00:00:03.000Z' },
    ];
    for (const fixture of fixtures) {
      await db.prepare(`INSERT INTO properties
          (id,code,slug,title,property_type,status,price,province,district,published,usable_area,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(fixture.id, 'CK-' + fixture.slug.slice(-5).toUpperCase(), fixture.slug, 'Admin page ' + fixture.slug,
          fixture.type, fixture.status, fixture.price, 'สงขลา', fixture.district, fixture.published, fixture.area,
          fixture.createdAt, fixture.createdAt).run();
    }
    const list = async query => {
      const response = await fetchApi('/v1/admin/properties?' + query, { headers });
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
      return response;
    };
    try {
      const first = await list('filter=draft&searchQuery=admin-page&sortBy=price_desc&limit=1');
      assert.equal(first.status, 200);
      const firstPage = await first.json();
      assert.equal(firstPage.total, 2);
      assert.equal(firstPage.counts.all, 2);
      assert.equal(firstPage.counts.draft, 2);
      assert.equal(firstPage.counts.published, 0);
      assert.equal(firstPage.counts.sale, 1);
      assert.equal(firstPage.counts.rent, 1);
      assert.deepEqual(firstPage.data.map(row => row.slug), ['admin-page-gamma']);
      assert.ok(firstPage.next_cursor);
      const second = await (await list('filter=draft&searchQuery=admin-page&sortBy=price_desc&limit=1&cursor=' +
        encodeURIComponent(firstPage.next_cursor))).json();
      assert.deepEqual(second.data.map(row => row.slug), ['admin-page-alpha']);
      assert.equal(second.next_cursor, null);
      const published = await (await list('filter=published&searchQuery=admin-page')).json();
      assert.deepEqual(published.data.map(row => row.slug), ['admin-page-beta']);
      const typed = await (await list('searchQuery=admin-page&district=' + encodeURIComponent('หาดใหญ่') +
        '&type=house&filter=sale')).json();
      assert.deepEqual(typed.data.map(row => row.slug), ['admin-page-alpha']);
      const oldest = await (await list('searchQuery=admin-page&sortBy=oldest&limit=2')).json();
      assert.deepEqual(oldest.data.map(row => row.slug), ['admin-page-alpha', 'admin-page-beta']);
      const area = await (await list('searchQuery=admin-page&sortBy=area_desc')).json();
      assert.deepEqual(area.data.map(row => row.slug), ['admin-page-beta', 'admin-page-gamma', 'admin-page-alpha']);
      // A cursor is bound to its sort; malformed or ambiguous queries fail closed.
      assert.equal((await list('searchQuery=admin-page&sortBy=price_asc&cursor=' +
        encodeURIComponent(firstPage.next_cursor))).status, 400);
      assert.equal((await list('limit=1&limit=2')).status, 400);
      assert.equal((await list('unknown=1')).status, 400);
      assert.equal((await list('limit=101')).status, 400);
    } finally {
      for (const fixture of fixtures)
        await db.prepare('DELETE FROM properties WHERE id=?').bind(fixture.id).run();
    }
  });
  await t.test('property upload sessions are owner-scoped, bounded and consumed per file', async () => {
    const createSession = (owner, uploads) =>
      fetchApi(`/v1/media/properties/${owner}/sessions?uploads=${uploads}`, { method: 'POST', headers });
    const uploadWith = (owner, sessionId) => fetchApi('/v1/media/properties/' + owner, { method: 'POST',
      headers: { ...headers, 'X-Upload-Session': sessionId, 'Content-Type': 'image/png',
        'Content-Length': String(png.length) }, body: png });
    const sessions = [];
    try {
      const response = await createSession(created.id, 2);
      assert.equal(response.status, 201);
      const session = await response.json();
      sessions.push(session.session_id);
      assert.equal(session.max_uploads, 2);
      assert.equal(session.owner_id, created.id);
      assert.ok(Date.parse(session.expires_at) > Date.now());
      assert.equal((await uploadWith(created.id, session.session_id)).status, 201);
      assert.equal((await uploadWith(created.id, session.session_id)).status, 201);
      assert.equal((await uploadWith(created.id, session.session_id)).status, 409);
      // Unknown ids and sessions bound to another draft cannot be reused.
      assert.equal((await uploadWith(created.id, '00000000-0000-4000-8000-000000000099')).status, 409);
      const otherResponse = await createSession(draftId, 1);
      assert.equal(otherResponse.status, 201);
      const other = await otherResponse.json();
      sessions.push(other.session_id);
      assert.equal((await uploadWith(created.id, other.session_id)).status, 409);
      // Sessions need a draft, existing property and bounded batch size.
      assert.equal((await createSession('00000000-0000-4000-8000-000000000004', 1)).status, 409);
      assert.equal((await createSession(deletedId, 1)).status, 404);
      assert.equal((await createSession(created.id, 21)).status, 400);
      assert.equal((await createSession(created.id, 0)).status, 400);
      // Expired rows are rejected and swept by the next session creation.
      const expiredId = '00000000-0000-4000-8000-000000000098';
      await db.prepare(`INSERT INTO media_upload_sessions
          (id, owner_id, created_by, created_at, expires_at, max_uploads, used_uploads)
          VALUES (?,?,?,?,?,?,0)`).bind(expiredId, created.id, uid,
        '2026-10-20T00:00:00.000Z', '2026-10-20T00:00:01.000Z', 1).run();
      assert.equal((await uploadWith(created.id, expiredId)).status, 409);
      const sweep = await createSession(created.id, 1);
      assert.equal(sweep.status, 201);
      sessions.push((await sweep.json()).session_id);
      assert.equal(await db.prepare('SELECT id FROM media_upload_sessions WHERE id=?').bind(expiredId).first(), null);
    } finally {
      for (const sessionId of sessions)
        await db.prepare('DELETE FROM media_upload_sessions WHERE id=?').bind(sessionId).run();
      await db.prepare("DELETE FROM media_upload_sessions WHERE owner_id=?").bind(created.id).run();
    }
  });
  await t.test('R2 writes enforce ADMIN, live state, origin and undeleted owner', async () => {
    const upload = () => fetchApi('/v1/media/properties/' + created.id, { method: 'POST',
      headers: { ...headers, 'Content-Type': 'image/png', 'Content-Length': String(png.length) }, body: png });
    await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('AGENT', uid).run();
    assert.equal((await upload()).status, 403);
    await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
    account.disabled = true; assert.equal((await upload()).status, 403); account.disabled = false;
    assert.equal((await fetchApi('/v1/media/properties/' + created.id, { method: 'POST',
      headers: { ...headers, Origin: 'https://evil.example.test' }, body: png })).status, 403);
    const result = await upload(); assert.equal(result.status, 201);
    const { media_id } = await result.json();
    const stored = await db.prepare('SELECT object_key FROM property_media WHERE id=?').bind(media_id).first();
    assert.deepEqual(Buffer.from(await (await publicBucket.get(stored.object_key)).arrayBuffer()), png);
    assert.equal((await fetchApi('/v1/media/properties/' + media_id)).status, 404);
    assert.equal((await fetchApi('/v1/media/properties/' + deletedId, { method: 'POST',
      headers: { ...headers, 'Content-Type': 'image/png', 'Content-Length': String(png.length) }, body: png })).status, 404);
  });
  await t.test('uploads reject embedded image metadata before writing an R2 object', async () => {
    const beforePuts = observedPropertyPuts;
    const beforeObjects = (await publicBucket.list()).objects.length;
    const response = await fetchApi('/v1/media/properties/' + created.id, { method: 'POST',
      headers: { ...headers, 'X-Test-Observe-Property-Put': 'true', 'Content-Type': 'image/png',
        'Content-Length': String(metadataPng.length) }, body: metadataPng });
    assert.equal(response.status, 415);
    assert.equal((await response.json()).error, 'PNG metadata or unsupported chunks are not accepted');
    assert.equal(observedPropertyPuts, beforePuts, 'metadata must be rejected before any R2 put');
    assert.equal((await publicBucket.list()).objects.length, beforeObjects);
  });
  await t.test('WebP uploads are rejected because only PNG and baseline JPEG are fully decoded', async () => {
    const webp = Buffer.from('UklGRjoAAABXRUJQVlA4IC4AAACQAQCdASoCAAIAAUAmJaACdLoAA5gA/vFNr+LaR0KZD/7xn/9xn/9xn/yIAAAA', 'base64');
    const response = await fetchApi('/v1/media/properties/' + created.id, { method: 'POST',
      headers: { ...headers, 'Content-Type': 'image/webp', 'Content-Length': String(webp.length) }, body: webp });
    assert.equal(response.status, 415);
    assert.equal((await response.json()).error, 'WebP uploads are not accepted; upload JPEG or PNG');
  });
  await t.test('draft photo removal requires live ADMIN, draft state and a non-cover photo', async () => {
    const upload = await fetchApi('/v1/media/properties/' + created.id, { method: 'POST',
      headers: { ...headers, 'Content-Type': 'image/png', 'Content-Length': String(png.length) }, body: png });
    assert.equal(upload.status, 201);
    const { media_id: removable, media_path: removablePath } = await upload.json();
    const stored = await db.prepare('SELECT object_key FROM property_media WHERE id=?').bind(removable).first();
    const endpoint = '/v1/media/properties/' + created.id + '/' + removable;
    const remove = () => fetchApi(endpoint, { method: 'DELETE', headers });
    const publishedTwo = '00000000-0000-4000-8000-000000000004';
    const publishedMedia = '00000000-0000-4000-8000-000000000013';
    const publishedKey = 'properties/published-two/delete-guard.png';
    await publicBucket.put(publishedKey, png);
    await db.prepare('INSERT INTO property_media(id,property_id,object_key,public_url,content_type,byte_size,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(publishedMedia, publishedTwo, publishedKey, '/v1/media/properties/' + publishedMedia, 'image/png', png.length, '2026-10-20').run();
    try {
      assert.equal((await fetchApi(endpoint, { method: 'DELETE', headers: { Origin: origin } })).status, 401);
      assert.equal((await fetchApi(endpoint, { method: 'DELETE',
        headers: { ...headers, Origin: 'https://evil.example.test' } })).status, 403);
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('AGENT', uid).run();
      assert.equal((await remove()).status, 403);
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
      account.disabled = true;
      assert.equal((await remove()).status, 403);
      account.disabled = false;
      // A published listing must be unpublished before its gallery can shrink.
      assert.equal((await fetchApi('/v1/media/properties/' + publishedTwo + '/' + publishedMedia,
        { method: 'DELETE', headers })).status, 409);
      // The photo must belong to the property named in the path.
      assert.equal((await fetchApi('/v1/media/properties/' + publicId + '/' + removable,
        { method: 'DELETE', headers })).status, 404);
      // The current cover is protected until another cover is chosen.
      await db.prepare('UPDATE properties SET cover_image=? WHERE id=?').bind(removablePath, created.id).run();
      assert.equal((await remove()).status, 409);
      await db.prepare('UPDATE properties SET cover_image=NULL WHERE id=?').bind(created.id).run();
      const removed = await remove();
      assert.equal(removed.status, 200);
      assert.deepEqual(await removed.json(), { ok: true, media_id: removable, object_deleted: true });
      assert.equal(await db.prepare('SELECT id FROM property_media WHERE id=?').bind(removable).first(), null);
      assert.equal(await publicBucket.head(stored.object_key), null);
      assert.equal((await fetchApi('/v1/media/properties/' + removable)).status, 404);
      assert.equal((await fetchApi('/v1/admin/properties/' + created.id + '/media/' + removable, { headers })).status, 404);
    } finally {
      account = { localId: uid, disabled: false, emailVerified: true, validSince: '0' };
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
      await db.prepare('UPDATE properties SET cover_image=NULL WHERE id=?').bind(created.id).run();
      await db.prepare('DELETE FROM property_media WHERE id IN (?,?)').bind(removable, publishedMedia).run();
      if (stored) await publicBucket.delete(stored.object_key);
      await publicBucket.delete(publishedKey);
    }
  });
  await t.test('published properties reject image uploads before validation or R2 writes', async () => {
    const owner = '00000000-0000-4000-8000-000000000004';
    const beforePuts = observedPropertyPuts;
    const beforeObjects = (await publicBucket.list()).objects.map(row => row.key).sort();
    const beforeMedia = await db.prepare('SELECT COUNT(*) AS n FROM property_media WHERE property_id=?').bind(owner).first();
    for (const contentType of ['image/png', 'application/octet-stream']) {
      const response = await fetchApi('/v1/media/properties/' + owner, { method: 'POST',
        headers: { ...headers, 'X-Test-Observe-Property-Put': 'true', 'Content-Type': contentType,
          'Content-Length': String(png.length) }, body: png });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).error, 'Unpublish the property before uploading images');
    }
    assert.equal(observedPropertyPuts, beforePuts, 'published parents must be rejected before any R2 put');
    assert.deepEqual((await publicBucket.list()).objects.map(row => row.key).sort(), beforeObjects);
    assert.deepEqual(await db.prepare('SELECT COUNT(*) AS n FROM property_media WHERE property_id=?').bind(owner).first(), beforeMedia);
  });
  await t.test('publication after R2 put rejects attachment and cleans the new object', async () => {
    const owner = '00000000-0000-4000-8000-000000000040';
    await insertProperty(owner, 'publication-race', 0);
    publicationRace = { ownerId: owner, objectKey: null };
    const beforeObjects = (await publicBucket.list()).objects.map(row => row.key).sort();
    try {
      const response = await fetchApi('/v1/media/properties/' + owner, { method: 'POST',
        headers: { ...headers, 'X-Test-Observe-Property-Put': 'true', 'Content-Type': 'image/png',
          'Content-Length': String(png.length) }, body: png });
      assert.equal(response.status, 409);
      assert.equal((await db.prepare('SELECT published FROM properties WHERE id=?').bind(owner).first()).published, 1);
      assert.ok(publicationRace.objectKey, 'publication must occur after the real R2 write');
      assert.equal(await publicBucket.head(publicationRace.objectKey), null);
      assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM property_media WHERE property_id=?').bind(owner).first()).n, 0);
      assert.deepEqual((await publicBucket.list()).objects.map(row => row.key).sort(), beforeObjects);
    } finally {
      publicationRace = null;
      await db.prepare('DELETE FROM properties WHERE id=?').bind(owner).run();
    }
  });
  await t.test('audit failure rolls back create, update and delete', async () => {
    await db.prepare("CREATE TRIGGER reject_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END").run();
    try {
      const create = await fetchApi('/v1/admin/properties', { method: 'POST', headers, body: JSON.stringify({
        title: 'Audit rollback', slug: 'audit-rollback', property_type: 'house', status: 'sale',
        price: 123, province: 'Test', district: 'Test',
      }) });
      assert.equal(create.status, 503);
      assert.equal(await db.prepare("SELECT id FROM properties WHERE slug='audit-rollback'").first(), null);
      const endpoint = '/v1/admin/properties/' + created.id;
      const update = await fetchApi(endpoint, { method: 'PATCH', headers, body: JSON.stringify({
        updates: { price: 999 }, expected_updated_at: created.updated_at,
      }) });
      assert.equal(update.status, 503);
      const remove = await fetchApi(endpoint, { method: 'DELETE', headers,
        body: JSON.stringify({ expected_updated_at: created.updated_at }) });
      assert.equal(remove.status, 503);
      const row = await db.prepare('SELECT price,updated_at,deleted_at FROM properties WHERE id=?').bind(created.id).first();
      assert.equal(row.price, created.price); assert.equal(row.updated_at, created.updated_at);
      assert.equal(row.deleted_at, null);
    } finally { await db.prepare('DROP TRIGGER reject_audit').run(); }
  });
  await t.test('concurrent uploads cannot exceed either quota and losing objects are cleaned', async () => {
    for (const kind of ['properties', 'inquiries']) {
      const property = kind === 'properties';
      const table = property ? 'property_media' : 'inquiry_media';
      const ownerField = property ? 'property_id' : 'inquiry_id';
      const owner = property ? created.id : inquiryId;
      const limit = property ? 60 : 15;
      const bucket = property ? publicBucket : privateBucket;
      const count = await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${ownerField}=?`).bind(owner).first();
      for (let i = count.n; i < limit - 1; i++) {
        const id = crypto.randomUUID();
        const query = property
          ? 'INSERT INTO property_media(id,property_id,object_key,public_url,content_type,byte_size,created_at) VALUES (?,?,?,?,?,?,?)'
          : 'INSERT INTO inquiry_media(id,inquiry_id,object_key,content_type,byte_size,created_at) VALUES (?,?,?,?,?,?)';
        const values = [id, owner, 'synthetic-quota/' + id, ...(property ? ['/v1/media/properties/' + id] : []), 'image/png', png.length, '2026-10-20'];
        await db.prepare(query).bind(...values).run();
      }
      const before = (await bucket.list()).objects.length;
      const replies = await Promise.all(Array.from({ length: 6 }, () => fetchApi('/v1/media/' + kind + '/' + owner, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'image/png', 'Content-Length': String(png.length) }, body: png,
      })));
      assert.equal(replies.filter(r => r.status === 201).length, 1);
      assert.ok(replies.every(r => [201, 409, 429].includes(r.status)));
      assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${ownerField}=?`).bind(owner).first()).n, limit);
      assert.equal((await bucket.list()).objects.length, before + 1);
    }
  });
  await t.test('property uploads and sessions are rate limited per staff member', async () => {
    const nowIso = new Date().toISOString();
    const futureIso = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const rateId = '00000000-0000-4000-8000-000000000071';
    await db.prepare(`INSERT INTO properties
        (id,code,slug,title,property_type,status,price,province,district,published,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(rateId, 'CK-RATELIMIT', 'rate-limit-draft',
      'Rate limit draft', 'house', 'sale', 100000, 'สงขลา', 'หาดใหญ่', 0, nowIso, nowIso).run();
    const insertRows = async (rows, columns) => {
      for (let offset = 0; offset < rows.length; offset += 10) {
        const chunk = rows.slice(offset, offset + 10);
        await db.prepare(`INSERT INTO ${columns.table} (${columns.fields})
            VALUES ${chunk.map(() => '(' + columns.placeholders + ')').join(',')}`)
          .bind(...chunk.flat()).run();
      }
    };
    try {
      const sessionResponse = await fetchApi('/v1/media/properties/' + rateId + '/sessions?uploads=1',
        { method: 'POST', headers });
      assert.equal(sessionResponse.status, 201);
      const session = await sessionResponse.json();
      await insertRows(Array.from({ length: 130 }, () =>
        [crypto.randomUUID(), rateId, uid, 'property', 100, nowIso]), {
        table: 'media_upload_events',
        fields: 'id, owner_id, staff_uid, kind, byte_size, created_at',
        placeholders: '?,?,?,?,?,?',
      });
      const blocked = await fetchApi('/v1/media/properties/' + rateId, { method: 'POST',
        headers: { ...headers, 'X-Upload-Session': session.session_id,
          'Content-Type': 'image/png', 'Content-Length': String(png.length) }, body: png });
      assert.equal(blocked.status, 429);
      assert.equal((await blocked.json()).error, 'Upload rate limit reached');
      await insertRows(Array.from({ length: 60 }, () =>
        [crypto.randomUUID(), rateId, uid, nowIso, futureIso, 1, 0]), {
        table: 'media_upload_sessions',
        fields: 'id, owner_id, created_by, created_at, expires_at, max_uploads, used_uploads',
        placeholders: '?,?,?,?,?,?,?',
      });
      const sessionBlocked = await fetchApi('/v1/media/properties/' + rateId + '/sessions?uploads=1',
        { method: 'POST', headers });
      assert.equal(sessionBlocked.status, 429);
      assert.equal((await sessionBlocked.json()).error, 'Upload session rate limit reached');
    } finally {
      // Cascades remove this draft's upload events and sessions.
      await db.prepare('DELETE FROM properties WHERE id=?').bind(rateId).run();
    }
  });
  await t.test('delete requires observed revision and preserves soft-deleted row', async () => {
    const endpoint = '/v1/admin/properties/' + created.id;
    assert.equal((await fetchApi(endpoint, { method: 'DELETE', headers,
      body: JSON.stringify({ expected_updated_at: '2026-01-01T00:00:00.000Z' }) })).status, 409);
    assert.equal((await fetchApi(endpoint, { method: 'DELETE', headers,
      body: JSON.stringify({ expected_updated_at: created.updated_at }) })).status, 200);
    assert.equal((await fetchApi(endpoint, { headers })).status, 404);
    assert.ok((await db.prepare('SELECT deleted_at FROM properties WHERE id=?').bind(created.id).first()).deleted_at);
  });
  await t.test('bounded orphan sweep deletes only unreferenced aged media and reports status', async () => {
    const agedOrphanA = 'properties/orphan-sweep/aged-a.png';
    const agedOrphanB = 'properties/orphan-sweep/aged-b.png';
    const keptKey = 'properties/orphan-sweep/kept.png';
    const keptMedia = '00000000-0000-4000-8000-000000000014';
    const recentKey = 'properties/orphan-sweep/recent.png';
    await publicBucket.put(agedOrphanA, png);
    await publicBucket.put(agedOrphanB, png);
    await publicBucket.put(keptKey, png);
    await db.prepare('INSERT INTO property_media(id,property_id,object_key,public_url,content_type,byte_size,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(keptMedia, draftId, keptKey, '/v1/media/properties/' + keptMedia, 'image/png', png.length, '2026-10-20').run();
    try {
      // The sweep is opt-in and does nothing without MEDIA_SWEEP_ENABLED.
      assert.equal(await sweep({ DB: db, PROPERTY_MEDIA: publicBucket }), null);
      // A future clock simulates objects older than the one-hour safety window.
      const future = Date.now() + 24 * 60 * 60 * 1000;
      const aged = await sweep({ DB: db, PROPERTY_MEDIA: publicBucket, MEDIA_SWEEP_ENABLED: 'true' },
        { force: true, now: future });
      assert.ok(aged.deleted >= 2);
      assert.equal(await publicBucket.head(agedOrphanA), null);
      assert.equal(await publicBucket.head(agedOrphanB), null);
      assert.ok(await publicBucket.head(keptKey), 'referenced media must never be swept');
      assert.ok(aged.referenced >= 1);
      const stored = await db.prepare('SELECT value_json FROM settings WHERE key=?')
        .bind('media_orphan_sweep_status').first();
      assert.ok(stored?.value_json);
      assert.equal(JSON.parse(stored.value_json).deleted, aged.deleted);
      // With the real clock, freshly uploaded objects are never touched.
      await publicBucket.put(recentKey, png);
      const fresh = await sweep({ DB: db, PROPERTY_MEDIA: publicBucket, MEDIA_SWEEP_ENABLED: 'true' }, { force: true });
      assert.ok(fresh.skipped_recent >= 1);
      assert.ok(await publicBucket.head(recentKey));
      // Status is staff-only and never exposes maintenance data anonymously.
      assert.equal((await fetchApi('/v1/admin/media/sweep')).status, 401);
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('AGENT', uid).run();
      assert.equal((await fetchApi('/v1/admin/media/sweep', { headers })).status, 403);
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
      const status = await fetchApi('/v1/admin/media/sweep', { headers });
      assert.equal(status.status, 200);
      const payload = await status.json();
      assert.equal(payload.enabled, true);
      assert.equal(payload.data.deleted, fresh.deleted);
    } finally {
      await db.prepare('UPDATE profiles SET role=? WHERE uid=?').bind('ADMIN', uid).run();
      await db.prepare('DELETE FROM property_media WHERE id=?').bind(keptMedia).run();
      for (const key of [agedOrphanA, agedOrphanB, keptKey, recentKey])
        await publicBucket.delete(key);
      await db.prepare("DELETE FROM settings WHERE key LIKE 'media_orphan_sweep%'").run();
    }
  });
});
