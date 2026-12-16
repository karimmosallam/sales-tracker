// Run with:  node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { egp, dashboard, notInvoiced, outstanding, overdueBuckets, latestRevision, netValue, compact, perCurrency } from '../js/money.js';
import { quickFollowUp, weekRange, relative, addDays } from '../js/dates.js';

const settings = { target_basis: 'invoiced' };
const E1 = 'emp-a', E2 = 'emp-b';

test('EGP value is locked by the record own rate', () => {
  assert.equal(egp({ value: 1_000_000, currency: 'EUR', rate_to_egp: 65 }), 65_000_000);
  assert.equal(egp({ amount: 500, currency: 'EGP', rate_to_egp: 99 }), 500); // EGP ignores rate
  assert.equal(egp({ amount: 10, currency: 'USD' }), 0); // missing rate never invents money
});

test('a later PO at a new rate does not change an earlier PO', () => {
  const pos = [
    { id: 'a', employer_id: E1, po_date: '2026-03-01', value: 1_000_000, currency: 'EUR', rate_to_egp: 65 },
    { id: 'b', employer_id: E1, po_date: '2026-09-01', value: 1_000_000, currency: 'EUR', rate_to_egp: 50 },
  ];
  const d = dashboard({ pos, invoices: [], collections: [], targets: [] }, settings, 2026, E1);
  assert.equal(d.po.egp, 115_000_000);
});

test('dashboard: target, PO, invoiced, collected and % of target', () => {
  const data = {
    targets: [{ employer_id: E1, year: 2026, amount: 100_000_000 }, { employer_id: E2, year: 2026, amount: 5 }],
    pos: [
      { id: 'p1', employer_id: E1, po_date: '2026-02-10', value: 1_000_000, currency: 'USD', rate_to_egp: 50 },
      { id: 'p2', employer_id: E1, po_date: '2025-12-20', value: 10_000_000, currency: 'EGP' }, // last year
      { id: 'p3', employer_id: E2, po_date: '2026-05-01', value: 999, currency: 'EGP' },        // other employer
      { id: 'p4', employer_id: E1, po_date: '2026-06-01', value: 5, currency: 'EGP', deleted_at: '2026-06-02' },
    ],
    invoices: [
      // invoice of last year's PO, issued this year: counts this year
      { id: 'i1', po_id: 'p2', invoice_date: '2026-01-15', amount: 10_000_000, currency: 'EGP' },
      // USD PO invoiced in EGP
      { id: 'i2', po_id: 'p1', invoice_date: '2026-04-01', amount: 20_000_000, currency: 'EGP' },
      { id: 'i3', po_id: 'p3', invoice_date: '2026-06-01', amount: 999, currency: 'EGP' },
    ],
    collections: [
      { id: 'c1', invoice_id: 'i1', collected_date: '2026-02-01', amount: 100_000, currency: 'USD', rate_to_egp: 49 },
      { id: 'c2', invoice_id: 'i2', collected_date: '2027-01-05', amount: 1, currency: 'EGP' }, // next year
    ],
  };
  const d = dashboard(data, settings, 2026, E1);
  assert.equal(d.target, 100_000_000);
  assert.equal(d.po.egp, 50_000_000);
  assert.equal(d.po.pct, 50);
  assert.equal(d.invoiced.egp, 30_000_000);
  assert.equal(d.invoiced.pct, 30);
  assert.equal(d.collected.egp, 4_900_000);
  assert.equal(d.achieved.egp, 30_000_000);
  assert.equal(d.remaining, 70_000_000);

  const all = dashboard(data, settings, 2026, null);
  assert.equal(all.target, 100_000_005);
  assert.equal(all.po.egp, 50_000_999);

  const byPo = dashboard(data, { target_basis: 'po' }, 2026, E1);
  assert.equal(byPo.achieved.egp, 50_000_000);
});

test('no target gives 0% instead of dividing by zero', () => {
  const d = dashboard({ pos: [{ id: 'x', po_date: '2026-01-01', value: 5, currency: 'EGP' }], invoices: [], collections: [], targets: [] }, settings, 2026);
  assert.equal(d.po.pct, 0);
});

test('not invoiced and outstanding, with closed ticks for FX leftovers', () => {
  const po = { id: 'p', value: 100_000, currency: 'USD', rate_to_egp: 50 }; // 5,000,000 EGP
  const invs = [{ id: 'i', po_id: 'p', amount: 4_800_000, currency: 'EGP' }];
  assert.equal(notInvoiced(po, invs), 200_000);
  assert.equal(notInvoiced({ ...po, invoicing_closed: true }, invs), 0);
  assert.equal(notInvoiced(po, [{ id: 'j', po_id: 'p', amount: 9e9, currency: 'EGP' }]), 0);

  const inv = { id: 'i', amount: 100_000, currency: 'USD', rate_to_egp: 50 }; // 5,000,000
  const cols = [{ invoice_id: 'i', amount: 4_000_000, currency: 'EGP' }, { invoice_id: 'i', amount: 10_000, currency: 'USD', rate_to_egp: 51 }];
  assert.equal(outstanding(inv, cols), 490_000);
  assert.equal(outstanding({ ...inv, collection_closed: true }, cols), 0);
});

test('overdue buckets', () => {
  const invs = [
    { id: 'a', amount: 100, currency: 'EGP', due_date: '2026-12-20' },
    { id: 'b', amount: 200, currency: 'EGP', due_date: '2026-12-01' },
    { id: 'c', amount: 300, currency: 'EGP', due_date: '2026-08-01' },
    { id: 'd', amount: 400, currency: 'EGP', due_date: '2026-11-01', collection_closed: true },
  ];
  const b = overdueBuckets(invs, [], '2026-12-15');
  assert.deepEqual(b, { current: 100, d1_30: 200, d31_60: 0, d61_90: 0, d90p: 300 });
});

test('quotation revisions and discounts', () => {
  const revs = [
    { quotation_id: 'q', rev_no: 0, gross_value: 1000, discount_pct: 0 },
    { quotation_id: 'q', rev_no: 2, gross_value: 1000, discount_pct: 10 },
    { quotation_id: 'q', rev_no: 1, gross_value: 1000, discount_pct: 5 },
    { quotation_id: 'z', rev_no: 9, gross_value: 1, discount_pct: 0 },
  ];
  const r = latestRevision('q', revs);
  assert.equal(r.rev_no, 2);
  assert.equal(netValue(r), 900);
});

test('per-currency totals and compact numbers', () => {
  assert.deepEqual(perCurrency([{ amount: 1, currency: 'EGP' }, { amount: 2, currency: 'USD' }, { amount: 3 }]), { EGP: 4, USD: 2 });
  assert.equal(compact(65_000_000), '65M');
  assert.equal(compact(1_250_000), '1.25M');
  assert.equal(compact(85_400), '85K');
});

test('follow-up quick buttons and review week', () => {
  assert.equal(quickFollowUp('3d', '2026-12-15'), '2026-12-18');
  assert.equal(quickFollowUp('1w', '2026-12-15'), '2026-12-22');
  assert.equal(quickFollowUp('2w', '2026-12-30'), '2027-01-13');
  assert.equal(quickFollowUp('none', '2026-12-15'), null);
  // 2026-12-15 is a Tuesday; week Sat 12 Dec .. Fri 18 Dec
  assert.deepEqual(weekRange('2026-12-15'), { start: '2026-12-12', end: '2026-12-18' });
  assert.deepEqual(weekRange('2026-12-18'), { start: '2026-12-12', end: '2026-12-18' });
  assert.deepEqual(weekRange('2026-12-19'), { start: '2026-12-19', end: '2026-12-25' });
  assert.equal(relative('2026-12-13', '2026-12-15'), '2d overdue');
  assert.equal(relative(addDays('2026-12-15', 1), '2026-12-15'), 'Tomorrow');
});
