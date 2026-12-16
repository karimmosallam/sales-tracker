// 0.2.6 and 0.2.7 security batches: no sign-up in the app, offline copy belongs to one signed-in user and goes on sign-out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './fakedom.mjs';

const { store, SupabaseBackend, AUTH_KEY } = await import('../js/store.js');
await store.init();
await store.loadAll();
const readCache = () => JSON.parse(localStorage.getItem('st-cache-v1') || 'null');
const goOffline = () => { store.backend.getSettings = async () => { throw new Error('offline'); }; store.ready = false; };

test('the app has no sign-up code', () => {
  for (const f of ['../js/store.js', '../js/app.js', '../js/config.js']) {
    assert.ok(!/signUp|ALLOW_SIGNUP/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), `${f} still mentions sign-up`);
  }
  assert.equal(typeof store.backend.signUp, 'undefined');
});

test('the offline copy is saved with the signed-in user id', async () => {
  await store.save('employers', { name: 'E' });
  assert.equal(readCache().uid, 'demo');
});

test('offline start loads the copy for the same user', async () => {
  const saved = store.get('employers', store.list('employers')[0].id);
  const real = store.backend.getSettings;
  goOffline();
  await store.loadAll();
  assert.equal(store.online, false);
  assert.equal(store.get('employers', saved.id)?.name, 'E');
  store.backend.getSettings = real;
});

test('a copy saved by another user, or an old copy without an owner, is never loaded', async () => {
  const real = store.backend.getSettings;
  for (const uid of ['someone-else', undefined]) {
    const c = readCache(); c.uid = uid; if (uid === undefined) delete c.uid;
    localStorage.setItem('st-cache-v1', JSON.stringify(c));
    store.data.employers = []; goOffline();
    await assert.rejects(() => store.loadAll(), /offline/);
    assert.equal(store.list('employers').length, 0, 'other user data not shown');
  }
  store.backend.getSettings = real; store.ready = true;
});

const setOnline = (v) => Object.defineProperty(globalThis.navigator, 'onLine', { value: v, configurable: true, writable: true });
const login = { access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: 'u1' } }; // expired long ago
const saveLogin = () => localStorage.setItem(AUTH_KEY, JSON.stringify(login));
const noNetwork = { data: { session: null }, error: { name: 'AuthRetryableFetchError' } };

test('the login is stored under the name supabase-js uses, so existing logins stay valid', async () => {
  const { createClient } = await import('../vendor/supabase-js-2.120.1.mjs');
  const { SUPABASE_URL } = await import('../js/config.js');
  const sb = createClient(SUPABASE_URL, 'k', { auth: { persistSession: false, autoRefreshToken: false } });
  assert.equal(sb.auth.storageKey, AUTH_KEY);
});

test('signing out removes the login and the offline copy, whatever the server does', async (t) => {
  t.after(() => setOnline(true));
  const failures = {
    ok: async () => ({ error: null }),
    'error returned': async () => ({ error: { name: 'AuthRetryableFetchError' } }),
    'error thrown': async () => { throw new Error('network'); },
  };
  for (const [name, signOut] of Object.entries(failures)) {
    const b = new SupabaseBackend();
    b.sb = { auth: { signOut } };
    saveLogin(); localStorage.setItem('st-cache-v1', '{"uid":"u1"}');
    await b.signOut();
    assert.equal(localStorage.getItem(AUTH_KEY), null, `login left after: ${name}`);
    assert.equal(localStorage.getItem('st-cache-v1'), null, `offline copy left after: ${name}`);
  }
  // Offline: no server call at all, still signed out.
  setOnline(false);
  const b = new SupabaseBackend();
  b.sb = { auth: { signOut: () => assert.fail('called the server while offline') } };
  saveLogin(); localStorage.setItem('st-cache-v1', '{"uid":"u1"}');
  await b.signOut();
  assert.equal(localStorage.getItem(AUTH_KEY), null);
  assert.equal(localStorage.getItem('st-cache-v1'), null);
  assert.equal(await b.session(), null);
});

test('a server that never answers does not block signing out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const b = new SupabaseBackend();
  b.sb = { auth: { signOut: () => new Promise(() => {}) } };
  saveLogin();
  const done = b.signOut();
  t.mock.timers.tick(5000);
  await done;
  assert.equal(localStorage.getItem(AUTH_KEY), null);
});

test('an expired login still identifies the user when there is no network', async (t) => {
  t.after(() => { setOnline(true); localStorage.removeItem(AUTH_KEY); });
  saveLogin();
  const b = new SupabaseBackend();
  // Phone says online, but the server cannot be reached.
  b.sb = { auth: { getSession: async () => noNetwork } };
  assert.equal((await b.session()).user.id, 'u1');
  // Phone says offline: answered at once, without supabase-js.
  setOnline(false);
  b.sb = { auth: { getSession: () => assert.fail('waited for supabase-js while offline') } };
  assert.equal((await b.session()).user.id, 'u1');
  await assert.rejects(() => b.getSettings(), /offline/);
  // Damaged or missing login: sign in again.
  localStorage.setItem(AUTH_KEY, '{broken'); assert.equal(await b.session(), null);
  localStorage.removeItem(AUTH_KEY); assert.equal(await b.session(), null);
});

test('a login the server refuses is not used', async (t) => {
  t.after(() => localStorage.removeItem(AUTH_KEY));
  saveLogin();
  const b = new SupabaseBackend();
  b.sb = { auth: { getSession: async () => ({ data: { session: null }, error: { name: 'AuthApiError', status: 400 } }) } };
  assert.equal(await b.session(), null);
});

test('offline start with an expired login opens the copy of that user only', async (t) => {
  const real = store.backend;
  t.after(() => { setOnline(true); store.backend = real; store.ready = true; localStorage.removeItem(AUTH_KEY); });
  saveLogin(); setOnline(false);
  store.backend = new SupabaseBackend();
  const copy = (uid) => localStorage.setItem('st-cache-v1', JSON.stringify({ at: 'x', uid, settings: {}, data: { employers: [{ id: 'e1', name: 'Mine' }] } }));
  copy('someone-else'); store.data.employers = []; store.ready = false;
  await assert.rejects(() => store.loadAll(), /offline/);
  assert.equal(store.list('employers').length, 0);
  copy('u1');
  await store.loadAll();
  assert.equal(store.online, false);
  assert.equal(store.get('employers', 'e1').name, 'Mine');
});
