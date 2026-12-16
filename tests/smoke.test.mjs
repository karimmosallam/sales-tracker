// Smoke test: renders every screen and every form in demo mode with a tiny fake DOM.
// It catches runtime errors in render code; it does not check looks. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import { El } from './fakedom.mjs';

const { store } = await import('../js/store.js');
const screens = {
  ...(await import('../js/screens/home.js')), ...(await import('../js/screens/projects.js')), ...(await import('../js/screens/quotes.js')),
  ...(await import('../js/screens/money.js')), ...(await import('../js/screens/contacts.js')), ...(await import('../js/screens/competitors.js')),
  ...(await import('../js/screens/activities.js')), ...(await import('../js/screens/review.js')), ...(await import('../js/screens/more.js')),
  ...(await import('../js/screens/search.js')),
};
const { FIELDS } = await import('../js/models.js');
const { buildForm } = await import('../js/forms.js');

test('every screen renders with sample data', async () => {
  await store.init();
  await store.loadAll();
  const emp = await store.save('employers', { name: 'Employer B' });
  await store.saveSettings({ current_employer_id: emp.id });
  await store.save('targets', { employer_id: emp.id, year: new Date().getFullYear(), amount: 50_000_000 });
  const co = await store.save('companies', { name: 'Atrium', type: 'Main contractor', scope: 'mine' });
  const per = await store.save('people', { name: 'Eng. Test', company_id: co.id, mobile: '01000000000' });
  const pr = await store.save('projects', { name: 'Oncology Building', stage: 'tender', status: 'open', next_step: 'Call', next_step_date: '2020-01-01' });
  await store.save('project_parties', { project_id: pr.id, company_id: co.id, role: 'main_contractor', bid_status: 'bidding' });
  const q = await store.save('quotations', { quote_no: 'Q-1', project_id: pr.id, contractor_id: co.id, status: 'sent', follow_up_date: '2020-01-02' });
  await store.save('quotation_revisions', { quotation_id: q.id, rev_no: 0, gross_value: 1000, discount_pct: 10, currency: 'EGP' });
  const po = await store.save('purchase_orders', { po_no: 'PO-1', po_date: `${new Date().getFullYear()}-01-10`, value: 100, currency: 'USD', rate_to_egp: 50, quotation_id: q.id, project_id: pr.id, client_id: co.id });
  const inv = await store.save('invoices', { po_id: po.id, invoice_no: 'I-1', invoice_date: `${new Date().getFullYear()}-02-01`, amount: 4000, currency: 'EGP', rate_to_egp: 1, due_date: '2020-01-01' });
  await store.save('collections', { invoice_id: inv.id, collected_date: `${new Date().getFullYear()}-03-01`, amount: 20, currency: 'USD', rate_to_egp: 51 });
  const act = await store.save('activities', { type: 'visit', activity_date: '2026-12-15', company_id: co.id, person_id: per.id, project_id: pr.id, note: 'Visited', next_step: 'Send catalogue', next_step_date: '2020-01-03' });
  const comp = await store.save('competitors', { name: 'Rival Co', brands: 'X' });
  await store.save('competitor_prices', { competitor_id: comp.id, item: 'Spring isolator', price: 10, currency: 'USD', project_id: pr.id });

  const calls = [
    ['HomeScreen', {}], ['ProjectsScreen', {}], ['ProjectScreen', { id: pr.id }], ['QuotesScreen', {}], ['QuoteScreen', { id: q.id }],
    ['MoneyScreen', { tab: 'pos' }], ['MoneyScreen', { tab: 'invoices' }], ['MoneyScreen', { tab: 'collections' }],
    ['PoScreen', { id: po.id }], ['InvoiceScreen', { id: inv.id }], ['ContactsScreen', {}], ['CompanyScreen', { id: co.id }],
    ['PersonScreen', { id: per.id }], ['CompetitorsScreen', {}], ['CompetitorScreen', { id: comp.id }], ['ActivitiesScreen', {}],
    ['ActivityScreen', { id: act.id }], ['ReviewScreen', {}], ['MoreScreen', {}], ['SearchScreen', {}], ['ProjectScreen', { id: 'missing' }],
  ];
  for (const [name, args] of calls) {
    const el = screens[name](args);
    assert.ok(el instanceof El, `${name} returns an element`);
  }
  const home = screens.HomeScreen().textContent;
  assert.match(home, /Today \(3\)/);
  assert.match(screens.searchAll('oncology').map((g) => g.group.name).join(','), /Projects/);
});

test('every form builds and validates', () => {
  for (const [table, fields] of Object.entries(FIELDS)) {
    const f = buildForm(fields, {});
    const { errors } = f.read();
    const required = fields.filter((x) => x.required && !x.showIf && x.default === undefined).length;
    assert.ok(errors.length >= Math.min(1, required), `${table} reports missing required fields`);
  }
  const po = buildForm(FIELDS.purchase_orders, { po_no: 'X', value: 5, currency: 'USD' });
  assert.ok(po.read().errors.some((e) => /rate/i.test(e)), 'USD PO without rate is refused');
});
