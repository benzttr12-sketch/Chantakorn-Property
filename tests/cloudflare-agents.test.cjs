const test = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./load-ts.cjs');

function loadClient({ origin = 'https://api.example.test', token = 'firebase-id-token', signedIn = true, fetchImpl } = {}) {
  const auth = {
    authStateReady: async () => {},
    currentUser: signedIn ? { getIdToken: async () => token } : null,
  };
  return loader(
    { '@/lib/firebase/client': { auth } },
    { fetch: fetchImpl, Headers, URL, process: { env: { NEXT_PUBLIC_CLOUDFLARE_API_ORIGIN: origin } } },
  )('lib/cloudflare-agents.ts');
}

test('cloudflareListPublicAgents paginates without credentials and guards against duplicate cursors', async () => {
  const calls = [];
  const client = loadClient({
    signedIn: false,
    fetchImpl: async (url, options) => {
      calls.push({ url, auth: options.headers.get('Authorization'), cache: options.cache });
      if (url.endsWith('/v1/agents?limit=100')) {
        return { ok: true, json: async () => ({ data: [{ id: 'a1', name: 'One' }], next_cursor: 'a1' }) };
      }
      return { ok: true, json: async () => ({ data: [{ id: 'a2', name: 'Two' }], next_cursor: null }) };
    },
  });
  const rows = await client.cloudflareListPublicAgents();
  assert.deepEqual(Array.from(rows, r => r.id), ['a1', 'a2']);
  assert.equal(calls[0].auth, null);
  assert.equal(calls[0].cache, 'no-store');
  assert.equal(calls[1].url, 'https://api.example.test/v1/agents?limit=100&cursor=a1');

  const looping = loadClient({
    fetchImpl: async () => ({ ok: true, json: async () => ({ data: [{ id: 'a1' }], next_cursor: 'a1' }) }),
  });
  await assert.rejects(looping.cloudflareListPublicAgents(), /cursor ซ้ำ/);
});

test('cloudflareSaveAgent and cloudflareDeleteAgent attach Firebase ID tokens and validate IDs', async () => {
  const requests = [];
  const client = loadClient({
    fetchImpl: async (url, options) => {
      requests.push({ url, method: options.method, auth: options.headers.get('Authorization'), body: options.body });
      if (options.method === 'PUT') return { ok: true, json: async () => ({ data: { id: 'agent-1', name: 'Advisor' } }) };
      return { ok: true, json: async () => ({ ok: true }) };
    },
  });
  const saved = await client.cloudflareSaveAgent({
    id: 'agent-1', name: 'Advisor', rank: 'นายหน้า', title: 'ที่ปรึกษา',
    phone: '081-604-0097', line_id: '@930xzcyi', facebook: '', email: '',
    photo_url: '', bio: '', specialty: '', zone: '', experienceYears: 1,
    closedDeals: 2, rating: 5, languages: ['ไทย'],
  });
  assert.equal(saved.id, 'agent-1');
  assert.equal(requests[0].method, 'PUT');
  assert.equal(requests[0].auth, 'Bearer firebase-id-token');
  assert.equal(requests[0].url, 'https://api.example.test/v1/admin/agents/agent-1');

  await client.cloudflareDeleteAgent('agent-1');
  assert.equal(requests[1].method, 'DELETE');
  assert.equal(requests[1].auth, 'Bearer firebase-id-token');

  await assert.rejects(client.cloudflareDeleteAgent('../bad'), /รหัสนายหน้าไม่ถูกต้อง/);
});

test('cloudflareSaveAgent rejects unauthenticated staff sessions and invalid API origins', async () => {
  const unsigned = loadClient({ signedIn: false, fetchImpl: async () => { throw Error('unexpected'); } });
  await assert.rejects(unsigned.cloudflareDeleteAgent('agent-1'), /กรุณาเข้าสู่ระบบพนักงาน/);

  const badOrigin = loadClient({ origin: 'http://insecure.example.test', fetchImpl: async () => { throw Error('unexpected'); } });
  await assert.rejects(badOrigin.cloudflareListPublicAgents(), /HTTPS/);
});
