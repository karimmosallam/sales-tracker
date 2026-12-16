// Field definitions for every editable table. forms.js turns these into forms,
// excel.js uses the same keys. Keep "required" short: fast entry beats complete data.

import * as L from './lists.js';
import { store } from './store.js';

const money = (amountKey = 'amount', { rate = true } = {}) => [
  { key: amountKey, label: 'Amount', type: 'number', required: true },
  { key: 'currency', label: 'Currency', type: 'select', options: L.CURRENCY_OPTIONS, default: 'EGP' },
  ...(rate ? [{ key: 'rate_to_egp', label: 'Rate on this date (1 unit = ? EGP)', type: 'rate', showIf: (v) => v.currency && v.currency !== 'EGP', required: true }] : []),
];
const drive = { key: 'drive_url', label: 'Google Drive link', type: 'url' };
const notes = { key: 'notes', label: 'Notes', type: 'textarea' };

export const FIELDS = {
  employers: [
    { key: 'name', label: 'Employer name', type: 'text', required: true },
    { key: 'start_date', label: 'Start date', type: 'date' },
    { key: 'end_date', label: 'End date', type: 'date' },
  ],
  targets: [
    { key: 'employer_id', label: 'Employer', type: 'ref', table: 'employers', required: true },
    { key: 'year', label: 'Year', type: 'number', required: true },
    { key: 'amount', label: 'Target (EGP)', type: 'number', required: true },
  ],
  areas: [
    { key: 'name', label: 'Area', type: 'text', required: true },
    { key: 'region', label: 'Region', type: 'text', default: 'Other' },
  ],
  product_lines: [
    { key: 'name', label: 'Product line', type: 'text', required: true },
    { key: 'brand', label: 'Brand', type: 'text' },
  ],
  companies: [
    { key: 'name', label: 'Company', type: 'text', required: true },
    { key: 'type', label: 'Type', type: 'select', options: L.COMPANY_TYPES, default: 'Other' },
    { key: 'area_id', label: 'Area', type: 'ref', table: 'areas' },
    { key: 'scope', label: 'Client of', type: 'select', options: L.SCOPES, default: 'mine' },
    notes, drive,
  ],
  people: [
    { key: 'name', label: 'Name', type: 'text', required: true },
    { key: 'company_id', label: 'Company', type: 'ref', table: 'companies', create: true },
    { key: 'title', label: 'Job title', type: 'text' },
    { key: 'mobile', label: 'Mobile', type: 'tel' },
    { key: 'whatsapp', label: 'WhatsApp', type: 'tel' },
    { key: 'email', label: 'Email', type: 'email' },
    // Business card photo: postponed (decision 15 Dec). Column card_photo_path stays in the database.
    // To bring it back: { key: 'card_photo_path', label: 'Business card photo', type: 'photo' },
    notes,
  ],
  competitors: [
    { key: 'name', label: 'Competitor / supplier', type: 'text', required: true },
    { key: 'brands', label: 'Brands', type: 'text' },
    { key: 'origin', label: 'Origin', type: 'text' },
    { key: 'product_lines', label: 'Product lines', type: 'text' },
    notes,
  ],
  competitor_prices: [
    { key: 'competitor_id', label: 'Competitor', type: 'ref', table: 'competitors', create: true, required: true },
    { key: 'item', label: 'Item', type: 'text', required: true },
    { key: 'product_line_id', label: 'Product line', type: 'ref', table: 'product_lines', create: true },
    { key: 'brand', label: 'Brand', type: 'text' },
    { key: 'origin', label: 'Origin', type: 'text' },
    { key: 'price', label: 'Price', type: 'number' },
    { key: 'currency', label: 'Currency', type: 'select', options: L.CURRENCY_OPTIONS, default: 'EGP' },
    { key: 'unit', label: 'Unit', type: 'text' },
    { key: 'seen_date', label: 'Date seen', type: 'date', default: 'today' },
    { key: 'source', label: 'Source', type: 'text' },
    { key: 'project_id', label: 'Project', type: 'ref', table: 'projects' },
    { key: 'quotation_id', label: 'Quote', type: 'ref', table: 'quotations' },
    { key: 'note', label: 'Note', type: 'textarea' },
  ],
  projects: [
    { key: 'name', label: 'Project', type: 'text', required: true },
    { key: 'area_id', label: 'Area', type: 'ref', table: 'areas', create: true },
    { key: 'stage', label: 'Stage', type: 'select', options: L.STAGES, default: 'design_spec' },
    { key: 'est_value', label: 'Estimated value', type: 'number' },
    { key: 'est_currency', label: 'Currency', type: 'select', options: L.CURRENCY_OPTIONS, default: 'EGP' },
    { key: 'tender_date', label: 'Tender date', type: 'date' },
    { key: 'next_step', label: 'Next step', type: 'text' },
    { key: 'next_step_date', label: 'Next step date', type: 'followup' },
    { key: 'location_note', label: 'Location note', type: 'text' },
    notes, drive,
  ],
  project_parties: [
    { key: 'company_id', label: 'Company', type: 'ref', table: 'companies', create: true, required: true },
    { key: 'role', label: 'Role', type: 'select', options: L.PARTY_ROLES, default: 'main_contractor' },
    { key: 'bid_status', label: 'Bid status', type: 'select', options: [{ value: '', label: '—' }, ...L.BID_STATUS], showIf: (v) => v.role !== 'consultant' && v.role !== 'owner' },
    { key: 'approval_status', label: 'Approval', type: 'select', options: [{ value: '', label: '—' }, ...L.APPROVAL_STATUS] },
    { key: 'notes', label: 'Notes', type: 'text' },
  ],
  quotations: [
    { key: 'quote_no', label: 'Quote No', type: 'text', required: true },
    { key: 'project_id', label: 'Project', type: 'ref', table: 'projects' },
    { key: 'contractor_id', label: 'Sent to (company)', type: 'ref', table: 'companies', create: true },
    { key: 'product_line_id', label: 'Product line', type: 'ref', table: 'product_lines', create: true, more: true },
    { key: 'status', label: 'Status', type: 'select', options: L.QUOTE_STATUS, default: 'sent', more: true },
    { key: 'follow_up_date', label: 'Follow up', type: 'followup' },
    { key: 'lost_reason', label: 'Lost reason', type: 'select', options: [{ value: '', label: '—' }, ...L.LOST_REASONS], showIf: (v) => v.status === 'lost', more: true },
    { key: 'lost_to_competitor_id', label: 'Lost to', type: 'ref', table: 'competitors', create: true, showIf: (v) => v.status === 'lost', more: true },
    { ...notes, more: true }, { ...drive, more: true },
  ],
  quotation_revisions: [
    { key: 'rev_no', label: 'Revision', type: 'number', default: 0 },
    { key: 'rev_date', label: 'Date', type: 'date', default: 'today' },
    { key: 'gross_value', label: 'Value before discount', type: 'number', required: true },
    { key: 'discount_pct', label: 'Discount %', type: 'number', default: 0 },
    { key: 'currency', label: 'Currency', type: 'select', options: L.CURRENCY_OPTIONS, default: 'EGP' },
    { key: 'valid_until', label: 'Valid until', type: 'date', more: true },
    { key: 'note', label: 'Note', type: 'text' },
  ],
  purchase_orders: [
    { key: 'po_no', label: 'PO No', type: 'text', required: true },
    { key: 'po_date', label: 'PO date', type: 'date', default: 'today', required: true },
    { key: 'client_id', label: 'Client', type: 'ref', table: 'companies', create: true },
    { key: 'project_id', label: 'Project', type: 'ref', table: 'projects' },
    ...money('value'),
    { key: 'down_payment_amount', label: 'Down payment (if any)', type: 'number' },
    { key: 'down_payment_received_date', label: 'Down payment received', type: 'date' },
    { key: 'supply_type', label: 'Supply', type: 'select', options: [{ value: '', label: '—' }, ...L.SUPPLY_TYPES] },
    { key: 'delivered_date', label: 'Delivered on', type: 'date' },
    { key: 'invoicing_closed', label: 'Fully invoiced (ignore small rate differences)', type: 'check' },
    notes, drive,
  ],
  invoices: [
    { key: 'invoice_no', label: 'Invoice No', type: 'text', required: true },
    { key: 'invoice_date', label: 'Invoice date', type: 'date', default: 'today', required: true },
    ...money('amount'),
    { key: 'due_date', label: 'Due date', type: 'date' },
    { key: 'collection_closed', label: 'Fully collected (ignore small rate differences)', type: 'check' },
    notes, drive,
  ],
  collections: [
    { key: 'collected_date', label: 'Date received', type: 'date', default: 'today', required: true },
    ...money('amount'),
    { key: 'note', label: 'Note', type: 'text' },
  ],
  // Most-used form: type, company, note, next step on top; the rest under "More".
  activities: [
    { key: 'type', label: 'Type', type: 'chips', options: L.ACTIVITY_TYPES, default: 'call' },
    { key: 'activity_date', label: 'Date', type: 'date', default: 'today', more: true },
    { key: 'company_id', label: 'Company', type: 'ref', table: 'companies', create: true },
    { key: 'person_id', label: 'Person', type: 'ref', table: 'people', create: true, more: true },
    { key: 'project_id', label: 'Project', type: 'ref', table: 'projects', more: true },
    { key: 'quotation_id', label: 'Quote', type: 'ref', table: 'quotations', more: true },
    { key: 'note', label: 'Note (dictation works)', type: 'textarea' },
    { key: 'next_step', label: 'Next step', type: 'text' },
    { key: 'next_step_date', label: 'Next step date', type: 'followup' },
  ],
};

/** Display name of a row. */
export function labelOf(table, row) {
  if (!row) return '';
  switch (table) {
    case 'quotations': return row.quote_no;
    case 'purchase_orders': return row.po_no;
    case 'invoices': return row.invoice_no;
    case 'quotation_revisions': return `Rev ${row.rev_no}`;
    case 'competitor_prices': return row.item;
    case 'activities': return `${L.label(L.ACTIVITY_TYPES, row.type)} ${row.activity_date}`;
    case 'targets': return `${row.year}`;
    default: return row.name ?? '';
  }
}

export function nameOf(table, id) {
  return labelOf(table, store.get(table, id));
}

/** Minimal row created on the fly when a typed name is new (ref fields with create: true).
 *  values = the rest of the form, so a new person is linked to the company picked in the same form. */
export function newRowFor(table, text, values = {}) {
  switch (table) {
    case 'companies': return { name: text, type: 'Other', scope: 'mine' };
    case 'areas': return { name: text, region: 'Other' };
    case 'people': return { name: text, company_id: typeof values.company_id === 'string' ? values.company_id : null };
    default: return { name: text };
  }
}
