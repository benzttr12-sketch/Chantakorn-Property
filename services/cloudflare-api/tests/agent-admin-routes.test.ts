import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/index.ts';
import { parseAgentInput } from '../src/agent-input.ts';

const env = {
  ALLOWED_ORIGIN: 'https://admin.example.test', FIREBASE_PROJECT_ID: 'test-chantakorn-auth',
  DB: {} as D1Database, PROPERTY_MEDIA: {} as R2Bucket, PRIVATE_MEDIA: {} as R2Bucket,
};

test('catalog agent reads require staff identity before accessing D1 and remain private', async () => {
  const response = await app.request('/v1/admin/agents', {}, env);
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await app.request('/v1/admin/agents', { method: 'POST' }, env)).status, 404);
});

test('catalog agent preflight allows only the configured origin and read method', async () => {
  const good = await app.request('/v1/admin/agents', {
    method: 'OPTIONS', headers: { Origin: env.ALLOWED_ORIGIN },
  }, env);
  assert.equal(good.status, 204);
  assert.equal(good.headers.get('Access-Control-Allow-Origin'), env.ALLOWED_ORIGIN);
  assert.equal(good.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS');
  assert.equal(good.headers.get('Access-Control-Allow-Headers'), 'Authorization');
  const bad = await app.request('/v1/admin/agents', {
    method: 'OPTIONS', headers: { Origin: 'https://other.example.test' },
  }, env);
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), null);
});

test('admin agent item preflight allows PUT/DELETE only for the configured origin', async () => {
  const good = await app.request('/v1/admin/agents/agent-1', {
    method: 'OPTIONS', headers: { Origin: env.ALLOWED_ORIGIN },
  }, env);
  assert.equal(good.status, 204);
  assert.equal(good.headers.get('Access-Control-Allow-Origin'), env.ALLOWED_ORIGIN);
  assert.equal(good.headers.get('Access-Control-Allow-Methods'), 'PUT, DELETE, OPTIONS');
  assert.equal(good.headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type');
  const bad = await app.request('/v1/admin/agents/agent-1', {
    method: 'OPTIONS', headers: { Origin: 'https://other.example.test' },
  }, env);
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), null);
});

test('admin agent mutations fail closed when writes are disabled, origin is unapproved, or unauthenticated', async () => {
  const disabled = await app.request('/v1/admin/agents/agent-1', {
    method: 'PUT', headers: { Origin: env.ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Advisor' }),
  }, env);
  assert.equal(disabled.status, 503);
  assert.equal(disabled.headers.get('Cache-Control'), 'private, no-store');

  const writableEnv = { ...env, PROPERTY_WRITES_ENABLED: 'true' };
  const wrongOrigin = await app.request('/v1/admin/agents/agent-1', {
    method: 'DELETE', headers: { Origin: 'https://other.example.test' },
  }, writableEnv);
  assert.equal(wrongOrigin.status, 503);

  const unauthPut = await app.request('/v1/admin/agents/agent-1', {
    method: 'PUT', headers: { Origin: env.ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Advisor' }),
  }, writableEnv);
  assert.equal(unauthPut.status, 401);
  assert.equal(unauthPut.headers.get('Cache-Control'), 'private, no-store');

  const unauthDel = await app.request('/v1/admin/agents/agent-1', {
    method: 'DELETE', headers: { Origin: env.ALLOWED_ORIGIN },
  }, writableEnv);
  assert.equal(unauthDel.status, 401);
});

test('public agent list rejects malformed query parameters before touching D1', async () => {
  for (const query of ['limit=0', 'limit=101', 'limit=01', 'limit=1&limit=2', 'cursor=', 'cursor=../secret', 'unknown=1']) {
    const res = await app.request(`/v1/agents?${query}`, {}, env);
    assert.equal(res.status, 400);
  }
});

test('parseAgentInput validates extended profile fields and rejects unsafe photo URLs or unknown keys', () => {
  const valid = parseAgentInput({
    id: 'agent-1',
    name: 'สมชาย จันทกร',
    rank: 'แอดมิน',
    title: 'ผู้บริหาร',
    phone: '081-604-0097',
    line_id: '@930xzcyi',
    facebook: 'https://facebook.com/chantakorn',
    email: 'contact@chantakornproperty.com',
    photo_url: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    bio: 'พร้อมดูแล',
    specialty: 'บ้านเดี่ยว, ที่ดิน',
    zone: 'หาดใหญ่',
    experienceYears: 8,
    closedDeals: 45,
    rating: 4.9,
    languages: ['ไทย', 'อังกฤษ'],
  }, 'agent-1');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.fields.closedDeals, 45);
    assert.equal(valid.fields.languagesJson, JSON.stringify(['ไทย', 'อังกฤษ']));
  }

  for (const bad of [
    { name: '' },
    { name: 'Ok', extra: 'nope' },
    { id: 'other-id', name: 'Ok' },
    { name: 'Ok', photo_url: 'javascript:alert(1)' },
    { name: 'Ok', photo_url: 'data:image/svg+xml;base64,PHN2Zz4=' },
    { name: 'Ok', rating: 5.5 },
    { name: 'Ok', experienceYears: -1 },
    { name: 'Ok', closedDeals: 1.5 },
    { name: 'Ok', languages: Array.from({ length: 11 }, (_, i) => `L${i}`) },
  ]) {
    assert.equal(parseAgentInput(bad, 'agent-1').ok, false);
  }
});
