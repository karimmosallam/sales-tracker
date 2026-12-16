// What needs action: follow-ups due today or overdue, and stuck items for the weekly review.

import { OPEN_QUOTE } from './lists.js';
import { today, daysBetween } from './dates.js';

/** Items with a next date on or before `upto` (default today): open ones, and on-hold ones
 *  whose "Check again on" date has come (otherwise on-hold work is forgotten). */
export function dueItems(store, upto = today()) {
  const out = [];
  for (const q of store.list('quotations')) {
    if (q.follow_up_date && q.follow_up_date <= upto && (OPEN_QUOTE.includes(q.status) || q.status === 'on_hold')) {
      const title = q.status === 'on_hold' ? `Check again: quote ${q.quote_no} (on hold)` : `Follow up quote ${q.quote_no}`;
      out.push({ kind: 'quote', id: q.id, date: q.follow_up_date, title, ref: q });
    }
  }
  for (const p of store.list('projects')) {
    if (p.next_step_date && p.next_step_date <= upto && (p.status === 'open' || p.status === 'on_hold')) {
      const title = p.status === 'on_hold' ? `Check again: ${p.name} (on hold)` : (p.next_step || `Next step: ${p.name}`);
      out.push({ kind: 'project', id: p.id, date: p.next_step_date, title, ref: p });
    }
  }
  for (const a of store.list('activities')) {
    if (a.next_step_date && a.next_step_date <= upto && !a.done) {
      out.push({ kind: 'activity', id: a.id, date: a.next_step_date, title: a.next_step || 'Follow up', ref: a });
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}

/** Open projects and quotes that look stuck. */
export function stuckItems(store, staleDays = 14, now = today()) {
  const out = [];
  const old = (r) => r.updated_at && daysBetween(r.updated_at.slice(0, 10), now) >= staleDays;
  for (const p of store.list('projects')) {
    if (p.status !== 'open') continue;
    if (!p.next_step_date) out.push({ kind: 'project', id: p.id, title: p.name, why: 'No next step date' });
    else if (old(p)) out.push({ kind: 'project', id: p.id, title: p.name, why: `No change for ${staleDays}+ days` });
  }
  for (const q of store.list('quotations')) {
    if (!OPEN_QUOTE.includes(q.status)) continue;
    if (!q.follow_up_date) out.push({ kind: 'quote', id: q.id, title: `Quote ${q.quote_no}`, why: 'No follow-up date' });
    else if (old(q)) out.push({ kind: 'quote', id: q.id, title: `Quote ${q.quote_no}`, why: `No change for ${staleDays}+ days` });
  }
  return out;
}
