// Tests for the B1 review fixes (0.2.2): restore into an empty account, soft-deleted parents in the backup,
// saving a form that was opened before the other device changed the data, new employer becomes current.
import test from 'node:test';
import assert from 'node:assert/strict';
import { El, body } from './fakedom.mjs';

const { store } = await import('../js/store.js');
const { editRecord } = await import('../js/forms.js');
const { selectNewEmployer } = await import('../js/screens/settings.js');

const walk = (el, fn) => { if (!el || typeof el !== 'object') return; fn(el); for (const c of el.children || []) walk(c, fn); };
const find = (root, pred) => { let hit; walk(root, (e) => { if (!hit && pred(e)) hit = e; }); return hit; };
const fire = (el, type) => Promise.all((el.listeners[type] || []).map((fn) => fn({ target: el, currentTarget: el, preventDefault() {} })));
const flush = () => new Promise((r) => setTimeout(r, 0));
const fresh = async () => { localStorage.removeItem('st-demo-v1'); localStorage.removeItem('st-cache-v1'); await store.init(); await store.loadAll(); };
const liveCount = (t) => store.list(t, { allEmployers: true }).length;

await store.init();
await store.loadAll();

test('restore into an empty account: seeded areas and trigger history are not duplicated', async () => {
  const emp = await store.save('employers', { name: 'Employer A' });
  await store.saveSettings({ current_employer_id: emp.id });
  const giza = store.list('areas').find((a) => a.name === 'Giza');
  const p = await store.save('projects', { name: 'P1', area_id: giza.id });
  await store.save('projects', { id: p.id, stage: 'tender' });
  const backup = JSON.parse(JSON.stringify(await store.fullBackup()));
  assert.equal(backup.data.areas.length, 17);
  const histInBackup = backup.data.project_stage_history.filter((r) => !r.deleted_at).length;
  assert.equal(histInBackup, 2);

  await fresh(); // empty device: seeds its own 17 areas with new ids
  assert.equal(store.list('areas').length, 17);
  await store.restoreBackup(backup);
  assert.equal(store.list('areas', { allEmployers: true }).length, 17, 'areas not doubled');
  assert.equal(store.list('project_stage_history').length, 2, 'stage history not doubled');
  const proj = store.list('projects', { allEmployers: true })[0];
  assert.equal(store.get('areas', proj.area_id)?.name, 'Giza', 'project still points at its area');

  await store.restoreBackup(backup); // twice: still the same
  assert.equal(store.list('areas').length, 17);
  assert.equal(store.list('project_stage_history').length, 2);
  assert.equal(liveCount('projects'), 1);
});

test('backup includes soft-deleted parents so restore never hits a missing company', async () => {
  await fresh();
  const emp = await store.save('employers', { name: 'E' });
  await store.saveSettings({ current_employer_id: emp.id });
  const co = await store.save('companies', { name: 'Gone Co' });
  const person = await store.save('people', { name: 'Sara', company_id: co.id });
  await store.remove('companies', co.id);
  const backup = JSON.parse(JSON.stringify(await store.fullBackup()));
  const ids = new Set(backup.data.companies.map((c) => c.id));
  assert.ok(backup.data.people.every((x) => !x.company_id || ids.has(x.company_id)), 'every parent is in the backup');
  assert.ok(backup.data.companies.find((c) => c.id === co.id).deleted_at, 'kept as deleted');
  await fresh();
  await store.restoreBackup(backup);
  assert.equal(store.list('companies', { allEmployers: true }).length, 0, 'still deleted after restore');
  assert.equal(store.get('people', person.id)?.name, 'Sara');
});

test('a form opened before the other device saved does not write the old values back', async () => {
  await fresh();
  const emp = await store.save('employers', { name: 'E' });
  await store.saveSettings({ current_employer_id: emp.id });
  const p = await store.save('projects', { name: 'Old name', next_step: 'old step' });
  const done = editRecord('projects', { ...p }, {});
  const sheetEl = body.children[body.children.length - 1];
  const input = (label) => {
    const l = find(sheetEl, (e) => e.tagName === 'LABEL' && e.textContent.replace('*', '').trim() === label);
    return find(sheetEl, (e) => e.tagName === 'INPUT' && e.attrs.id === l.attrs.for);
  };
  // the laptop changes "Next step" while the sheet is open on the phone
  await store.save('projects', { id: p.id, next_step: 'from laptop' });
  // on the phone the user only edits the name
  const name = input('Project'); name.value = 'New name'; await fire(name, 'input');
  await fire(find(sheetEl, (e) => e.tagName === 'BUTTON' && e.textContent === 'Save'), 'click');
  await done;
  const now = store.get('projects', p.id);
  assert.equal(now.name, 'New name');
  assert.equal(now.next_step, 'from laptop', 'the laptop change survived');
});

test('adding an employer selects it; editing one does not', async () => {
  await fresh();
  const a = await store.save('employers', { name: 'A' });
  await store.saveSettings({ current_employer_id: a.id });
  const b = await store.save('employers', { name: 'B' });
  await selectNewEmployer(b, {});
  assert.equal(store.settings.current_employer_id, b.id);
  await selectNewEmployer(a, { id: a.id });
  assert.equal(store.settings.current_employer_id, b.id, 'editing A leaves B selected');
});

test('restore on the same account: a deleted area and its live twin keep their own ids', async () => {
  await fresh();
  const emp = await store.save('employers', { name: 'E' });
  await store.saveSettings({ current_employer_id: emp.id });
  const old = store.list('areas').find((a) => a.name === 'Giza');
  await store.remove('areas', old.id);
  const again = await store.save('areas', { name: 'Giza' });
  const p = await store.save('projects', { name: 'P', area_id: again.id });
  const backup = JSON.parse(JSON.stringify(await store.fullBackup()));
  await store.restoreBackup(backup);
  const proj = store.get('projects', p.id);
  assert.equal(proj.area_id, again.id, 'project still points at the live Giza');
  assert.ok(!store.get('areas', again.id).deleted_at, 'live Giza stays live');
});
