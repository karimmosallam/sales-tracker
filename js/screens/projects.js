// Projects list and project detail.

import { h, header, row, section, empty, button, chips, link, attempt } from '../ui.js';
import { store } from '../store.js';
import { go, query } from '../router.js';
import { editRecord } from '../forms.js';
import { STAGES, PROJECT_STATUS, PARTY_ROLES, BID_STATUS, APPROVAL_STATUS, QUOTE_STATUS, ACTIVITY_TYPES, label } from '../lists.js';
import { relative, short } from '../dates.js';
import { latestRevision, netValue, compact, full } from '../money.js';
import { newQuote, logActivity, newProject, awardProject, closeAs, followUpChips } from './actions.js';

const toneFor = (p) => (p.status === 'lost' ? 'red' : p.status === 'on_hold' ? 'amber' : p.status === 'won' ? 'green' : 'navy');

export function ProjectsScreen() {
  const q = query();
  const status = q.s || 'open';
  const stage = q.stage || '';
  const area = q.area || '';
  const set = (k, v) => { const p = new URLSearchParams({ ...q, [k]: v }); go(`/projects?${p}`); };

  let list = store.list('projects');
  if (status !== 'all') list = list.filter((p) => p.status === status);
  if (stage) list = list.filter((p) => p.stage === stage);
  if (area) list = list.filter((p) => p.area_id === area);
  list.sort((a, b) => (a.next_step_date || '9999').localeCompare(b.next_step_date || '9999'));

  const areas = store.list('areas').sort((a, b) => (a.sort ?? 100) - (b.sort ?? 100));
  return h('div', {},
    header('Projects', { actions: [button('+', () => newProject(), 'btn round')] }),
    chips([...PROJECT_STATUS, { value: 'all', label: 'All' }], status, (v) => set('s', v)),
    h('div', { class: 'filters' },
      h('select', { onchange: (e) => set('stage', e.target.value) },
        h('option', { value: '' }, 'All stages'), STAGES.map((s) => h('option', { value: s.value, selected: s.value === stage }, s.label))),
      h('select', { onchange: (e) => set('area', e.target.value) },
        h('option', { value: '' }, 'All areas'), areas.map((a) => h('option', { value: a.id, selected: a.id === area }, `${a.region}: ${a.name}`)))),
    list.length ? h('div', { class: 'card list' }, list.map((p) => row({
      title: p.name,
      sub: [store.get('areas', p.area_id)?.name, p.next_step, p.next_step_date ? relative(p.next_step_date) : null].filter(Boolean).join(' · '),
      badge: label(STAGES, p.stage),
      tone: toneFor(p),
      onClick: () => go(`/project/${p.id}`),
    }))) : empty('No projects here.'));
}

export function ProjectScreen({ id }) {
  const p = store.get('projects', id);
  if (!p || p.deleted_at) return h('div', {}, header('Project', { back: true }), empty('Not found.'));

  const stageIdx = STAGES.findIndex((s) => s.value === p.stage);
  const setStage = async (v) => {
    if (v === p.stage) return;
    if (v === 'awarded') return awardProject(p);
    await attempt(() => store.save('projects', { id: p.id, stage: v, ...(v === 'po' ? { status: 'won' } : p.status === 'won' ? { status: 'open' } : {}) }));
  };

  const parties = store.where('project_parties', 'project_id', id);
  const quotes = store.where('quotations', 'project_id', id);
  const pos = store.where('purchase_orders', 'project_id', id);
  const acts = store.where('activities', 'project_id', id).sort((a, b) => b.activity_date.localeCompare(a.activity_date));
  const prices = store.where('competitor_prices', 'project_id', id);

  return h('div', {},
    header(p.name, { back: true, actions: [button('Edit', () => editRecord('projects', p, { title: 'Edit project' }), 'link')] }),
    h('div', { class: 'stepper' }, STAGES.map((s, i) => h('button', {
      type: 'button', class: `step ${i < stageIdx ? 'done' : ''} ${i === stageIdx ? 'on' : ''}`, onclick: () => setStage(s.value),
    }, s.label))),
    h('div', { class: 'status-line' },
      h('span', { class: `badge b-${toneFor(p)}` }, label(PROJECT_STATUS, p.status)),
      p.status === 'open'
        ? [button('On hold', () => closeAs('projects', p, 'on_hold'), 'btn small ghost'), button('Lost', () => closeAs('projects', p, 'lost'), 'btn small ghost danger')]
        : button('Reopen', () => attempt(() => store.save('projects', { id: p.id, status: 'open' }), 'Reopened'), 'btn small ghost')),

    section('Next step',
      h('p', {}, p.next_step || h('span', { class: 'hint' }, 'No next step')),
      h('p', { class: 'hint' }, p.next_step_date ? `${short(p.next_step_date)} · ${relative(p.next_step_date)}` : ''),
      followUpChips('projects', p, 'next_step_date')),

    section('Details',
      h('dl', { class: 'facts' },
        fact('Area', store.get('areas', p.area_id)?.name),
        fact('Estimated', p.est_value ? full(p.est_value, p.est_currency) : null),
        fact('Tender date', short(p.tender_date)),
        fact('Lost reason', p.status === 'lost' ? [p.lost_reason, store.get('competitors', p.lost_to_competitor_id)?.name].filter(Boolean).join(' · ') : null),
        fact('Notes', p.notes)),
      link(p.drive_url, 'Open files on Drive')),

    section('Parties',
      parties.length ? parties.map((pt) => row({
        title: store.get('companies', pt.company_id)?.name || '—',
        sub: [label(PARTY_ROLES, pt.role), label(BID_STATUS, pt.bid_status), label(APPROVAL_STATUS, pt.approval_status)].filter(Boolean).join(' · '),
        onClick: () => editRecord('project_parties', pt, { title: 'Edit party' }),
      })) : empty('Add the consultant and the contractors.'),
      button('+ Party', () => editRecord('project_parties', {}, { title: 'Add party', fixed: { project_id: id } }), 'btn small')),

    section('Quotes',
      quotes.map((q) => {
        const rev = latestRevision(q.id, store.data.quotation_revisions);
        return row({ title: `Quote ${q.quote_no} · ${store.get('companies', q.contractor_id)?.name ?? ''}`, sub: rev ? `${compact(netValue(rev))} ${rev.currency}` : '', badge: label(QUOTE_STATUS, q.status), onClick: () => go(`/quote/${q.id}`) });
      }),
      button('+ Quote', () => newQuote({ project_id: id }), 'btn small')),

    pos.length ? section('POs', pos.map((po) => row({ title: `PO ${po.po_no}`, sub: `${short(po.po_date)} · ${full(po.value, po.currency)}`, onClick: () => go(`/po/${po.id}`) }))) : null,

    section('Activities',
      acts.slice(0, 10).map((a) => row({ title: a.note || label(ACTIVITY_TYPES, a.type), sub: `${short(a.activity_date)} · ${label(ACTIVITY_TYPES, a.type)}`, onClick: () => go(`/activity/${a.id}`) })),
      button('+ Log activity', () => logActivity({ project_id: id }), 'btn small')),

    section('Competitor prices',
      prices.map((c) => row({ title: `${c.item} · ${store.get('competitors', c.competitor_id)?.name ?? ''}`, sub: c.price ? `${c.price} ${c.currency} ${c.unit ? '/ ' + c.unit : ''}` : '', onClick: () => editRecord('competitor_prices', c) })),
      button('+ Price seen', () => editRecord('competitor_prices', { project_id: id }, { title: 'Competitor price' }), 'btn small')));
}

export function fact(k, v) {
  if (v == null || v === '') return null;
  return [h('dt', {}, k), h('dd', {}, v)];
}
