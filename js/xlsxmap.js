// Pure mapping between the fixed Excel format (import/columns.json) and database rows.
// No DOM, no SheetJS here, so it can be unit-tested in Node. excel.js does the file part.

import * as L from './lists.js';

const LABEL_KEY = { quotations: 'quote_no', purchase_orders: 'po_no', invoices: 'invoice_no' };
const AUTO_CREATE = { companies: (n) => ({ name: n, type: 'Other', scope: 'mine' }), areas: (n) => ({ name: n, region: 'Other' }), product_lines: (n) => ({ name: n }), competitors: (n) => ({ name: n }) };
const EMPLOYER_TABLES = ['product_lines', 'companies', 'projects', 'quotations', 'purchase_orders', 'activities'];
// Tables matched and exported per employer. Companies are shared across employers (his own contacts),
// so an imported company name links to the existing company whoever it was added under.
const SCOPED_TABLES = EMPLOYER_TABLES.filter((t) => t !== 'companies');
const RATE_TABLES = ['purchase_orders', 'invoices', 'collections'];

const labelKey = (t) => LABEL_KEY[t] || 'name';
const norm = (s) => String(s ?? '').trim().toLowerCase();
const alive = (r) => !r.deleted_at;

/** Excel serial, Date, "2026-12-15" or "15/12/2026" -> "2026-12-15". Returns undefined if not a date. */
export function toIsoDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !Number.isNaN(v)) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  if (typeof v === 'number') { // Excel serial date (1900 system)
    const d = new Date(Math.round((v - 25569) * 86400000));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // day/month/year (Egypt)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

function toNumber(v) {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

function toBool(v) {
  return ['yes', 'y', 'true', '1', 'x', '✓'].includes(norm(v));
}

/**
 * Plans an import without saving anything.
 * input: { [sheetName]: [ { [header]: value } ] }
 * ctx:   { data: { table: rows }, employerId, uuid: () => string }
 * returns { tables: { table: rows[] }, errors: string[], counts: { sheet: { new, updated } } }
 */
export function planImport(input, def, ctx) {
  const tables = {};
  const errors = [];
  const counts = {};
  const index = {}; // table -> Map(label -> id)
  const keyIndex = {}; // table -> Map(naturalKey -> id)

  // Only rows of the chosen employer can be matched: a Employer B PO with the same number as a Employer A PO
  // is a new PO, never an update of the Employer A one.
  const inScope = (t, r) => {
    if (!ctx.employerId) return true;
    if (SCOPED_TABLES.includes(t)) return !r.employer_id || r.employer_id === ctx.employerId;
    if (t === 'invoices') {
      const po = (ctx.data.purchase_orders || []).find((p) => p.id === r.po_id);
      return !po || !po.employer_id || po.employer_id === ctx.employerId;
    }
    return true;
  };
  const idx = (t) => {
    if (!index[t]) {
      index[t] = new Map();
      for (const r of (ctx.data[t] || []).filter((x) => alive(x) && inScope(t, x))) index[t].set(norm(r[labelKey(t)]), r.id);
    }
    return index[t];
  };
  const push = (t, row) => { (tables[t] ||= []).push(row); };

  const resolveRef = (t, text, where) => {
    const name = String(text ?? '').trim();
    if (!name) return null;
    const hit = idx(t).get(norm(name));
    if (hit) return hit;
    if (AUTO_CREATE[t]) {
      const row = { id: ctx.uuid(), ...AUTO_CREATE[t](name) };
      if (EMPLOYER_TABLES.includes(t) && ctx.employerId) row.employer_id = ctx.employerId;
      push(t, row);
      idx(t).set(norm(name), row.id);
      return row.id;
    }
    errors.push(`${where}: "${name}" not found`);
    return undefined;
  };

  const naturalKey = (sh, row) => sh.key.map((k) => norm(row[k])).join('|');
  const keyIdx = (sh) => {
    if (!keyIndex[sh.table]) {
      keyIndex[sh.table] = new Map();
      for (const r of (ctx.data[sh.table] || []).filter((x) => alive(x) && inScope(sh.table, x))) keyIndex[sh.table].set(naturalKey(sh, r), r.id);
    }
    return keyIndex[sh.table];
  };

  for (const sh of def.sheets) {
    const rows = input[sh.sheet] || [];
    counts[sh.sheet] = { new: 0, updated: 0 };
    const quoteRevs = new Map(); // quotation id -> revisions (quotations sheet only)

    rows.forEach((src, i) => {
      const where = `${sh.sheet} row ${i + 2}`;
      if (Object.values(src).every((v) => v == null || String(v).trim() === '')) return;
      const out = {};
      let bad = false;
      for (const c of sh.cols) {
        const raw = src[c.h];
        let v;
        if (c.ref) v = resolveRef(c.ref, raw, `${where}, ${c.h}`);
        else if (c.list) { v = L.valueOf(L[c.list], raw); if (v === undefined) errors.push(`${where}, ${c.h}: "${raw}" is not in the list`); }
        else if (c.type === 'date') { v = toIsoDate(raw); if (v === undefined) errors.push(`${where}, ${c.h}: "${raw}" is not a date`); }
        else if (c.type === 'number') { v = toNumber(raw); if (v === undefined) errors.push(`${where}, ${c.h}: "${raw}" is not a number`); }
        else if (c.type === 'bool') v = toBool(raw);
        else v = raw == null || raw === '' ? null : String(raw).trim();
        if (v === undefined) { bad = true; continue; }
        if (c.req && (v == null || v === '')) { errors.push(`${where}: ${c.h} is required`); bad = true; }
        out[c.f] = v;
      }
      if (bad) return;
      // Empty cells are left out: new rows get database defaults, updates keep the old value.
      for (const k of Object.keys(out)) if (out[k] === null) delete out[k];

      if (RATE_TABLES.includes(sh.table)) {
        out.currency ||= 'EGP';
        if (out.currency === 'EGP') out.rate_to_egp = 1;
        else if (!(out.rate_to_egp > 1)) { errors.push(`${where}: Rate to EGP is required for ${out.currency}`); return; }
      }

      // Split revision columns off the quotation row.
      const rev = {};
      for (const k of Object.keys(out)) if (k.startsWith('rev__')) { rev[k.slice(5)] = out[k]; delete out[k]; }

      const nk = naturalKey(sh, out);
      let id = keyIdx(sh).get(nk);
      const isNew = !id;
      if (sh.revisions && isNew && tables[sh.table]?.some((r) => naturalKey(sh, r) === nk)) {
        id = tables[sh.table].find((r) => naturalKey(sh, r) === nk).id; // another revision of a quote added above
      } else if (isNew) {
        id = ctx.uuid();
        if (EMPLOYER_TABLES.includes(sh.table) && ctx.employerId) out.employer_id = ctx.employerId;
        keyIdx(sh).set(nk, id);
        push(sh.table, { id, ...out });
        counts[sh.sheet].new++;
      } else {
        push(sh.table, { id, ...out });
        counts[sh.sheet].updated++;
      }
      idx(sh.table).set(norm(out[labelKey(sh.table)]), id);

      if (sh.revisions) {
        rev.rev_no = rev.rev_no ?? 0;
        rev.discount_pct = rev.discount_pct ?? 0;
        rev.currency = rev.currency || 'EGP';
        (quoteRevs.get(id) || quoteRevs.set(id, []).get(id)).push(rev);
      }
    });

    // Quotations: keep the quote row from the highest revision, add each revision row.
    if (sh.revisions) {
      const quoteRows = tables[sh.table] || [];
      const latest = new Map();
      for (const r of quoteRows) latest.set(r.id, r); // later rows win
      tables[sh.table] = [...latest.values()];
      for (const [qid, revs] of quoteRevs) {
        for (const rv of revs) {
          const existing = (ctx.data.quotation_revisions || []).find((x) => alive(x) && x.quotation_id === qid && Number(x.rev_no) === Number(rv.rev_no));
          push('quotation_revisions', { id: existing?.id || ctx.uuid(), quotation_id: qid, ...rv });
        }
      }
    }
  }
  return { tables, errors, counts };
}

/** Order to save tables so references exist first. */
export const SAVE_ORDER = ['areas', 'product_lines', 'companies', 'people', 'competitors', 'projects', 'project_parties',
  'quotations', 'quotation_revisions', 'purchase_orders', 'invoices', 'collections', 'activities', 'competitor_prices'];

/**
 * Builds export sheets: { sheetName: [headers, ...rows] }.
 * opts: { from, to (ISO dates, optional: rows changed in range), employerId (optional) }
 */
export function buildExport(def, data, opts = {}) {
  const byId = (t, id) => (data[t] || []).find((r) => r.id === id);
  const labelFor = (t, id) => byId(t, id)?.[labelKey(t)] ?? '';
  const changed = (r) => !opts.from || [r.updated_at, r.created_at].some((d) => d && d.slice(0, 10) >= opts.from && d.slice(0, 10) <= (opts.to || '9999'));
  const ofEmployer = (t, r) => !opts.employerId || !SCOPED_TABLES.includes(t) || !r.employer_id || r.employer_id === opts.employerId;
  const out = {};

  for (const sh of def.sheets) {
    const headers = sh.cols.map((c) => c.h);
    const rows = [];
    const cell = (c, r, rev) => {
      const v = c.f.startsWith('rev__') ? rev?.[c.f.slice(5)] : r[c.f];
      if (c.ref) return labelFor(c.ref, v);
      if (c.list) return L.label(L[c.list], v);
      if (c.type === 'bool') return v ? 'Yes' : '';
      return v ?? '';
    };
    for (const r of (data[sh.table] || []).filter(alive)) {
      if (!ofEmployer(sh.table, r)) continue;
      if (sh.revisions) {
        const revs = (data.quotation_revisions || []).filter((x) => alive(x) && x.quotation_id === r.id).sort((a, b) => a.rev_no - b.rev_no);
        if (!changed(r) && !revs.some(changed)) continue;
        for (const rev of revs.length ? revs : [null]) rows.push(sh.cols.map((c) => cell(c, r, rev)));
      } else {
        if (!changed(r)) continue;
        rows.push(sh.cols.map((c) => cell(c, r)));
      }
    }
    out[sh.sheet] = [headers, ...rows];
  }
  return out;
}
