// Competitors and the prices seen for them.

import { h, header, row, section, empty, button } from '../ui.js';
import { store } from '../store.js';
import { go } from '../router.js';
import { editRecord } from '../forms.js';
import { short } from '../dates.js';
import { fact } from './projects.js';

export function CompetitorsScreen() {
  const list = store.list('competitors').sort((a, b) => a.name.localeCompare(b.name));
  const prices = store.list('competitor_prices').sort((a, b) => (b.seen_date || '').localeCompare(a.seen_date || ''));
  return h('div', {},
    header('Competitors', { back: true, actions: [button('+', () => editRecord('competitors', {}, { title: 'New competitor' }), 'btn round')] }),
    section('Competitors', list.length ? list.map((c) => row({ title: c.name, sub: [c.brands, c.origin].filter(Boolean).join(' · '), onClick: () => go(`/competitor/${c.id}`) })) : empty('No competitors yet.')),
    section('Latest prices seen',
      prices.slice(0, 20).map(priceRow),
      button('+ Price seen', () => editRecord('competitor_prices', {}, { title: 'Competitor price' }), 'btn small')));
}

function priceRow(c) {
  return row({
    title: `${c.item}${c.brand ? ' · ' + c.brand : ''}`,
    sub: [store.get('competitors', c.competitor_id)?.name, c.price != null ? `${c.price} ${c.currency}${c.unit ? ' / ' + c.unit : ''}` : null, short(c.seen_date), store.get('projects', c.project_id)?.name].filter(Boolean).join(' · '),
    onClick: () => editRecord('competitor_prices', c),
  });
}

export function CompetitorScreen({ id }) {
  const c = store.get('competitors', id);
  if (!c || c.deleted_at) return h('div', {}, header('Competitor', { back: true }), empty('Not found.'));
  const prices = store.where('competitor_prices', 'competitor_id', id).sort((a, b) => (b.seen_date || '').localeCompare(a.seen_date || ''));
  const lostTo = [...store.list('quotations'), ...store.list('projects')].filter((r) => r.lost_to_competitor_id === id);
  return h('div', {},
    header(c.name, { back: true, actions: [button('Edit', () => editRecord('competitors', c), 'link')] }),
    section('Details', h('dl', { class: 'facts' }, fact('Brands', c.brands), fact('Origin', c.origin), fact('Product lines', c.product_lines), fact('Notes', c.notes))),
    section(`Prices (${prices.length})`, prices.map(priceRow),
      button('+ Price seen', () => editRecord('competitor_prices', { competitor_id: id }, { title: 'Competitor price' }), 'btn small')),
    lostTo.length ? section(`Lost to them (${lostTo.length})`, lostTo.map((r) => row({ title: r.quote_no ? `Quote ${r.quote_no}` : r.name, sub: r.lost_reason, onClick: () => go(r.quote_no ? `/quote/${r.id}` : `/project/${r.id}`) }))) : null);
}
