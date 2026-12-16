// Friday weekly review: what moved this week, and what is stuck.

import { h, header, row, section, empty, button } from '../ui.js';
import { store } from '../store.js';
import { go } from '../router.js';
import { weekRange, inRange, short } from '../dates.js';
import { egp, compact } from '../money.js';
import { ACTIVITY_TYPES, STAGES, PROJECT_STATUS, label } from '../lists.js';
import { downloadBackup, lastBackup } from '../backup.js';
import { dueItems, stuckItems } from '../due.js';

export function ReviewScreen() {
  const { start, end } = weekRange();
  const inWeek = (d) => inRange((d || '').slice(0, 10), start, end);

  const acts = store.list('activities').filter((a) => inWeek(a.activity_date));
  const byType = ACTIVITY_TYPES.map((t) => [t.label, acts.filter((a) => a.type === t.value).length]).filter(([, n]) => n);
  const newProjects = store.list('projects').filter((p) => inWeek(p.created_at));
  // Real moves come from the stage history (a typo fix does not count as progress).
  // Rows with no from_stage are the "created" rows; new projects are listed separately.
  const visible = new Set(store.list('projects').map((p) => p.id));
  const moves = new Map(); // project id -> first and last move this week
  for (const m of [...store.data.project_stage_history].sort((a, b) => a.changed_at.localeCompare(b.changed_at))) {
    if (!m.from_stage || !visible.has(m.project_id) || !inWeek(m.changed_at)) continue;
    const cur = moves.get(m.project_id);
    moves.set(m.project_id, { from: cur?.from || m, to: m });
  }
  const movedProjects = [...moves.entries()]
    .filter(([id]) => !newProjects.some((p) => p.id === id))
    .map(([id, mv]) => ({ p: store.get('projects', id), mv }))
    .filter(({ p }) => p);
  const moveText = ({ from, to }) => {
    const parts = [];
    if (from.from_stage !== to.to_stage) parts.push(`${label(STAGES, from.from_stage)} → ${label(STAGES, to.to_stage)}`);
    if (from.from_status !== to.to_status) parts.push(label(PROJECT_STATUS, to.to_status));
    return parts.join(' · ') || 'Moved and back';
  };
  const newQuotes = store.list('quotations').filter((q) => inWeek(q.created_at));
  const closedQuotes = store.list('quotations').filter((q) => inWeek(q.updated_at) && ['won', 'lost', 'on_hold'].includes(q.status));
  const pos = store.list('purchase_orders').filter((p) => inWeek(p.po_date));
  const poIds = new Set(store.list('purchase_orders').map((p) => p.id));
  const invs = store.list('invoices').filter((i) => poIds.has(i.po_id) && inWeek(i.invoice_date));
  const cols = store.list('collections').filter((c) => inWeek(c.collected_date));
  const overdue = dueItems(store, end).filter((d) => d.date < start);
  const stuck = stuckItems(store, store.settings.stale_days);

  const sum = (rows) => compact(rows.reduce((s, r) => s + egp(r), 0));

  return h('div', {},
    header(`Week ${short(start)} – ${short(end)}`, { back: true }),
    h('div', { class: 'kpis' },
      tile('Activities', acts.length), tile('New quotes', newQuotes.length), tile('POs', `${pos.length} · ${sum(pos)}`),
      tile('Invoiced', sum(invs)), tile('Collected', sum(cols))),
    byType.length ? h('p', { class: 'hint' }, byType.map(([t, n]) => `${t} ${n}`).join(' · ')) : null,
    section('Moved this week',
      [...newProjects.map((p) => row({ title: p.name, sub: 'New project', onClick: () => go(`/project/${p.id}`) })),
        ...movedProjects.map(({ p, mv }) => row({ title: p.name, sub: moveText(mv), onClick: () => go(`/project/${p.id}`) })),
        ...newQuotes.map((q) => row({ title: `Quote ${q.quote_no}`, sub: 'New quote', onClick: () => go(`/quote/${q.id}`) })),
        ...closedQuotes.map((q) => row({ title: `Quote ${q.quote_no}`, sub: q.status === 'won' ? 'Won' : q.status === 'lost' ? 'Lost' : 'On hold', tone: q.status === 'won' ? 'green' : 'red', onClick: () => go(`/quote/${q.id}`) }))]
        .slice(0, 40).concat(newProjects.length + movedProjects.length + newQuotes.length + closedQuotes.length ? [] : [empty('Nothing moved yet this week.')])),
    section(`Overdue from before this week (${overdue.length})`,
      overdue.length ? overdue.map((d) => row({ title: d.title, sub: short(d.date), tone: 'red', onClick: () => go(d.kind === 'quote' ? `/quote/${d.id}` : d.kind === 'project' ? `/project/${d.id}` : `/activity/${d.id}`) })) : empty('None.')),
    section(`Stuck (${stuck.length})`,
      stuck.length ? stuck.map((s) => row({ title: s.title, sub: s.why, tone: 'amber', onClick: () => go(s.kind === 'quote' ? `/quote/${s.id}` : `/project/${s.id}`) })) : empty('Nothing stuck.')),
    section('Last step of the review',
      h('p', { class: 'hint' }, `Save a full backup to Google Drive. Last one: ${lastBackup() || 'never'}.`),
      button('Download full backup', downloadBackup, 'btn small')));
}

function tile(name, value) {
  return h('div', { class: 'kpi static' }, h('div', { class: 'kpi-top' }, h('span', {}, name)), h('div', { class: 'kpi-value' }, String(value)));
}
