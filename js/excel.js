// Excel import and export (SheetJS from CDN). The mapping rules live in xlsxmap.js.

import { h, sheet, toast, row } from './ui.js';
import { store } from './store.js';
import { planImport, buildExport, SAVE_ORDER } from './xlsxmap.js';
import { today } from './dates.js';

let XLSX;
let DEF;
async function lib() {
  XLSX ||= await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  DEF ||= await (await fetch('./import/columns.json')).json();
  return { XLSX, DEF };
}

export async function exportWorkbook({ from, to } = {}) {
  try {
    const { XLSX, DEF } = await lib();
    const employerId = store.employerFilter === 'all' ? null : store.settings.current_employer_id;
    const sheets = buildExport(DEF, store.data, { from, to, employerId });
    const wb = XLSX.utils.book_new();
    for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
    XLSX.writeFile(wb, `sales-tracker-${from ? `${from}-to-${to}` : 'all'}-${today()}.xlsx`);
  } catch (e) {
    toast(`Export failed: ${e.message}`, 'red');
  }
}

export async function importWorkbook(file) {
  let XLSX, DEF;
  try { ({ XLSX, DEF } = await lib()); } catch { return toast('Could not load the Excel library. Check the connection.', 'red'); }
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  const input = {};
  for (const sh of DEF.sheets) {
    const ws = wb.Sheets[sh.sheet];
    if (ws) input[sh.sheet] = XLSX.utils.sheet_to_json(ws, { defval: '', raw: true });
  }
  if (!Object.keys(input).length) return toast('No known sheets found. Use the template.', 'red');

  // The screen may still show the offline copy: match against fresh data, or rows added on another device come in twice.
  await store.loadAll();

  // Step 1: which employer do these rows belong to?
  const emps = store.list('employers');
  const pick = h('select', {}, emps.map((e) => h('option', { value: e.id, selected: e.id === store.settings.current_employer_id }, e.name)));
  if (!emps.length) return toast('Add an employer in Settings first.', 'red');
  const s1 = sheet('Import: employer', [h('p', {}, 'These rows belong to:'), pick], {
    actions: [h('button', { class: 'link strong', onclick: () => { s1.close(); preview(input, DEF, pick.value); } }, 'Next')],
  });
}

function preview(input, DEF, employerId) {
  const plan = planImport(input, DEF, { data: store.data, employerId, uuid: () => crypto.randomUUID() });
  const counts = Object.entries(plan.counts).filter(([, c]) => c.new || c.updated);
  const body = [
    h('h3', {}, 'What will be imported'),
    counts.length ? counts.map(([name, c]) => row({ title: name, sub: `${c.new} new · ${c.updated} updated` })) : h('p', {}, 'No rows found.'),
  ];
  if (plan.errors.length) {
    body.push(h('h3', { class: 't-red' }, `${plan.errors.length} problems — fix them in Excel and import again`),
      h('ul', { class: 'errors' }, plan.errors.slice(0, 50).map((e) => h('li', {}, e))));
  }
  const s2 = sheet('Import: check', body, {
    actions: plan.errors.length || !counts.length ? [] : [h('button', { class: 'link strong', onclick: async (e) => {
      e.target.disabled = true;
      try {
        for (const t of SAVE_ORDER) if (plan.tables[t]?.length) await store.saveMany(t, plan.tables[t]);
        s2.close(); toast('Import done');
      } catch (err) { toast(`Import stopped: ${err.message}`, 'red'); e.target.disabled = false; }
    } }, 'Import')],
  });
}
