const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');

function inquiries(exists = true) {
  const writes = [], events = [], logs = [];
  let scans = 0;
  const store = load({
    '@/lib/backend': { dataBackend: 'firebase', useCloudflarePropertyBackend: true },
    '@/lib/firebase/client': { db: {} }, '@/lib/store/agents-store': { getAgents: () => [] },
    '@/lib/store/property-history-store': {}, '@/lib/property-media': {}, '@/lib/inquiry-submit': {}, '@/lib/staff-api': {},
    '@/lib/store/activity-store': { logSystemActivity: async entry => { logs.push(entry); } },
    'firebase/firestore': {
      doc: (_db, name, id) => name + '/' + id,
      collection: () => 'inquiries',
      getDocs: async () => { scans++; return { docs: [
        { id: 'old', data: () => ({ phone: null }) },
        { id: 'date', data: () => ({ created_at: '2024-01-01' }) },
        { id: 'stamp', data: () => ({ created_at: { toMillis: () => Date.parse('2026-12-01') } }) },
      ] }; },
      runTransaction: async (_db, action) => action({
        get: async () => ({ exists: () => exists, data: () => ({ name: 'Example', status: 'new' }) }),
        update: (doc, patch) => writes.push([doc, patch.status]),
      }),
    },
  }, { Event, window: { dispatchEvent: event => events.push(event.type) } })('lib/store/properties-store.ts');
  return { store, writes, events, logs, scans: () => scans };
}

test('legacy inquiries with missing contacts and timestamp dates still render in order', async () => {
  const { store } = inquiries();
  const rows = await store.fetchInquiries();
  assert.deepEqual(Array.from(rows, item => item.id), ['stamp', 'date', 'old']);
  assert.equal(rows[2].phone, '');
  assert.equal(rows[2].created_at, '');
});

test('a missing inquiry is never recreated on a status change', async () => {
  const context = inquiries(false);
  assert.equal(await context.store.updateInquiryStatus('missing', 'scheduled'), null);
  assert.equal(context.writes.length + context.events.length + context.logs.length, 0);
});

test('a successful inquiry change updates one record, logs once and refreshes the badge', async () => {
  const context = inquiries();
  const row = await context.store.updateInquiryStatus('lead', 'scheduled');
  assert.deepEqual(context.writes, [['inquiries/lead', 'scheduled']]);
  assert.equal(context.scans(), 0);
  assert.equal(row.status, 'scheduled');
  assert.deepEqual(context.events, ['staff-inquiries-updated']);
  assert.equal(context.logs.length, 1);
  assert.match(context.logs[0].description, /นัดชมแล้ว/);
});

test('a stalled read can fail without blocking the independent successful dashboard source', async () => {
  const { staffRead } = load()('lib/admin-read.ts');
  const [catalog, contacts] = await Promise.allSettled([staffRead(Promise.resolve(['one'])), staffRead(new Promise(() => {}), 5)]);
  assert.deepEqual(catalog.value, ['one']);
  assert.match(contacts.reason.message, /ลองโหลดอีกครั้ง/);
});
