// Companies and people.

import { h, header, row, section, empty, chips, button, link } from '../ui.js';
import { store } from '../store.js';
import { go, query } from '../router.js';
import { editRecord } from '../forms.js';
import { PARTY_ROLES, QUOTE_STATUS, ACTIVITY_TYPES, label } from '../lists.js';
import { short } from '../dates.js';
import { fact } from './projects.js';
import { logActivity } from './actions.js';

export function ContactsScreen() {
  const tab = query().t || 'companies';
  let filter = '';
  const listEl = h('div', { class: 'card list' });
  const draw = () => {
    const f = filter.toLowerCase();
    if (tab === 'companies') {
      const rows = store.list('companies').filter((c) => !f || `${c.name} ${c.type}`.toLowerCase().includes(f)).sort((a, b) => a.name.localeCompare(b.name));
      listEl.replaceChildren(...(rows.length ? rows.map((c) => row({ title: c.name, sub: [c.type, store.get('areas', c.area_id)?.name].filter(Boolean).join(' · '), onClick: () => go(`/company/${c.id}`) })) : [empty('No companies.')]));
    } else {
      const rows = store.list('people').filter((p) => !f || `${p.name} ${p.title} ${store.get('companies', p.company_id)?.name}`.toLowerCase().includes(f)).sort((a, b) => a.name.localeCompare(b.name));
      listEl.replaceChildren(...(rows.length ? rows.map((p) => row({ title: p.name, sub: [p.title, store.get('companies', p.company_id)?.name].filter(Boolean).join(' · '), onClick: () => go(`/person/${p.id}`) })) : [empty('No people.')]));
    }
  };
  draw();
  const add = () => (tab === 'companies' ? editRecord('companies', {}, { title: 'New company' }) : editRecord('people', {}, { title: 'New person' }));
  return h('div', {},
    header('Contacts', { back: true, actions: [button('+', add, 'btn round')] }),
    chips([{ value: 'companies', label: 'Companies' }, { value: 'people', label: 'People' }], tab, (v) => go(`/contacts?t=${v}`)),
    h('input', { class: 'search', type: 'search', placeholder: 'Filter', oninput: (e) => { filter = e.target.value; draw(); } }),
    listEl);
}

export function CompanyScreen({ id }) {
  const c = store.get('companies', id);
  if (!c || c.deleted_at) return h('div', {}, header('Company', { back: true }), empty('Not found.'));
  const people = store.where('people', 'company_id', id);
  const parties = store.where('project_parties', 'company_id', id);
  const quotes = store.where('quotations', 'contractor_id', id);
  const acts = store.where('activities', 'company_id', id).sort((a, b) => b.activity_date.localeCompare(a.activity_date));
  return h('div', {},
    header(c.name, { back: true, actions: [button('Edit', () => editRecord('companies', c, { title: 'Edit company' }), 'link')] }),
    section('Details', h('dl', { class: 'facts' }, fact('Type', c.type), fact('Area', store.get('areas', c.area_id)?.name),
      fact('Client of', c.scope === 'company' ? 'Company' : 'Mine'), fact('Notes', c.notes)), link(c.drive_url, 'Open on Drive')),
    section('People', people.map((p) => row({ title: p.name, sub: p.title, onClick: () => go(`/person/${p.id}`) })),
      button('+ Person', () => editRecord('people', { company_id: id }, { title: 'New person' }), 'btn small')),
    section('Projects', parties.length ? parties.map((pt) => row({ title: store.get('projects', pt.project_id)?.name ?? '—', sub: label(PARTY_ROLES, pt.role), onClick: () => go(`/project/${pt.project_id}`) })) : empty('None yet.')),
    quotes.length ? section('Quotes', quotes.map((q) => row({ title: `Quote ${q.quote_no}`, badge: label(QUOTE_STATUS, q.status), onClick: () => go(`/quote/${q.id}`) }))) : null,
    section('Activities', acts.slice(0, 10).map((a) => row({ title: a.note || label(ACTIVITY_TYPES, a.type), sub: short(a.activity_date), onClick: () => go(`/activity/${a.id}`) })),
      button('+ Log activity', () => logActivity({ company_id: id }), 'btn small')));
}

export function PersonScreen({ id }) {
  const p = store.get('people', id);
  if (!p || p.deleted_at) return h('div', {}, header('Person', { back: true }), empty('Not found.'));
  const digits = (s) => String(s || '').replace(/[^\d+]/g, '');
  const wa = digits(p.whatsapp || p.mobile).replace(/^\+/, '').replace(/^0/, '20'); // Egyptian 01x -> 201x
  const photo = h('div', { class: 'card-photo' });
  if (p.card_photo_path) store.backend.cardUrl(p.card_photo_path).then((u) => { if (u) photo.replaceChildren(h('img', { src: u, alt: 'Business card' })); });
  const acts = store.where('activities', 'person_id', id).sort((a, b) => b.activity_date.localeCompare(a.activity_date));
  return h('div', {},
    header(p.name, { back: true, actions: [button('Edit', () => editRecord('people', p, { title: 'Edit person' }), 'link')] }),
    h('div', { class: 'quick' },
      p.mobile ? h('a', { class: 'btn', href: `tel:${digits(p.mobile)}` }, 'Call') : null,
      wa ? h('a', { class: 'btn', href: `https://wa.me/${wa}`, target: '_blank', rel: 'noopener' }, 'WhatsApp') : null,
      p.email ? h('a', { class: 'btn', href: `mailto:${p.email}` }, 'Email') : null),
    section('Details', h('dl', { class: 'facts' }, fact('Company', store.get('companies', p.company_id)?.name), fact('Title', p.title),
      fact('Mobile', p.mobile), fact('Email', p.email), fact('Notes', p.notes)), photo),
    section('Activities', acts.slice(0, 10).map((a) => row({ title: a.note || label(ACTIVITY_TYPES, a.type), sub: short(a.activity_date), onClick: () => go(`/activity/${a.id}`) })),
      button('+ Log activity', () => logActivity({ person_id: id, company_id: p.company_id }), 'btn small')));
}
