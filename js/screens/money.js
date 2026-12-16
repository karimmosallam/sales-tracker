// Money: POs, invoices, collections, PO detail and invoice detail.

import { h, header, row, section, empty, chips, button, link } from '../ui.js';
import { store } from '../store.js';
import { go, query } from '../router.js';
import { editRecord } from '../forms.js';
import { SUPPLY_TYPES, label } from '../lists.js';
import { short, today } from '../dates.js';
import { egp, notInvoiced, outstanding, overdueBuckets, compact, full } from '../money.js';
import { fact } from './projects.js';

const TABS = [{ value: 'pos', label: 'POs' }, { value: 'invoices', label: 'Invoices' }, { value: 'collections', label: 'Collections' }];

/** Year filter shared by the three lists. */
function yearChips(year, tab) {
  const y = new Date().getFullYear();
  return chips([{ value: String(y), label: String(y) }, { value: String(y - 1), label: String(y - 1) }, { value: 'all', label: 'All' }],
    year, (v) => go(`/money/${tab}?y=${v}`));
}

const posInScope = () => store.list('purchase_orders');
const poIdsInScope = () => new Set(posInScope().map((p) => p.id));

export function MoneyScreen({ tab = 'pos' }) {
  const year = query().y || String(new Date().getFullYear());
  const inYear = (d) => year === 'all' || (d || '').startsWith(year);
  const ids = poIdsInScope();
  const invoices = store.list('invoices').filter((i) => ids.has(i.po_id));
  const invIds = new Set(invoices.map((i) => i.id));
  const collections = store.list('collections').filter((c) => invIds.has(c.invoice_id));
  let body;

  if (tab === 'pos') {
    const list = posInScope().filter((p) => inYear(p.po_date)).sort((a, b) => b.po_date.localeCompare(a.po_date));
    const total = list.reduce((s, p) => s + egp(p), 0);
    const toInvoice = list.reduce((s, p) => s + notInvoiced(p, invoices), 0);
    body = [
      h('p', { class: 'hint' }, `${list.length} POs · ${full(total)} · not invoiced ${compact(toInvoice)} EGP`),
      list.length ? h('div', { class: 'card list' }, list.map((p) => {
        const left = notInvoiced(p, invoices);
        return row({ title: `PO ${p.po_no} · ${store.get('companies', p.client_id)?.name ?? ''}`, sub: `${short(p.po_date)} · ${full(p.value, p.currency)}`,
          badge: left ? `${compact(left)} to invoice` : 'Invoiced', tone: left ? 'amber' : 'green', onClick: () => go(`/po/${p.id}`) });
      })) : empty('No POs.'),
    ];
  } else if (tab === 'invoices') {
    const list = invoices.filter((i) => inYear(i.invoice_date)).sort((a, b) => b.invoice_date.localeCompare(a.invoice_date));
    const b = overdueBuckets(invoices, collections, today());
    const t = today();
    body = [
      h('section', { class: 'card' }, h('h3', {}, 'Not collected (all years)'),
        h('div', { class: 'buckets' },
          bucket('Not due', b.current, ''), bucket('1–30', b.d1_30, 'amber'), bucket('31–60', b.d31_60, 'amber'),
          bucket('61–90', b.d61_90, 'red'), bucket('90+', b.d90p, 'red'))),
      h('p', { class: 'hint' }, `${list.length} invoices · ${full(list.reduce((s, i) => s + egp(i), 0))}`),
      list.length ? h('div', { class: 'card list' }, list.map((i) => {
        const left = outstanding(i, collections);
        const late = left && i.due_date && i.due_date < t;
        return row({ title: `Invoice ${i.invoice_no}`, sub: `${short(i.invoice_date)} · ${full(i.amount, i.currency)} · PO ${store.get('purchase_orders', i.po_id)?.po_no ?? ''}`,
          badge: left ? `${compact(left)} open` : 'Collected', tone: late ? 'red' : left ? 'amber' : 'green', onClick: () => go(`/invoice/${i.id}`) });
      })) : empty('No invoices.'),
    ];
  } else {
    const list = collections.filter((c) => inYear(c.collected_date)).sort((a, b) => b.collected_date.localeCompare(a.collected_date));
    body = [
      h('p', { class: 'hint' }, `${list.length} payments · ${full(list.reduce((s, c) => s + egp(c), 0))}`),
      list.length ? h('div', { class: 'card list' }, list.map((c) => row({ title: full(c.amount, c.currency),
        sub: `${short(c.collected_date)} · Invoice ${store.get('invoices', c.invoice_id)?.invoice_no ?? ''}`, onClick: () => go(`/invoice/${c.invoice_id}`) }))) : empty('No collections.'),
    ];
  }

  return h('div', {}, header('Money'),
    chips(TABS, tab, (v) => go(`/money/${v}?y=${year}`)),
    yearChips(year, tab), ...body);
}

function bucket(name, v, tone) {
  return h('div', { class: `bucket ${tone ? 't-' + tone : ''}` }, h('span', {}, name), h('strong', {}, compact(v)));
}

export function PoScreen({ id }) {
  const po = store.get('purchase_orders', id);
  if (!po || po.deleted_at) return h('div', {}, header('PO', { back: true }), empty('Not found.'));
  const invs = store.where('invoices', 'po_id', id).sort((a, b) => a.invoice_date.localeCompare(b.invoice_date));
  const cols = store.list('collections');
  const invoicedEgp = invs.reduce((s, i) => s + egp(i), 0);
  const collectedEgp = invs.reduce((s, i) => s + (egp(i) - outstanding({ ...i, collection_closed: false }, cols)), 0);
  const step = (done, text) => h('li', { class: done ? 'done' : '' }, text);

  return h('div', {},
    header(`PO ${po.po_no}`, { back: true, actions: [button('Edit', () => editRecord('purchase_orders', po, { title: 'Edit PO' }), 'link')] }),
    h('section', { class: 'card hero' },
      h('div', { class: 'hero-value' }, full(po.value, po.currency)),
      po.currency !== 'EGP' ? h('div', { class: 'hint' }, `= ${full(egp(po))} at ${po.rate_to_egp} on ${short(po.po_date)}`) : null,
      h('div', { class: 'hint' }, [store.get('companies', po.client_id)?.name, store.get('projects', po.project_id)?.name].filter(Boolean).join(' · '))),
    section('Steps', h('ul', { class: 'steps' },
      po.down_payment_amount ? step(!!po.down_payment_received_date, `Down payment ${full(po.down_payment_amount, po.currency)}${po.down_payment_received_date ? ' received ' + short(po.down_payment_received_date) : ''}`) : null,
      step(!!po.supply_type, po.supply_type ? `Supply: ${label(SUPPLY_TYPES, po.supply_type)}` : 'Supply: stock or import?'),
      step(!!po.delivered_date, po.delivered_date ? `Delivered ${short(po.delivered_date)}` : 'Not delivered yet'),
      step(po.invoicing_closed || notInvoiced(po, invs) === 0, `Invoiced ${full(invoicedEgp)} · left ${full(notInvoiced(po, invs))}`),
      step(invs.length && invs.every((i) => outstanding(i, cols) === 0), `Collected ${full(collectedEgp)}`))),
    section('Invoices',
      invs.map((i) => row({ title: `Invoice ${i.invoice_no} · ${full(i.amount, i.currency)}`, sub: `${short(i.invoice_date)}${i.due_date ? ' · due ' + short(i.due_date) : ''}`,
        badge: outstanding(i, cols) ? `${compact(outstanding(i, cols))} open` : 'Collected', tone: outstanding(i, cols) ? 'amber' : 'green', onClick: () => go(`/invoice/${i.id}`) })),
      button('+ Invoice', () => editRecord('invoices', { currency: po.currency }, { title: 'New invoice', fixed: { po_id: id } }), 'btn small')),
    section('Details', h('dl', { class: 'facts' },
      fact('Quote', store.get('quotations', po.quotation_id)?.quote_no), fact('Notes', po.notes)),
      po.quotation_id ? button('Open quote', () => go(`/quote/${po.quotation_id}`), 'btn small ghost') : null,
      link(po.drive_url, 'Open PO file on Drive')));
}

export function InvoiceScreen({ id }) {
  const inv = store.get('invoices', id);
  if (!inv || inv.deleted_at) return h('div', {}, header('Invoice', { back: true }), empty('Not found.'));
  const cols = store.where('collections', 'invoice_id', id).sort((a, b) => a.collected_date.localeCompare(b.collected_date));
  const left = outstanding(inv, cols);
  return h('div', {},
    header(`Invoice ${inv.invoice_no}`, { back: true, actions: [button('Edit', () => editRecord('invoices', inv, { title: 'Edit invoice' }), 'link')] }),
    h('section', { class: 'card hero' },
      h('div', { class: 'hero-value' }, full(inv.amount, inv.currency)),
      inv.currency !== 'EGP' ? h('div', { class: 'hint' }, `= ${full(egp(inv))} at ${inv.rate_to_egp}`) : null,
      h('div', { class: 'hint' }, `${short(inv.invoice_date)}${inv.due_date ? ' · due ' + short(inv.due_date) : ''} · PO ${store.get('purchase_orders', inv.po_id)?.po_no ?? ''}`),
      h('div', { class: 'hint' }, left ? `Still to collect: ${full(left)}` : 'Fully collected')),
    section('Collections',
      cols.map((c) => row({ title: full(c.amount, c.currency), sub: `${short(c.collected_date)}${c.currency !== 'EGP' ? ' · at ' + c.rate_to_egp : ''}`, onClick: () => editRecord('collections', c, { title: 'Edit collection' }) })),
      left ? button('+ Collection', () => editRecord('collections', { currency: inv.currency }, { title: 'Money received', fixed: { invoice_id: id } }), 'btn small') : null),
    button('Open PO', () => go(`/po/${inv.po_id}`), 'btn small ghost'),
    link(inv.drive_url, 'Open invoice file on Drive'));
}
