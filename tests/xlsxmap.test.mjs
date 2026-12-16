import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planImport, buildExport, toIsoDate } from '../js/xlsxmap.js';

const def = JSON.parse(readFileSync(new URL('../import/columns.json', import.meta.url)));
let n = 0;
const uuid = () => `id${++n}`;

test('dates from Excel in several shapes', () => {
  assert.equal(toIsoDate('2026-12-5'), '2026-12-05');
  assert.equal(toIsoDate('15/12/2026'), '2026-12-15');
  assert.equal(toIsoDate(46371), '2026-12-15'); // Excel serial
  assert.equal(toIsoDate('soon'), undefined);
});

test('import links rows by names, creates missing companies, groups quote revisions', () => {
  n = 0;
  const input = {
    Projects: [{ Name: 'Oncology Building', Area: 'New Cairo (Tagamoa)', Stage: 'Tender', Status: 'Open' }],
    Quotations: [
      { 'Quote No': 'MTA-0101', Rev: 0, Date: '2026-12-01', Value: '1,000,000', Currency: 'EGP', Project: 'Oncology Building', 'Sent to': 'Atrium', Status: 'Sent' },
      { 'Quote No': 'MTA-0101', Rev: 1, Date: '2026-12-10', Value: 1000000, 'Discount %': 5, Currency: 'EGP', Project: 'Oncology Building', 'Sent to': 'Atrium', Status: 'Negotiation' },
    ],
    POs: [{ 'PO No': 'PO-1', 'PO date': '2026-12-14', Client: 'Atrium', 'Quote No': 'MTA-0101', Value: 20000, Currency: 'USD', 'Rate to EGP': 50 }],
    Invoices: [{ 'Invoice No': 'INV-9', 'PO No': 'PO-1', 'Invoice date': '2026-12-15', Amount: 1000000, Currency: 'EGP' }],
  };
  const data = { areas: [{ id: 'a1', name: 'New Cairo (Tagamoa)' }] };
  const plan = planImport(input, def, { data, employerId: 'emp-a', uuid });
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.tables.projects[0].area_id, 'a1');
  assert.equal(plan.tables.projects[0].employer_id, 'emp-a');
  assert.equal(plan.tables.companies.length, 1); // Atrium auto-created once
  assert.equal(plan.tables.quotations.length, 1);
  assert.equal(plan.tables.quotations[0].status, 'negotiation'); // from the last revision row
  assert.equal(plan.tables.quotation_revisions.length, 2);
  assert.equal(plan.tables.quotation_revisions[1].discount_pct, 5);
  assert.equal(plan.tables.purchase_orders[0].quotation_id, plan.tables.quotations[0].id);
  assert.equal(plan.tables.invoices[0].po_id, plan.tables.purchase_orders[0].id);
  assert.equal(plan.tables.invoices[0].rate_to_egp, 1);
  assert.equal(plan.counts.Quotations.new, 1);
});

test('import reports bad values and missing rates, and updates existing rows by key', () => {
  n = 0;
  const data = { projects: [{ id: 'p-old', name: 'Tower A' }] };
  const plan = planImport({
    Projects: [{ Name: 'tower a', Stage: 'Somewhere' }, { Name: 'Tower B', Stage: 'PO' }],
    POs: [{ 'PO No': 'X', 'PO date': '2026-01-01', Value: 5, Currency: 'EUR' }],
    Invoices: [{ 'Invoice No': 'I', 'PO No': 'nope', 'Invoice date': '2026-01-01', Amount: 1 }],
  }, def, { data, employerId: null, uuid });
  assert.equal(plan.errors.length, 3);
  assert.match(plan.errors[0], /Projects row 2, Stage/);
  assert.match(plan.errors[1], /Rate to EGP is required/);
  assert.match(plan.errors[2], /"nope" not found/);
  const re = planImport({ Projects: [{ Name: 'tower a', Stage: 'Awarded' }] }, def, { data, employerId: null, uuid });
  assert.equal(re.tables.projects[0].id, 'p-old');
  assert.equal(re.counts.Projects.updated, 1);
});

test('export is the mirror of import', () => {
  n = 0;
  const data = {
    companies: [{ id: 'c', name: 'Atrium', type: 'Main contractor', scope: 'mine', updated_at: '2026-12-15T10:00:00Z' }],
    quotations: [{ id: 'q', quote_no: 'Q1', contractor_id: 'c', status: 'sent', employer_id: 'k', updated_at: '2026-12-01T00:00:00Z' }],
    quotation_revisions: [
      { id: 'r0', quotation_id: 'q', rev_no: 0, rev_date: '2026-12-01', gross_value: 100, discount_pct: 0, currency: 'EGP', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'r1', quotation_id: 'q', rev_no: 1, rev_date: '2026-12-14', gross_value: 100, discount_pct: 10, currency: 'EGP', updated_at: '2026-12-14T00:00:00Z' },
    ],
  };
  const sheets = buildExport(def, data, { from: '2026-12-12', to: '2026-12-18', employerId: 'k' });
  assert.equal(sheets.Companies.length, 2);
  assert.equal(sheets.Companies[1][1], 'Main contractor');
  assert.equal(sheets.Quotations.length, 3); // header + both revisions, because one changed this week
  // round trip
  const toObjects = (rows) => rows.slice(1).map((r) => Object.fromEntries(rows[0].map((h, i) => [h, r[i]])));
  const plan = planImport({ Companies: toObjects(sheets.Companies), Quotations: toObjects(sheets.Quotations) }, def, { data: {}, employerId: 'k', uuid });
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.tables.quotation_revisions.length, 2);
  assert.equal(plan.tables.quotations[0].contractor_id, plan.tables.companies[0].id);
});
