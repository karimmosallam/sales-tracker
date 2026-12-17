// Home: search on top, target and money cards, today's follow-ups, quick add.

import { h, row, section, empty, progress, button } from '../ui.js';
import { store } from '../store.js';
import { go } from '../router.js';
import { dashboard, compact, full } from '../money.js';
import { dueItems } from '../due.js';
import { relative, today, dailyLine } from '../dates.js';
import { searchBox, resultsView } from './search.js';
import { newQuote, logActivity, newProject } from './actions.js';

export function employerSwitch() {
  const emp = store.get('employers', store.settings.current_employer_id);
  const all = store.employerFilter === 'all';
  return h('button', { class: 'chip on small', onclick: () => store.setEmployerFilter(all ? 'current' : 'all') },
    all ? 'All employers' : (emp?.name || 'No employer set'));
}

function moneyCard(title, part, tone, to) {
  return h('button', { class: 'kpi', type: 'button', onclick: () => go(to) },
    h('div', { class: 'kpi-top' }, h('span', {}, title), h('strong', {}, `${part.pct}%`)),
    h('div', { class: 'kpi-value' }, `${compact(part.egp)} EGP`),
    progress(part.pct, tone));
}

export function HomeScreen() {
  const year = new Date().getFullYear();
  const empId = store.employerFilter === 'all' ? null : store.settings.current_employer_id;
  const d = dashboard({ pos: store.data.purchase_orders, invoices: store.data.invoices, collections: store.data.collections, targets: store.data.targets },
    store.settings, year, empId);
  const due = dueItems(store);
  const t = today();
  const line = dailyLine(store.settings.motivation_lines, t);

  const main = h('div', {},
    h('section', { class: 'card target' },
      h('div', { class: 'target-head' }, h('span', {}, `Target ${year}`), employerSwitch()),
      h('div', { class: 'target-value' }, d.target ? full(d.target) : 'No target yet'),
      d.target ? h('div', { class: 'hint' }, `Achieved (${store.settings.target_basis}) ${d.achieved.pct}% · ${compact(d.remaining)} EGP to go`) : button('Set target', () => go('/settings'), 'btn small')),
    h('div', { class: 'kpis' },
      moneyCard('PO value', d.po, 'navy', '/money/pos'),
      moneyCard('Invoiced', d.invoiced, 'green', '/money/invoices'),
      moneyCard('Collected', d.collected, 'teal', '/money/collections')),
    h('div', { class: 'quick' },
      button('+ Activity', () => logActivity(), 'btn'),
      button('+ Quote', () => newQuote(), 'btn'),
      button('+ Project', () => newProject(), 'btn')),
    section(`Today (${due.length})`,
      due.length ? due.slice(0, 30).map((it) => row({
        title: it.title,
        sub: subFor(it),
        badge: relative(it.date, t),
        tone: it.date < t ? 'red' : 'amber',
        onClick: () => openDue(it),
      })) : empty('Nothing due. Nice.')),
    store.online ? null : h('p', { class: 'hint center' }, 'Offline: showing saved data. Saving needs a connection.'),
    store.cacheProblem ? h('p', { class: 'hint center' }, store.cacheProblem) : null);

  const results = h('div');
  const box = searchBox((v) => {
    main.hidden = !!v.trim();
    results.replaceChildren(v.trim() ? resultsView(v) : '');
  });
  return h('div', {}, h('header', { class: 'top home' }, h('h1', {}, 'Sales')),
    line ? h('p', { class: 'hint', dir: 'auto', style: { fontStyle: 'italic' } }, line) : null,
    box, results, main);
}

function subFor(it) {
  const r = it.ref;
  if (it.kind === 'quote') return [store.get('companies', r.contractor_id)?.name, store.get('projects', r.project_id)?.name].filter(Boolean).join(' · ');
  if (it.kind === 'project') return r.name;
  return [store.get('people', r.person_id)?.name, store.get('companies', r.company_id)?.name, store.get('projects', r.project_id)?.name].filter(Boolean).join(' · ');
}

function openDue(it) {
  if (it.kind === 'quote') return go(`/quote/${it.id}`);
  if (it.kind === 'project') return go(`/project/${it.id}`);
  return go(`/activity/${it.id}`);
}
