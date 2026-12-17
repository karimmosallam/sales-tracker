// Daily sentence on Home (0.2.11).
import test from 'node:test';
import assert from 'node:assert/strict';
import './fakedom.mjs';
const { dailyLine, today, addDays } = await import('../js/dates.js');
const { store } = await import('../js/store.js');
const { HomeScreen } = await import('../js/screens/home.js');
const { SettingsScreen } = await import('../js/screens/settings.js');
await store.init(); await store.loadAll();

const find = (n, f, out = []) => { if (typeof n !== 'object' || !n) return out; if (f(n)) out.push(n); (n.children || []).forEach((c) => find(c, f, out)); return out; };
const italic = () => find(HomeScreen(), (n) => n.style?.fontStyle === 'italic');
const LIST = 'One\nTwo\nThree';

test('an empty list shows nothing', async () => {
  for (const v of ['', null, undefined, ' \n\r\n ']) assert.equal(dailyLine(v, '2026-12-17'), '');
  assert.equal(store.settings.motivation_lines, '');
  assert.equal(italic().length, 0);
});

test('same day = same sentence', () => {
  assert.equal(dailyLine(LIST, '2026-12-17'), dailyLine(LIST, '2026-12-17'));
  assert.ok(LIST.split('\n').includes(dailyLine(LIST, '2026-12-17')));
});

test('next day = next sentence, and the list wraps in order', () => {
  const lines = LIST.split('\n');
  let i = lines.indexOf(dailyLine(LIST, '2026-12-25'));
  for (let k = 1; k <= 14; k++) { // crosses the new year
    i = (i + 1) % lines.length;
    assert.equal(dailyLine(LIST, addDays('2026-12-25', k)), lines[i]);
  }
  assert.equal(dailyLine(LIST, '2025-12-31'), 'Three', 'a date before the start day still works');
  assert.equal(dailyLine('Only', '2026-12-18'), 'Only');
});

test('blank lines and spaces are ignored', () => {
  assert.equal(dailyLine(' A \r\n\n B ', '2026-01-01'), 'A');
  assert.equal(dailyLine(' A \r\n\n B ', '2026-01-02'), 'B');
});

test('My sentences saves from Settings and Home shows it above everything but the title', async () => {
  const box = find(SettingsScreen(), (n) => n.tagName === 'TEXTAREA')[0];
  assert.ok(box, 'textarea present');
  box.value = LIST;
  box.listeners.change[0]({ target: box });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(store.settings.motivation_lines, LIST);
  assert.equal(find(SettingsScreen(), (n) => n.tagName === 'TEXTAREA')[0].textContent, LIST);
  const [line, ...more] = italic();
  assert.equal(more.length, 0);
  assert.equal(line.textContent, dailyLine(LIST, today()));
  assert.ok(line.classList.contains('hint'));
  assert.equal(HomeScreen().children[1].textContent, line.textContent);
});
