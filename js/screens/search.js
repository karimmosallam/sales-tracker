// Search across everything. Core feature: one box, results grouped by type.

import { h, header, row, empty } from '../ui.js';
import { store } from '../store.js';
import { go, query } from '../router.js';
import { label, STAGES, QUOTE_STATUS } from '../lists.js';

const norm = (s) => String(s ?? '').toLowerCase();

const GROUPS = [
  { table: 'projects', name: 'Projects', keys: ['name', 'location_note', 'next_step', 'notes'], to: (r) => `/project/${r.id}`, sub: (r) => label(STAGES, r.stage) },
  { table: 'companies', name: 'Companies', keys: ['name', 'type', 'notes'], to: (r) => `/company/${r.id}`, sub: (r) => r.type },
  { table: 'people', name: 'People', keys: ['name', 'title', 'mobile', 'email'], to: (r) => `/person/${r.id}`, sub: (r) => store.get('companies', r.company_id)?.name },
  { table: 'quotations', name: 'Quotes', keys: ['quote_no', 'notes'], to: (r) => `/quote/${r.id}`, sub: (r) => `${label(QUOTE_STATUS, r.status)} · ${store.get('projects', r.project_id)?.name ?? ''}`, title: (r) => `Quote ${r.quote_no}` },
  { table: 'purchase_orders', name: 'POs', keys: ['po_no', 'notes'], to: (r) => `/po/${r.id}`, sub: (r) => store.get('companies', r.client_id)?.name, title: (r) => `PO ${r.po_no}` },
  { table: 'invoices', name: 'Invoices', keys: ['invoice_no', 'notes'], to: (r) => `/invoice/${r.id}`, sub: (r) => r.invoice_date, title: (r) => `Invoice ${r.invoice_no}` },
  { table: 'competitors', name: 'Competitors', keys: ['name', 'brands', 'origin', 'product_lines'], to: (r) => `/competitor/${r.id}`, sub: (r) => r.brands },
  { table: 'competitor_prices', name: 'Competitor prices', keys: ['item', 'brand'], to: (r) => `/competitor/${r.competitor_id}`, sub: (r) => `${store.get('competitors', r.competitor_id)?.name ?? ''} · ${r.price ?? ''} ${r.currency ?? ''}` },
  { table: 'activities', name: 'Activities', keys: ['note', 'next_step', 'outcome'], to: (r) => (r.project_id ? `/project/${r.project_id}` : `/company/${r.company_id}`), sub: (r) => r.activity_date, title: (r) => (r.note || r.next_step || '').slice(0, 60) },
];

/** Every word must appear somewhere in the row's searchable text. Related company name counts too. */
export function searchAll(q, limit = 8) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  for (const g of GROUPS) {
    const hits = [];
    for (const r of store.list(g.table, { allEmployers: true })) {
      const extra = [store.get('companies', r.company_id ?? r.contractor_id ?? r.client_id)?.name, store.get('projects', r.project_id)?.name];
      const text = norm([...g.keys.map((k) => r[k]), ...extra].join(' '));
      if (words.every((w) => text.includes(w))) hits.push(r);
      if (hits.length >= limit) break;
    }
    if (hits.length) out.push({ group: g, hits });
  }
  return out;
}

export function resultsView(q) {
  const res = searchAll(q);
  if (!res.length) return empty(q ? 'Nothing found.' : '');
  return h('div', {}, res.map(({ group, hits }) => h('section', { class: 'card' },
    h('h3', {}, group.name),
    hits.map((r) => row({ title: group.title ? group.title(r) : r.name, sub: group.sub(r), onClick: () => go(group.to(r)) })))));
}

export function searchBox(onInput, value = '') {
  return h('input', { class: 'search', type: 'search', placeholder: 'Search projects, people, quotes…', value, autocomplete: 'off',
    oninput: (e) => onInput(e.target.value) });
}

export function SearchScreen() {
  const q = query().q || '';
  const results = h('div', {}, resultsView(q));
  const box = searchBox((v) => results.replaceChildren(resultsView(v)), q);
  setTimeout(() => box.focus(), 50);
  return h('div', {}, header('Search', { back: true }), box, results);
}
