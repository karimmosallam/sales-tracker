// 0.2.8 fast start: boot() shows the same user's offline copy at once and refreshes from Supabase in the background.
// Runs the real app.js against a fake Supabase whose answers the test holds back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { El, body } from './fakedom.mjs';

const { store, SupabaseBackend, AUTH_KEY } = await import('../js/store.js');

const CACHE = 'st-cache-v1';
const login = (id) => localStorage.setItem(AUTH_KEY, JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id } }));
const copy = (uid, name) => localStorage.setItem(CACHE, JSON.stringify({ at: 'x', uid, settings: { current_employer_id: 'e1' }, data: { employers: [{ id: 'e1', name }] } }));
const readCopy = () => JSON.parse(localStorage.getItem(CACHE) || 'null');
const wait = (ms = 60) => new Promise((r) => { setTimeout(r, ms); }); // longer than the router's 30 ms redraw delay
const later = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const signedIn = (id = 'u1') => ({ data: { session: { user: { id } } }, error: null });
const refused = { data: { session: null }, error: { name: 'AuthApiError', status: 400 } };
const noNetwork = { data: { session: null }, error: { name: 'AuthRetryableFetchError' } };

const SPLASH = '<div class="splash" role="status" aria-label="Loading"></div>';
let n = 0;
/** Boots a fresh app.js. session and data are what the server answers (promises may be held back). */
async function boot(t, { session, data = () => [] }) {
  const app = new El('main');
  app.contains = (x) => x?.inApp === true;
  // index.html starts #app with the splash; app.js keeps that markup and shows it instead of "Loading…"
  Object.defineProperty(app, 'innerHTML', { configurable: true, get: () => SPLASH, set(v) { this.children = [String(v)]; } });
  document.getElementById = () => app;
  document.activeElement = null;
  location.hash = '#/home';
  location.reload = () => { location.reloaded = true; };
  location.reloaded = false;
  store.listeners.clear();
  store.ready = false; store.online = true; store.uid = undefined;
  for (const k of Object.keys(store.data)) store.data[k] = [];
  const b = new SupabaseBackend();
  b.init = async () => { b.sb = { auth: { getSession: () => session, signOut: async () => ({}) } }; };
  b.getSettings = async () => ({ current_employer_id: 'e1' });
  b.selectAll = async (table) => data(table);
  store.backend = b;
  t.after(() => { localStorage.removeItem(AUTH_KEY); localStorage.removeItem(CACHE); document.activeElement = null; });
  await import(`../js/app.js?boot=${++n}`);
  await wait();
  return app;
}
const employers = (name) => (table) => (table === 'employers' ? [{ id: 'e1', name }] : []);

test('the offline copy is on screen before the server answers, then the fresh data replaces it', async (t) => {
  login('u1'); copy('u1', 'From copy');
  const server = later();
  const app = await boot(t, { session: server.promise, data: employers('From server') });
  assert.match(app.textContent, /From copy/);
  assert.doesNotMatch(app.textContent, /Loading|Offline/);
  server.resolve(signedIn());
  await wait();
  assert.match(app.textContent, /From server/);
  assert.equal(readCopy().data.employers[0].name, 'From server');
});

test('no offline copy, a damaged one, or one of another user: waits for the network', async (t) => {
  for (const prepare of [() => localStorage.removeItem(CACHE), () => localStorage.setItem(CACHE, '{broken'), () => copy('someone-else', 'Not mine')]) {
    login('u1'); prepare();
    const server = later();
    const app = await boot(t, { session: signedIn(), data: async (table) => { await server.promise; return employers('From server')(table); } });
    assert.match(app.textContent, /class="splash"/);
    assert.doesNotMatch(app.textContent, /Loading…/);
    assert.equal(store.list('employers').length, 0);
    server.resolve();
    await wait();
    assert.match(app.textContent, /From server/);
  }
});

test('a copy without a login on this device is not shown: sign in first', async (t) => {
  copy('u1', 'From copy');
  const app = await boot(t, { session: { data: { session: null }, error: null } });
  assert.match(app.textContent, /Sign in/);
  assert.doesNotMatch(app.textContent, /From copy/);
  assert.equal(store.list('employers').length, 0);
});

test('expired login and no network: the copy stays on screen and is marked offline', async (t) => {
  login('u1'); copy('u1', 'From copy');
  const server = later();
  const app = await boot(t, { session: server.promise, data: () => { throw new Error('network'); } });
  assert.match(app.textContent, /From copy/);
  server.resolve(noNetwork);
  await wait();
  assert.match(app.textContent, /From copy/);
  assert.match(app.textContent, /Offline/);
  assert.equal(readCopy().data.employers[0].name, 'From copy');
});

test('a login the server refuses closes the data and asks to sign in', async (t) => {
  login('u1'); copy('u1', 'From copy');
  const server = later();
  const app = await boot(t, { session: server.promise });
  assert.match(app.textContent, /From copy/);
  server.resolve(refused);
  await wait();
  assert.match(app.textContent, /Sign in/);
  store.emit(); // nothing may draw the data over the sign-in screen
  await wait();
  assert.match(app.textContent, /Sign in/);
  assert.doesNotMatch(app.textContent, /From copy/);
  assert.ok(!body.classList.contains('ready'), 'tab bar hidden');
});

test('signing out while the background refresh runs does not bring the copy back', async (t) => {
  login('u1'); copy('u1', 'From copy');
  const server = later();
  await boot(t, { session: signedIn(), data: async (table) => { await server.promise; return employers('From server')(table); } });
  await store.backend.signOut();
  server.resolve();
  await wait();
  assert.equal(localStorage.getItem(CACHE), null);
  assert.equal(localStorage.getItem(AUTH_KEY), null);
});

test('with a PIN, nothing from the copy is shown before it is entered', async (t) => {
  login('u1'); copy('u1', 'From copy');
  localStorage.setItem('st-lock', JSON.stringify({ salt: 's', hash: 'h' }));
  t.after(() => { localStorage.removeItem('st-lock'); body.children = []; });
  const app = await boot(t, { session: signedIn(), data: employers('From server') });
  assert.equal(app.textContent, '');
});

test('the refresh waits while the user is typing', async (t) => {
  login('u1'); copy('u1', 'From copy');
  const server = later();
  const app = await boot(t, { session: server.promise, data: employers('From server') });
  document.activeElement = { tagName: 'INPUT', inApp: true };
  server.resolve(signedIn());
  await wait();
  assert.equal(store.get('employers', 'e1').name, 'From server');
  assert.match(app.textContent, /From copy/, 'screen not redrawn under the user');
  document.activeElement = null;
  for (const fn of app.listeners.focusout) fn();
  await wait(560);
  assert.match(app.textContent, /From server/);
});

test('a copy without employers does not send the user to Settings before the server answers', async (t) => {
  login('u1'); localStorage.setItem(CACHE, JSON.stringify({ at: 'x', uid: 'u1', settings: {}, data: {} }));
  const server = later();
  await boot(t, { session: server.promise, data: employers('From server') });
  assert.equal(location.hash, '#/home');
  server.resolve(signedIn());
  await wait();
  assert.equal(location.hash, '#/home');
});
