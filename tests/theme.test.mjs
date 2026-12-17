// Theme choice (0.2.10): theme.js is a classic script, so it is run here the way a browser would run it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import './fakedom.mjs';

const src = fs.readFileSync(new URL('../js/theme.js', import.meta.url), 'utf8');
const meta = (media, content) => {
  const a = { content, ...(media ? { media } : {}) };
  return { dataset: {}, getAttribute: (k) => a[k] ?? null, setAttribute: (k, v) => { a[k] = String(v); }, removeAttribute: (k) => { delete a[k]; }, a };
};
const metas = [meta('(prefers-color-scheme: light)', '#F2F2F7'), meta('(prefers-color-scheme: dark)', '#000000')];
document.documentElement = { dataset: {} };
document.querySelectorAll = (q) => (q === 'meta[name="theme-color"]' ? metas : []);
const load = () => new Function(src)(); // a page load: run the script again, same localStorage
const root = () => document.documentElement.dataset.theme;

test('default is automatic: no data-theme, metas keep their media', () => {
  localStorage.removeItem('theme'); load();
  assert.equal(root(), undefined);
  assert.equal(window.currentTheme(), 'auto');
  assert.equal(metas[0].a.media, '(prefers-color-scheme: light)');
  assert.equal(metas[1].a.media, '(prefers-color-scheme: dark)');
});

test('each choice sets or removes data-theme and the theme-color metas', () => {
  window.applyTheme('dark');
  assert.equal(root(), 'dark');
  assert.deepEqual(metas.map((m) => [m.a.content, m.a.media]), [['#000000', undefined], ['#000000', undefined]]);
  window.applyTheme('light');
  assert.equal(root(), 'light');
  assert.deepEqual(metas.map((m) => [m.a.content, m.a.media]), [['#F2F2F7', undefined], ['#F2F2F7', undefined]]);
  window.applyTheme('auto');
  assert.equal(root(), undefined);
  assert.deepEqual(metas.map((m) => [m.a.content, m.a.media]), [['#F2F2F7', '(prefers-color-scheme: light)'], ['#000000', '(prefers-color-scheme: dark)']]);
  window.applyTheme('nonsense');
  assert.equal(root(), undefined);
  assert.equal(localStorage.getItem('theme'), 'auto');
});

test('the saved choice survives a reload, and sign-out does not clear it', async () => {
  window.applyTheme('dark');
  delete document.documentElement.dataset.theme; // a fresh page
  load();
  assert.equal(root(), 'dark');
  assert.equal(window.currentTheme(), 'dark');
  const { store } = await import('../js/store.js');
  assert.ok(!/localStorage\.clear|removeItem\(['"]theme/.test(fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8')));
  assert.equal(localStorage.getItem('theme'), 'dark');
  void store;
});

test('the Settings screen offers Automatic / Light / Dark and tapping applies it', async () => {
  const { SettingsScreen } = await import('../js/screens/settings.js');
  const { store } = await import('../js/store.js');
  await store.init(); await store.loadAll();
  window.applyTheme('auto');
  const find = (n, f, out = []) => { if (typeof n !== 'object' || !n) return out; if (f(n)) out.push(n); (n.children || []).forEach((c) => find(c, f, out)); return out; };
  const tree = SettingsScreen();
  const chipsEl = find(tree, (n) => n.classList?.contains('chips') && /Automatic/.test(n.textContent))[0];
  assert.ok(chipsEl, 'Appearance chips present');
  assert.equal(chipsEl.textContent, 'AutomaticLightDark');
  const dark = chipsEl.children.find((c) => c.textContent === 'Dark');
  dark.listeners.click[0]?.() ?? dark.onclick?.();
  assert.equal(root(), 'dark');
  assert.equal(localStorage.getItem('theme'), 'dark');
});
