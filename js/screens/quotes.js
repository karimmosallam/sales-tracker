// Quotes list and quote detail (revisions, follow-up, convert to PO).

import { h, header, row, section, empty, button, chips, link, attempt } from '../ui.js';
import { store } from '../store.js';
import { go, query } from '../router.js';
import { editRecord } from '../forms.js';
import { QUOTE_STATUS, OPEN_QUOTE, ACTIVITY_TYPES, label } from '../lists.js';
import { relative, short, today } from '../dates.js';
import { latestRevision, netValue, compact, full, perCurrency } from '../money.js';
import { newQuote, addRevision, convertToPo, closeAs, followUpChips, logActivity } from './actions.js';
import { fact } from './projects.js';

const FILTERS = [
  { value: 'open', label: 'Open' }, { value: 'due', label: 'Follow-up due' }, { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' }, { value: 'on_hold', label: 'On hold' }, { value: 'all', label: 'All' },
];
const tone = (q) => ({ won: 'green', lost: 'red', on_hold: 'amber' }[q.status] || 'navy');

export function QuotesScreen() {
  const f = query().f || 'open';
  const t = today();
  let list = store.list('quotations');
  if (f === 'open') list = list.filter((q) => OPEN_QUOTE.includes(q.status));
  else if (f === 'due') list = list.filter((q) => (OPEN_QUOTE.includes(q.status) || q.status === 'on_hold') && q.follow_up_date && q.follow_up_date <= t);
  else if (f !== 'all') list = list.filter((q) => q.status === f);
  list.sort((a, b) => (a.follow_up_date || '9999').localeCompare(b.follow_up_date || '9999'));

  const revOf = (q) => latestRevision(q.id, store.data.quotation_revisions);
  const totals = perCurrency(list.map((q) => { const r = revOf(q); return { amount: netValue(r), currency: r?.currency }; }));
  return h('div', {},
    header('Quotes', { actions: [button('+', () => newQuote(), 'btn round')] }),
    chips(FILTERS, f, (v) => go(`/quotes?f=${v}`)),
    h('p', { class: 'hint' }, `${list.length} quotes · ${Object.entries(totals).map(([c, v]) => `${compact(v)} ${c}`).join(' · ') || '0'}`),
    list.length ? h('div', { class: 'card list' }, list.map((q) => {
      const r = revOf(q);
      return row({
        title: `${q.quote_no} · ${store.get('companies', q.contractor_id)?.name ?? ''}`,
        sub: [store.get('projects', q.project_id)?.name, r ? `${compact(netValue(r))} ${r.currency}` : null].filter(Boolean).join(' · '),
        badge: OPEN_QUOTE.includes(q.status) && q.follow_up_date ? relative(q.follow_up_date, t) : label(QUOTE_STATUS, q.status),
        tone: OPEN_QUOTE.includes(q.status) && q.follow_up_date && q.follow_up_date < t ? 'red' : tone(q),
        onClick: () => go(`/quote/${q.id}`),
      });
    })) : empty('No quotes here.'));
}

export function QuoteScreen({ id }) {
  const q = store.get('quotations', id);
  if (!q || q.deleted_at) return h('div', {}, header('Quote', { back: true }), empty('Not found.'));
  const revs = store.where('quotation_revisions', 'quotation_id', id).sort((a, b) => b.rev_no - a.rev_no);
  const rev = revs[0];
  const open = OPEN_QUOTE.includes(q.status);
  const pos = store.where('purchase_orders', 'quotation_id', id);
  const acts = store.where('activities', 'quotation_id', id).sort((a, b) => b.activity_date.localeCompare(a.activity_date));
  const prices = store.where('competitor_prices', 'quotation_id', id);

  return h('div', {},
    header(`Quote ${q.quote_no}`, { back: true, actions: [button('Edit', () => editRecord('quotations', q, { title: 'Edit quote' }), 'link')] }),
    h('section', { class: 'card hero' },
      h('div', { class: 'hero-value' }, rev ? full(netValue(rev), rev.currency) : 'No value yet'),
      h('div', { class: 'hint' }, [store.get('companies', q.contractor_id)?.name, store.get('projects', q.project_id)?.name].filter(Boolean).join(' · ')),
      h('div', { class: 'status-line' },
        h('span', { class: `badge b-${tone(q)}` }, label(QUOTE_STATUS, q.status)),
        open ? [button('On hold', () => closeAs('quotations', q, 'on_hold'), 'btn small ghost'), button('Lost', () => closeAs('quotations', q, 'lost'), 'btn small ghost danger')]
          : q.status !== 'won' ? button('Reopen', () => attempt(() => store.save('quotations', { id, status: 'sent' }), 'Reopened'), 'btn small ghost') : null),
      q.status !== 'won' || !pos.length ? button('Convert to PO', () => convertToPo(q), 'btn primary wide') : null),

    open ? section('Follow up',
      h('p', { class: 'hint' }, q.follow_up_date ? `${short(q.follow_up_date)} · ${relative(q.follow_up_date)}` : 'No follow-up date'),
      followUpChips('quotations', q, 'follow_up_date')) : null,

    section('Revisions',
      revs.map((r) => row({
        title: `Rev ${r.rev_no} · ${full(netValue(r), r.currency)}`,
        sub: [short(r.rev_date), r.discount_pct ? `${r.discount_pct}% off ${full(r.gross_value, r.currency)}` : null, r.valid_until ? `valid to ${short(r.valid_until)}` : null].filter(Boolean).join(' · '),
        onClick: () => editRecord('quotation_revisions', r, { title: `Revision ${r.rev_no}` }),
      })),
      button('+ Revision', () => addRevision(q), 'btn small')),

    section('Details',
      h('dl', { class: 'facts' },
        fact('Product line', store.get('product_lines', q.product_line_id)?.name),
        fact('Lost reason', q.status === 'lost' ? [q.lost_reason, store.get('competitors', q.lost_to_competitor_id)?.name].filter(Boolean).join(' · ') : null),
        fact('Notes', q.notes)),
      link(q.drive_url, 'Open quote file on Drive')),

    pos.length ? section('PO', pos.map((po) => row({ title: `PO ${po.po_no}`, sub: full(po.value, po.currency), onClick: () => go(`/po/${po.id}`) }))) : null,

    section('Activities',
      acts.map((a) => row({ title: a.note || label(ACTIVITY_TYPES, a.type), sub: short(a.activity_date), onClick: () => go(`/activity/${a.id}`) })),
      button('+ Log activity', () => logActivity({ quotation_id: id, project_id: q.project_id, company_id: q.contractor_id }), 'btn small')),

    section('Competitor prices',
      prices.map((c) => row({ title: `${c.item} · ${store.get('competitors', c.competitor_id)?.name ?? ''}`, sub: c.price ? `${c.price} ${c.currency}` : '', onClick: () => editRecord('competitor_prices', c) })),
      button('+ Price seen', () => editRecord('competitor_prices', { quotation_id: id, project_id: q.project_id }, { title: 'Competitor price' }), 'btn small')));
}
