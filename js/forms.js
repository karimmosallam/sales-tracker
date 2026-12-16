// Turns field definitions (models.js) into a form inside a bottom sheet.
// Field types: text, textarea, number, date, url, tel, email, select, chips, check,
// ref (type-to-pick another record; can create a new one), followup (3d/1w/2w/Date/None),
// rate (exchange rate on the record's date, pre-filled with the last one used), photo (postponed, not shown).
// A field with more: true goes under a closed "More" section, to keep daily forms short.

import { h, sheet, toast, confirmBox, attempt } from './ui.js';
import { store } from './store.js';
import { FIELDS, labelOf, newRowFor } from './models.js';
import { FOLLOW_UPS } from './lists.js';
import { today, quickFollowUp } from './dates.js';

let uid = 0;
const lastRate = (cur) => localStorage.getItem(`st-rate-${cur}`) || '';
const keepRate = (cur, rate) => { if (cur && cur !== 'EGP' && rate) localStorage.setItem(`st-rate-${cur}`, rate); };

const blank = (v) => v === '' || v === undefined || v === null;
/** Same value for the database? ('' = null, 5 = "5.00"). */
export function sameValue(a, b) {
  if (blank(a) && blank(b)) return true;
  if (blank(a) || blank(b)) return false;
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  return String(a) === String(b);
}
/** Only the fields that changed, plus id: phone and laptop editing different fields do not overwrite each other. */
export function changedOnly(data, base) {
  const out = { id: base.id };
  for (const k of Object.keys(data)) if (k !== 'id' && !sameValue(data[k], base[k])) out[k] = data[k];
  return out;
}

/** Builds a form. Returns { el, read } where read() returns { values, errors }. */
export function buildForm(fields, initial = {}) {
  const values = {};
  for (const f of fields) {
    let v = initial[f.key];
    if (v === undefined || v === null) {
      if (f.default === 'today') v = today();
      else if (f.default !== undefined) v = f.default;
    }
    values[f.key] = v ?? '';
  }
  if (values.currency && values.currency !== 'EGP' && !values.rate_to_egp && fields.some((f) => f.type === 'rate')) {
    values.rate_to_egp = lastRate(values.currency);
  }

  const el = h('form', { class: 'form', onsubmit: (e) => e.preventDefault() });
  const moreFields = fields.filter((f) => f.more);
  const moreBody = h('div', { class: 'more-body' });
  const more = moreFields.length
    ? h('details', { class: 'more', open: moreFields.some((f) => f.default === undefined && !blank(initial[f.key])) }, h('summary', {}, 'More'), moreBody)
    : null;
  const refs = {}; // key -> { table, text, create }
  const rows = [];

  const refresh = () => {
    for (const { f, wrap } of rows) wrap.hidden = f.showIf ? !f.showIf(values) : false;
  };

  for (const f of fields) {
    const id = `f${++uid}`;
    const set = (v) => { values[f.key] = v; refresh(); };
    let input;
    let extra = null;
    switch (f.type) {
      case 'textarea':
        input = h('textarea', { id, rows: 3, oninput: (e) => set(e.target.value) });
        input.value = values[f.key];
        break;
      case 'select':
        input = h('select', { id, onchange: (e) => {
          set(e.target.value);
          if (f.key === 'currency') {
            // Never keep the old currency's rate: load the last rate used for the new currency (empty for EGP).
            const rate = values.currency === 'EGP' ? '' : lastRate(values.currency);
            values.rate_to_egp = rate;
            const rateInput = el.querySelector('[data-key="rate_to_egp"]');
            if (rateInput) rateInput.value = rate;
          }
        } }, f.options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(values[f.key]) }, o.label)));
        break;
      case 'chips': {
        input = h('div', { class: 'chips' });
        const draw = () => input.replaceChildren(...f.options.map((o) => h('button', {
          type: 'button', class: `chip ${values[f.key] === o.value ? 'on' : ''}`, onclick: () => { set(o.value); draw(); },
        }, o.label)));
        draw();
        break;
      }
      case 'check':
        input = h('input', { id, type: 'checkbox', checked: !!values[f.key], onchange: (e) => set(e.target.checked) });
        break;
      case 'ref': {
        const listId = `${id}-list`;
        const opts = store.list(f.table, { allEmployers: true }).map((r) => labelOf(f.table, r)).filter(Boolean).sort();
        const text = labelOf(f.table, store.get(f.table, values[f.key]));
        refs[f.key] = { table: f.table, create: !!f.create, text };
        input = h('input', { id, list: listId, value: text, autocomplete: 'off', placeholder: f.create ? 'Type to pick or add' : 'Type to pick',
          oninput: (e) => { refs[f.key].text = e.target.value; } });
        extra = h('datalist', { id: listId }, [...new Set(opts)].map((o) => h('option', { value: o })));
        break;
      }
      case 'followup': {
        const date = h('input', { id, type: 'date', value: values[f.key] || '', onchange: (e) => set(e.target.value) });
        const pick = (code) => {
          const d = quickFollowUp(code);
          if (code === 'date') { try { date.showPicker?.(); } catch { date.focus(); } return; }
          date.value = d || ''; set(d || '');
        };
        input = h('div', {},
          h('div', { class: 'chips' }, FOLLOW_UPS.map((o) => h('button', { type: 'button', class: 'chip', onclick: (e) => {
            e.currentTarget.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.remove('on'));
            e.currentTarget.classList.add('on'); pick(o.value);
          } }, o.label))),
          date);
        break;
      }
      case 'rate':
        input = h('input', { id, type: 'number', step: 'any', inputmode: 'decimal', 'data-key': f.key, value: values[f.key] || '', oninput: (e) => set(e.target.value) });
        break;
      case 'photo': {
        const preview = h('div', { class: 'photo-preview' }, values[f.key] ? 'Photo saved' : 'No photo');
        input = h('div', {},
          h('input', { id, type: 'file', accept: 'image/*', onchange: (e) => { values[`__file_${f.key}`] = e.target.files[0]; preview.textContent = 'New photo selected'; } }),
          preview);
        break;
      }
      default: {
        const type = { number: 'number', date: 'date', url: 'url', tel: 'tel', email: 'email' }[f.type] || 'text';
        input = h('input', { id, type, value: values[f.key] ?? '', inputmode: type === 'number' ? 'decimal' : null, step: type === 'number' ? 'any' : null,
          oninput: (e) => set(e.target.value) });
      }
    }
    const wrap = h('div', { class: `field ${f.type === 'check' ? 'field-check' : ''}` },
      h('label', { for: id }, f.label, f.required ? h('span', { class: 'req' }, ' *') : null), input);
    if (extra) wrap.append(extra);
    rows.push({ f, wrap });
    (f.more ? moreBody : el).append(wrap);
  }
  if (more) el.append(more);
  refresh();

  /** Validates and resolves ref fields. New names become { __new: text } for saveForm to create. */
  function read() {
    const out = { ...values };
    const errors = [];
    for (const f of fields) {
      const hidden = f.showIf && !f.showIf(values);
      if (hidden) { if (f.type !== 'rate') out[f.key] = null; continue; }
      if (f.type === 'ref') {
        const r = refs[f.key];
        const t = (r.text || '').trim();
        if (!t) out[f.key] = null;
        else {
          const hit = store.list(f.table, { allEmployers: true }).find((x) => labelOf(f.table, x).toLowerCase() === t.toLowerCase());
          if (hit) out[f.key] = hit.id;
          else if (r.create) out[f.key] = { __new: t };
          else errors.push(`${f.label}: "${t}" not found`);
        }
      }
      if (f.type === 'number' || f.type === 'rate') out[f.key] = out[f.key] === '' ? null : Number(out[f.key]);
      const v = out[f.key];
      if (f.required && (v === null || v === '' || v === undefined || Number.isNaN(v))) errors.push(`${f.label} is required`);
      if (f.type === 'rate' && v != null && !(v > 1)) errors.push('Enter the exchange rate on this date');
    }
    if (out.currency === 'EGP' && 'rate_to_egp' in out) out.rate_to_egp = 1;
    if (errors.length && more) more.open = true; // the problem may be in a field under More
    return { values: out, errors };
  }

  return { el, read, values };
}

/** Creates any { __new } references, then returns plain values. */
async function resolveNew(values, fields) {
  for (const f of fields) {
    const v = values[f.key];
    if (v && typeof v === 'object' && v.__new) {
      const created = await store.save(f.table, newRowFor(f.table, v.__new, values));
      values[f.key] = created.id;
    }
  }
  return values;
}

/** Compress a photo to a small JPEG (long side 1200 px). */
async function compress(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.7));
}

/**
 * Opens an add/edit sheet for a table.
 * opts: { title, fields, fixed (values always set, e.g. project_id), beforeSave(values, row), afterSave(saved) }
 */
export function editRecord(table, row = {}, opts = {}) {
  const fields = opts.fields || FIELDS[table];
  const form = buildForm(fields, row);
  return new Promise((resolve) => {
    let busy = false;
    // Id of the record once the first save worked. If a later step fails and the user taps Save again,
    // the same record is updated instead of creating a second quote or PO.
    let savedId = row.id || null;
    // The values the form was opened with. Only fields the user changed against THIS are sent, so a refresh from
    // the other device while the sheet is open is never overwritten with the old values still shown in the form.
    let opened = { ...row };
    const save = async () => {
      if (busy) return;
      const { values, errors } = form.read();
      if (errors.length) { toast(errors[0], 'red'); return; }
      busy = true;
      try {
        await resolveNew(values, fields);
        for (const f of fields) {
          const file = values[`__file_${f.key}`];
          delete values[`__file_${f.key}`];
          if (file) values[f.key] = await store.backend.uploadCard(`${crypto.randomUUID()}.jpg`, await compress(file));
        }
        let data = { ...(savedId ? { id: savedId } : {}), ...values, ...(opts.fixed || {}) };
        if (opts.beforeSave) data = (await opts.beforeSave(data, row)) || data;
        keepRate(data.currency, data.rate_to_egp);
        let saved = savedId ? store.get(table, savedId) : null;
        if (savedId) {
          const patch = changedOnly(data, opened);
          if (Object.keys(patch).length > 1) saved = await store.save(table, patch);
        } else {
          saved = await store.save(table, data);
        }
        savedId = saved.id;
        opened = { ...saved }; // a second tap on Save (after a later step failed) compares against what was just saved
        await opts.afterSave?.(saved, row);
        resolve(saved); // before close(): close() resolves undefined for Cancel
        s.close();
        toast('Saved');
      } catch (e) {
        toast(e.message || 'Could not save', 'red');
      } finally { busy = false; }
    };
    const actions = [h('button', { class: 'link strong', onclick: save }, 'Save')];
    const body = [form.el];
    if (row.id) {
      body.push(h('button', { type: 'button', class: 'btn danger wide', onclick: async () => {
        if (!(await confirmBox('Delete this record?'))) return;
        const ok = await attempt(async () => { await store.remove(table, row.id); return true; }, 'Deleted');
        if (ok) { resolve(null); s.close(); }
      } }, 'Delete'));
    }
    const s = sheet(opts.title || (row.id ? 'Edit' : 'New'), body, { actions, onClose: () => resolve(undefined) });
  });
}
