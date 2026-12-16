// Tests for the review fixes (15 Dec 2026): duplicate save, exchange rate on currency switch,
// on-hold reminders, companies across employers, import per employer, stage history, full backup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { El, body } from './fakedom.mjs';

const { store } = await import('../js/store.js');
const { FIELDS } = await import('../js/models.js');
const { buildForm, editRecord, sameValue, changedOnly } = await import('../js/forms.js');
const { dueItems } = await import('../js/due.js');
const { planImport } = await import('../js/xlsxmap.js');
const { ReviewScreen } = await import('../js/screens/review.js');

// ---- helpers for the fake DOM ----
const walk = (el, fn) => { if (!el || typeof el !== 'object') return; fn(el); for (const c of el.children || []) walk(c, fn); };
const find = (root, pred) => { let hit; walk(root, (e) => { if (!hit && pred(e)) hit = e; }); return hit; };
const fire = (el, type, target = el) => Promise.all((el.listeners[type] || []).map((fn) => fn({ target, currentTarget: el, preventDefault() {} })));
const flush = () => new Promise((r) => setTimeout(r, 0));

await store.init();
await store.loadAll();
const empA = await store.save('employers', { name: 'Employer A' });
const empB = await store.save('employers', { name: 'Employer B' });
await store.saveSettings({ current_employer_id: empA.id });

test('changed fields only: blanks and number formats are not changes', () => {
  assert.ok(sameValue('', null));
  assert.ok(sameValue(5, '5.00'));
  assert.ok(!sameValue('a', 'b'));
  assert.deepEqual(changedOnly({ id: 'x', a: 1, b: '', c: 'new' }, { id: 'x', a: '1.00', b: null, c: 'old' }), { id: 'x', c: 'new' });
});

test('switching currency loads that currency\'s last rate, never the old one', () => {
  localStorage.setItem('st-rate-USD', '50');
  localStorage.setItem('st-rate-EUR', '55');
  const form = buildForm(FIELDS.purchase_orders, { po_no: 'P', value: 10, currency: 'USD' });
  assert.equal(form.values.rate_to_egp, '50');
  const sel = find(form.el, (e) => e.tagName === 'SELECT' && e.children.some((o) => o.attrs?.value === 'EUR'));
  fire(sel, 'change', { value: 'EUR' });
  assert.equal(form.values.rate_to_egp, '55');
  localStorage.removeItem('st-rate-USD');
  fire(sel, 'change', { value: 'USD' });
  assert.equal(form.values.rate_to_egp, '', 'no remembered USD rate: empty, so the form asks for it');
  assert.ok(form.read().errors.some((e) => /rate/i.test(e)));
  fire(sel, 'change', { value: 'EGP' });
  assert.equal(form.read().values.rate_to_egp, 1);
});

test('Save tapped again after a failed second step updates the same record (no duplicate)', async () => {
  let fail = true;
  const done = editRecord('quotations', { quote_no: 'DUP-1' }, {
    afterSave: async () => { if (fail) { fail = false; throw new Error('network'); } },
  });
  const sheetEl = body.children[body.children.length - 1];
  const saveBtn = find(sheetEl, (e) => e.tagName === 'BUTTON' && e.textContent === 'Save');
  await fire(saveBtn, 'click'); await flush();
  assert.equal(store.list('quotations').filter((q) => q.quote_no === 'DUP-1').length, 1);
  await fire(saveBtn, 'click');
  const saved = await done;
  assert.equal(store.list('quotations').filter((q) => q.quote_no === 'DUP-1').length, 1, 'still one quote');
  assert.equal(saved.quote_no, 'DUP-1');
});

test('on-hold items come back on their "check again" date', async () => {
  const q = await store.save('quotations', { quote_no: 'HOLD-1', status: 'on_hold', follow_up_date: '2020-01-01' });
  const p = await store.save('projects', { name: 'Hold project', status: 'on_hold', next_step_date: '2020-01-01' });
  const later = await store.save('quotations', { quote_no: 'HOLD-2', status: 'on_hold', follow_up_date: '2999-01-01' });
  const due = dueItems(store).map((d) => d.id);
  assert.ok(due.includes(q.id) && due.includes(p.id));
  assert.ok(!due.includes(later.id));
  const fn = readFileSync(new URL('../supabase/functions/send-reminders/index.ts', import.meta.url), 'utf8');
  assert.match(fn, /"negotiation", "on_hold"\]/);
  assert.match(fn, /\.in\("status", \["open", "on_hold"\]\)/);
});

test('companies show under every employer; quotes stay per employer', async () => {
  const co = await store.save('companies', { name: 'Shared Co', type: 'Other', scope: 'mine' });
  const qa = await store.save('quotations', { quote_no: 'A-ONLY' });
  assert.equal(co.employer_id, empA.id);
  await store.saveSettings({ current_employer_id: empB.id });
  assert.ok(store.list('companies').some((c) => c.id === co.id));
  assert.ok(!store.list('quotations').some((q) => q.id === qa.id));
  await store.saveSettings({ current_employer_id: empA.id });
});

test('import matches POs inside the chosen employer only; companies across all', () => {
  const def = JSON.parse(readFileSync(new URL('../import/columns.json', import.meta.url)));
  let n = 0;
  const data = {
    companies: [{ id: 'co1', name: 'Atrium', employer_id: 'emp-a' }],
    purchase_orders: [{ id: 'po-m', po_no: 'PO-7', employer_id: 'emp-a', value: 1, currency: 'EGP', rate_to_egp: 1 }],
  };
  const plan = planImport({ POs: [{ 'PO No': 'PO-7', 'PO date': '2026-12-01', Client: 'Atrium', Value: 5, Currency: 'EGP' }] }, def,
    { data, employerId: 'emp-b', uuid: () => `n${++n}` });
  assert.deepEqual(plan.errors, []);
  assert.notEqual(plan.tables.purchase_orders[0].id, 'po-m', 'Employer B PO-7 is new, Employer A PO-7 untouched');
  assert.equal(plan.tables.purchase_orders[0].client_id, 'co1');
  assert.equal(plan.tables.companies, undefined, 'no duplicate company');
});

test('stage history records real moves and the Friday review uses it', async () => {
  const p = await store.save('projects', { name: 'Moving tower', stage: 'design_spec', status: 'open', created_at: '2020-01-01T00:00:00Z' });
  await store.save('projects', { id: p.id, notes: 'typo fix' });
  let hist = store.data.project_stage_history.filter((h) => h.project_id === p.id);
  assert.equal(hist.length, 1, 'created row only; a note edit is not a move');
  await store.save('projects', { id: p.id, stage: 'tender' });
  hist = store.data.project_stage_history.filter((h) => h.project_id === p.id);
  assert.equal(hist.length, 2);
  assert.equal(hist[1].from_stage, 'design_spec');
  assert.equal(hist[1].to_stage, 'tender');
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  assert.match(sql, /create trigger trg_stage_history after insert or update of stage, status on public\.projects/);
  assert.match(ReviewScreen().textContent, /Design\/Spec → Tender/);
});

test('full backup has every table and every employer, and restores without duplicates', async () => {
  const before = store.list('quotations', { allEmployers: true }).length;
  const backup = await store.fullBackup();
  assert.equal(backup.kind, 'full-backup');
  assert.ok(backup.data.employers.length >= 2);
  assert.ok('project_stage_history' in backup.data);
  await store.restoreBackup(JSON.parse(JSON.stringify(backup)));
  assert.equal(store.list('quotations', { allEmployers: true }).length, before);
  await assert.rejects(() => store.restoreBackup({ kind: 'other' }), /not a Sales Tracker full backup/);
});

test('activity form: short on top, rest under More, new person can be typed', () => {
  const top = FIELDS.activities.filter((f) => !f.more).map((f) => f.key);
  assert.deepEqual(top, ['type', 'company_id', 'note', 'next_step', 'next_step_date']);
  assert.equal(FIELDS.activities.find((f) => f.key === 'person_id').create, true);
  assert.ok(!FIELDS.people.some((f) => f.type === 'photo'), 'card photo postponed');
  const quoteTop = FIELDS.quotations.filter((f) => !f.more).map((f) => f.key);
  assert.deepEqual(quoteTop, ['quote_no', 'project_id', 'contractor_id', 'follow_up_date']);
  assert.ok(buildForm(FIELDS.activities, {}).el instanceof El);
});

test('demo mode: a new project is "open" (so the Open list shows it); a new quote is "sent"', async () => {
  const p = await store.save('projects', { name: 'Defaults check' });
  assert.equal(p.status, 'open');
  assert.equal(p.stage, 'design_spec');
  const q = await store.save('quotations', { quote_no: 'DEF-1', project_id: p.id });
  assert.equal(q.status, 'sent');
  const lost = await store.save('projects', { name: 'Lost one', status: 'lost' });
  assert.equal(lost.status, 'lost'); // explicit values still win
});
