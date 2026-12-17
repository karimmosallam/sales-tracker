// Settings: employer, target, preferences, notifications, app lock, lists, import/export.

import { h, header, row, section, button, toast, empty, sheet, chips } from '../ui.js';
import { store } from '../store.js';
import { editRecord } from '../forms.js';
import { full } from '../money.js';
import { DEMO, APP_VERSION } from '../config.js';
import { enablePush, pushState } from '../push.js';
import { lockEnabled, setupLock, disableLock } from '../lock.js';
import { exportWorkbook, importWorkbook } from '../excel.js';
import { downloadBackup, restoreFromFile, lastBackup } from '../backup.js';
import { today, addDays } from '../dates.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function select(value, options, onChange) {
  return h('select', { onchange: (e) => onChange(e.target.value) },
    options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
}
function pref(name, control) {
  return h('div', { class: 'field inline' }, h('label', {}, name), control);
}
const save = (patch) => store.saveSettings(patch).then(() => toast('Saved')).catch((e) => toast(e.message, 'red'));

/** A newly added employer becomes the current one (editing an existing one does not change it). */
export async function selectNewEmployer(saved, row) {
  if (!row?.id && saved?.id) await store.saveSettings({ current_employer_id: saved.id });
}

export function SettingsScreen() {
  const s = store.settings;
  const year = new Date().getFullYear();
  const emps = store.list('employers');
  const target = store.list('targets', { allEmployers: true }).find((t) => t.employer_id === s.current_employer_id && Number(t.year) === year);
  const pushInfo = h('span', { class: 'hint' }, '…');
  pushState().then((t) => { pushInfo.textContent = t; });

  return h('div', {},
    header('Settings', { back: true }),
    DEMO ? h('p', { class: 'card warn' }, 'Demo mode: data is kept in this browser only. Add the Supabase keys in js/config.js to sync phone and laptop.') : null,

    section('Employer',
      pref('Current employer', select(s.current_employer_id || '', [['', '— choose —'], ...emps.map((e) => [e.id, e.name])], (v) => save({ current_employer_id: v || null }))),
      emps.map((e) => row({ title: e.name, sub: [e.start_date, e.end_date].filter(Boolean).join(' → '), onClick: () => editRecord('employers', e) })),
      button('+ Employer', () => editRecord('employers', {}, { title: 'New employer', afterSave: selectNewEmployer }), 'btn small')),

    section(`Target ${year}`,
      h('p', {}, target ? full(target.amount) : h('span', { class: 'hint' }, 'No target for the current employer')),
      s.current_employer_id ? button(target ? 'Edit target' : 'Set target', () => editRecord('targets', target || { employer_id: s.current_employer_id, year }, { title: `Target ${year}` }), 'btn small') : empty('Choose the current employer first.'),
      pref('Count achievement on', select(s.target_basis, [['invoiced', 'Invoices'], ['po', 'POs'], ['collected', 'Collections']], (v) => save({ target_basis: v })))),

    section('My sentences',
      h('p', { class: 'hint' }, 'One per line. Home shows one each day.'),
      h('textarea', { rows: 5, dir: 'auto', 'aria-label': 'My sentences', onchange: (e) => save({ motivation_lines: e.target.value }) }, s.motivation_lines || '')),

    section('Follow-ups',
      pref('Default follow-up for new quotes', select(s.default_follow_up, [['3d', '3 days'], ['1w', '1 week'], ['2w', '2 weeks'], ['none', 'None']], (v) => save({ default_follow_up: v }))),
      pref('Mark as stuck after (days)', h('input', { type: 'number', value: s.stale_days, min: 3, onchange: (e) => save({ stale_days: Number(e.target.value) || 14 }) }))),

    section('Notifications',
      pref('Morning summary at', h('input', { type: 'time', value: (s.morning_time || '08:00').slice(0, 5), onchange: (e) => save({ morning_time: e.target.value }) })),
      pref('Weekly review day', select(s.review_day, DAYS.map((d, i) => [i, d]), (v) => save({ review_day: Number(v) }))),
      pref('Weekly review at', h('input', { type: 'time', value: (s.review_time || '17:00').slice(0, 5), onchange: (e) => save({ review_time: e.target.value }) })),
      h('p', {}, 'This device: ', pushInfo),
      button('Turn on notifications on this device', async () => { try { await enablePush(); toast('Notifications on'); pushInfo.textContent = await pushState(); } catch (e) { toast(e.message, 'red'); } }, 'btn small'),
      h('p', { class: 'hint' }, 'On iPhone this works only from the app added to the Home Screen.')),

    section('Appearance (this device)',
      pref('Theme', chips([{ value: 'auto', label: 'Automatic' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }], window.currentTheme ? window.currentTheme() : 'auto', (v) => window.applyTheme?.(v)))),

    section('App lock (this device, optional)',
      h('p', { class: 'hint' }, lockEnabled() ? 'PIN on. Asked when the app opens and when you come back after a minute.' : 'Off'),
      lockEnabled() ? button('Turn off', () => { disableLock(); toast('App lock off'); store.emit(); }, 'btn small') : button('Set a PIN', () => setupLock().then(() => store.emit()), 'btn small')),

    section('Lists',
      button('Product lines', () => listEditor('product_lines', 'Product lines'), 'btn small ghost'),
      button('Areas', () => listEditor('areas', 'Areas'), 'btn small ghost')),

    section('Import and export',
      h('p', { class: 'hint' }, 'Import uses the fixed Excel template. Export uses the same format.'),
      h('a', { class: 'btn small ghost', href: './import/template.xlsx', download: 'sales-tracker-template.xlsx' }, 'Download template'),
      h('label', { class: 'btn small' }, 'Import Excel…', h('input', { type: 'file', accept: '.xlsx', hidden: true, onchange: (e) => e.target.files[0] && importWorkbook(e.target.files[0]) })),
      button('Export this week', () => exportWorkbook({ from: addDays(today(), -7), to: today() }), 'btn small'),
      button('Export everything', () => exportWorkbook({}), 'btn small ghost')),

    section('Full backup',
      h('p', { class: 'hint' }, `All employers, all tables, one file. Keep it on Google Drive. Last backup on this device: ${lastBackup() || 'never'}.`),
      button('Download full backup', downloadBackup, 'btn small'),
      h('label', { class: 'btn small ghost' }, 'Restore from backup…', h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: (e) => e.target.files[0] && restoreFromFile(e.target.files[0]) }))),

    section('Account',
      DEMO ? null : button('Sign out', async () => { await store.backend.signOut(); location.reload(); }, 'btn small danger'),
      h('p', { class: 'hint' }, `Version ${APP_VERSION}`)));
}

function listEditor(table, title) {
  const rows = store.list(table, { allEmployers: true }).sort((a, b) => (a.region || '').localeCompare(b.region || '') || a.name.localeCompare(b.name));
  const s = sheet(title, [
    ...rows.map((r) => row({ title: r.name, sub: r.region || r.brand, onClick: () => { s.close(); editRecord(table, r); } })),
    button('+ Add', () => { s.close(); editRecord(table, {}); }, 'btn small'),
  ]);
}
