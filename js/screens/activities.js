// Activities list and one activity.

import { h, header, row, section, empty, button, attempt } from '../ui.js';
import { store } from '../store.js';
import { go } from '../router.js';
import { editRecord } from '../forms.js';
import { ACTIVITY_TYPES, label } from '../lists.js';
import { short, relative } from '../dates.js';
import { fact } from './projects.js';
import { logActivity, followUpChips } from './actions.js';

export function ActivitiesScreen() {
  const list = store.list('activities').sort((a, b) => b.activity_date.localeCompare(a.activity_date)).slice(0, 100);
  return h('div', {},
    header('Activities', { back: true, actions: [button('+', () => logActivity(), 'btn round')] }),
    list.length ? h('div', { class: 'card list' }, list.map((a) => row({
      title: a.note || label(ACTIVITY_TYPES, a.type),
      sub: [short(a.activity_date), label(ACTIVITY_TYPES, a.type), store.get('companies', a.company_id)?.name, store.get('projects', a.project_id)?.name].filter(Boolean).join(' · '),
      onClick: () => go(`/activity/${a.id}`),
    }))) : empty('No activities yet.'));
}

export function ActivityScreen({ id }) {
  const a = store.get('activities', id);
  if (!a || a.deleted_at) return h('div', {}, header('Activity', { back: true }), empty('Not found.'));
  return h('div', {},
    header(label(ACTIVITY_TYPES, a.type), { back: true, actions: [button('Edit', () => editRecord('activities', a, { title: 'Edit activity' }), 'link')] }),
    section('', h('dl', { class: 'facts' },
      fact('Date', short(a.activity_date)), fact('Company', store.get('companies', a.company_id)?.name), fact('Person', store.get('people', a.person_id)?.name),
      fact('Project', store.get('projects', a.project_id)?.name), fact('Quote', store.get('quotations', a.quotation_id)?.quote_no),
      fact('Note', a.note), fact('Outcome', a.outcome))),
    a.next_step || a.next_step_date ? section('Next step',
      h('p', {}, a.next_step || ''), h('p', { class: 'hint' }, a.next_step_date ? `${short(a.next_step_date)} · ${relative(a.next_step_date)}` : ''),
      a.done ? h('p', { class: 'hint' }, 'Done') : [
        button('Done', () => attempt(() => store.save('activities', { id, done: true }), 'Done'), 'btn primary'),
        button('Done + log next', async () => { if (!(await attempt(() => store.save('activities', { id, done: true })))) return; logActivity({ company_id: a.company_id, person_id: a.person_id, project_id: a.project_id, quotation_id: a.quotation_id }); }, 'btn'),
        followUpChips('activities', a, 'next_step_date')]) : null);
}
