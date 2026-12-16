// Fixed picklists. Values are stored in the database; labels are shown in the UI.
// Keep values in sync with supabase/schema.sql check constraints.

export const CURRENCIES = ['EGP', 'USD', 'EUR'];
export const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }));

export const STAGES = [
  { value: 'design_spec', label: 'Design/Spec' },
  { value: 'tender', label: 'Tender' },
  { value: 'awarded', label: 'Awarded' },
  { value: 'approval', label: 'Approval with contractor' },
  { value: 'po', label: 'PO' },
];

export const PROJECT_STATUS = [
  { value: 'open', label: 'Open' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'lost', label: 'Lost' },
  { value: 'won', label: 'Won' },
];

export const QUOTE_STATUS = [
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Sent' },
  { value: 'negotiation', label: 'Negotiation' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
  { value: 'on_hold', label: 'On hold' },
];
export const OPEN_QUOTE = ['draft', 'sent', 'negotiation'];

export const LOST_REASONS = ['Price', 'Competitor', 'Delivery time', 'Spec changed', 'Project cancelled', 'Other']
  .map((v) => ({ value: v, label: v }));

export const PARTY_ROLES = [
  { value: 'owner', label: 'Owner' },
  { value: 'consultant', label: 'Consultant' },
  { value: 'main_contractor', label: 'Main contractor' },
  { value: 'mep_contractor', label: 'MEP contractor' },
  { value: 'other', label: 'Other' },
];
export const BID_STATUS = [
  { value: 'bidding', label: 'Bidding' },
  { value: 'awarded', label: 'Awarded' },
  { value: 'lost', label: 'Lost' },
];
export const APPROVAL_STATUS = [
  { value: 'not_submitted', label: 'Not submitted' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'approved', label: 'Approved' },
  { value: 'approved_comments', label: 'Approved with comments' },
  { value: 'rejected', label: 'Rejected' },
];

export const ACTIVITY_TYPES = [
  { value: 'visit', label: 'Visit' },
  { value: 'call', label: 'Call' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'site_visit', label: 'Site visit' },
  { value: 'presentation', label: 'Presentation' },
];

export const COMPANY_TYPES = ['Consultant', 'Main contractor', 'MEP contractor', 'Owner', 'Distributor', 'Manufacturer', 'Other']
  .map((v) => ({ value: v, label: v }));

export const SCOPES = [
  { value: 'mine', label: 'My client' },
  { value: 'company', label: 'Company client' },
];

export const SUPPLY_TYPES = [
  { value: 'stock', label: 'From stock' },
  { value: 'import', label: 'Import' },
];

export const FOLLOW_UPS = [
  { value: '3d', label: '3d' },
  { value: '1w', label: '1w' },
  { value: '2w', label: '2w' },
  { value: 'date', label: 'Date' },
  { value: 'none', label: 'None' },
];

/** Label for a stored value, or the value itself. */
export function label(list, value) {
  const hit = list.find((o) => o.value === value);
  return hit ? hit.label : (value ?? '');
}

/** Value for a label (case-insensitive) — used by Excel import. */
export function valueOf(list, text) {
  if (text == null || text === '') return null;
  const t = String(text).trim().toLowerCase();
  const hit = list.find((o) => o.label.toLowerCase() === t || o.value.toLowerCase() === t);
  return hit ? hit.value : undefined;
}
