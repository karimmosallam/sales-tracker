// Shared actions used by several screens: new quote (with its first revision), convert to PO,
// log activity, award a project, mark lost / on hold.

import { h, sheet, toast, attempt } from '../ui.js';
import { store } from '../store.js';
import { FIELDS } from '../models.js';
import { editRecord, buildForm } from '../forms.js';
import { latestRevision, netValue } from '../money.js';
import { quickFollowUp } from '../dates.js';
import { LOST_REASONS } from '../lists.js';
import { go } from '../router.js';

const REV_KEYS = ['gross_value', 'discount_pct', 'currency', 'valid_until'];

/** New quote in one sheet: quote fields + value of revision 0. */
export function newQuote(prefill = {}) {
  const revFields = FIELDS.quotation_revisions
    .filter((f) => REV_KEYS.includes(f.key))
    .map((f) => ({ ...f, key: `rev__${f.key}` }));
  const defaultFollow = quickFollowUp(store.settings.default_follow_up);
  let rev;
  return editRecord('quotations', { follow_up_date: defaultFollow, ...prefill }, {
    title: 'New quote',
    fields: [...FIELDS.quotations, ...revFields],
    beforeSave: (v) => {
      rev = {};
      for (const k of Object.keys(v)) if (k.startsWith('rev__')) { rev[k.slice(5)] = v[k]; delete v[k]; }
      return v;
    },
    afterSave: async (q) => {
      // If Save is tapped again after a failure here, update revision 0 instead of adding a second one.
      const rev0 = store.where('quotation_revisions', 'quotation_id', q.id).find((r) => Number(r.rev_no) === 0);
      await store.save('quotation_revisions', rev0
        ? { id: rev0.id, discount_pct: 0, ...rev }
        : { quotation_id: q.id, rev_no: 0, rev_date: q.created_at?.slice(0, 10), discount_pct: 0, ...rev });
      go(`/quote/${q.id}`);
    },
  });
}

/** Add a revision, pre-filled from the latest one. */
export function addRevision(quote) {
  const last = latestRevision(quote.id, store.data.quotation_revisions);
  return editRecord('quotation_revisions', {
    rev_no: last ? Number(last.rev_no) + 1 : 0,
    gross_value: last?.gross_value, discount_pct: last?.discount_pct, currency: last?.currency || 'EGP',
  }, { title: 'New revision', fixed: { quotation_id: quote.id } });
}

/** Convert quote to PO: PO pre-filled from the latest revision; quote -> Won, project -> PO/Won. */
export function convertToPo(quote) {
  const rev = latestRevision(quote.id, store.data.quotation_revisions);
  return editRecord('purchase_orders', {
    quotation_id: quote.id, project_id: quote.project_id, client_id: quote.contractor_id,
    employer_id: quote.employer_id, value: netValue(rev) || null, currency: rev?.currency || 'EGP',
  }, {
    title: `PO from quote ${quote.quote_no}`,
    fixed: { quotation_id: quote.id, employer_id: quote.employer_id },
    afterSave: async (po) => {
      await store.save('quotations', { id: quote.id, status: 'won', follow_up_date: null });
      if (quote.project_id) await store.save('projects', { id: quote.project_id, stage: 'po', status: 'won' });
      go(`/po/${po.id}`);
    },
  });
}

export function logActivity(prefill = {}) {
  return editRecord('activities', prefill, { title: 'Log activity' });
}

export function newProject(prefill = {}) {
  return editRecord('projects', prefill, { title: 'New project', afterSave: (p) => go(`/project/${p.id}`) });
}

/** Moving a project to Awarded: which contractor won, and what is the next step. */
export function awardProject(project) {
  const parties = store.where('project_parties', 'project_id', project.id)
    .filter((p) => ['main_contractor', 'mep_contractor', 'other'].includes(p.role));
  const fields = [
    { key: 'company_id', label: 'Which contractor won?', type: 'ref', table: 'companies', create: true },
    { key: 'next_step', label: 'Next step', type: 'text', default: 'Submit for approval to the winning contractor' },
    { key: 'next_step_date', label: 'Next step date', type: 'followup' },
  ];
  const form = buildForm(fields, {});
  const s = sheet('Project awarded', [
    parties.length ? h('p', { class: 'hint' }, `Bidding: ${parties.map((p) => store.get('companies', p.company_id)?.name).filter(Boolean).join(', ')}`) : null,
    form.el,
  ], {
    actions: [h('button', { class: 'link strong', onclick: async () => {
      const { values, errors } = form.read();
      if (errors.length) return toast(errors[0], 'red');
      try {
        let companyId = values.company_id;
        if (companyId && typeof companyId === 'object') companyId = (await store.save('companies', { name: companyId.__new, type: 'Main contractor', scope: 'mine' })).id;
        if (companyId) {
          const mine = parties.find((p) => p.company_id === companyId);
          await store.save('project_parties', mine ? { id: mine.id, bid_status: 'awarded' }
            : { project_id: project.id, company_id: companyId, role: 'main_contractor', bid_status: 'awarded' });
          for (const p of parties) if (p.company_id !== companyId && p.bid_status === 'bidding') await store.save('project_parties', { id: p.id, bid_status: 'lost' });
        }
        await store.save('projects', { id: project.id, stage: 'awarded', next_step: values.next_step, next_step_date: values.next_step_date || null });
        s.close(); toast('Project awarded');
      } catch (e) { toast(e.message, 'red'); }
    } }, 'Save')],
  });
}

/** Lost or on hold, for a project or a quote. */
export function closeAs(table, rec, status) {
  if (status === 'on_hold') {
    const fields = [{ key: 'date', label: 'Check again on', type: 'followup' }];
    const form = buildForm(fields, {});
    const s = sheet('On hold', form.el, { actions: [h('button', { class: 'link strong', onclick: async () => {
      const d = form.read().values.date || null;
      const patch = table === 'projects' ? { status: 'on_hold', next_step: 'Check if project restarted', next_step_date: d } : { status: 'on_hold', follow_up_date: d };
      if (await attempt(() => store.save(table, { id: rec.id, ...patch }), 'On hold')) s.close();
    } }, 'Save')] });
    return;
  }
  const fields = [
    { key: 'lost_reason', label: 'Reason', type: 'select', options: [{ value: '', label: '—' }, ...LOST_REASONS] },
    { key: 'lost_to_competitor_id', label: 'Lost to (competitor)', type: 'ref', table: 'competitors', create: true },
  ];
  const form = buildForm(fields, rec);
  const s = sheet('Mark as lost', form.el, { actions: [h('button', { class: 'link strong', onclick: async () => {
    const { values } = form.read();
    const ok = await attempt(async () => {
      if (values.lost_to_competitor_id && typeof values.lost_to_competitor_id === 'object') {
        values.lost_to_competitor_id = (await store.save('competitors', { name: values.lost_to_competitor_id.__new })).id;
      }
      const patch = { status: 'lost', ...values, ...(table === 'projects' ? { next_step_date: null } : { follow_up_date: null }) };
      return store.save(table, { id: rec.id, ...patch });
    }, 'Marked lost');
    if (ok) s.close();
  } }, 'Save')] });
}

/** One-tap follow-up chips that save immediately. */
export function followUpChips(table, rec, key) {
  const opts = [['3d', '3d'], ['1w', '1w'], ['2w', '2w'], ['none', 'None']];
  const date = h('input', { type: 'date', value: rec[key] || '', onchange: (e) => attempt(() => store.save(table, { id: rec.id, [key]: e.target.value || null }), 'Follow-up set') });
  return h('div', { class: 'followup' },
    h('div', { class: 'chips' }, opts.map(([v, l]) => h('button', { type: 'button', class: 'chip', onclick: () =>
      attempt(() => store.save(table, { id: rec.id, [key]: quickFollowUp(v) }), v === 'none' ? 'Follow-up cleared' : 'Follow-up set'),
    }, l))),
    date);
}
