// Money and target math. Pure functions only (no DOM, no network) so they can be unit-tested.
// Rules are defined in spec/SPEC.md section 3.

const alive = (r) => !r.deleted_at;
const round2 = (n) => Math.round(n * 100) / 100;

// CURRENCY RULE (final, 15 Dec 2026): every PO, invoice and collection stores its own
// currency, amount and the exchange rate on its own date (rate_to_egp). Its EGP value is
// locked forever: a new rate later never changes an old record.

/** Locked EGP value of a record with { amount|value, currency, rate_to_egp }. */
export function egp(row) {
  const amt = Number(row.amount ?? row.value) || 0;
  if (row.currency === 'EGP' || !row.currency) return round2(amt);
  return round2(amt * (Number(row.rate_to_egp) || 0));
}
export const poEgp = (po) => egp(po);
export const actualEgp = (row) => egp(row);

/** Totals per currency for things that have no rate (quotes, project estimates). */
export function perCurrency(items) {
  const out = {};
  for (const { amount, currency } of items) {
    const c = currency || 'EGP';
    out[c] = round2((out[c] || 0) + (Number(amount) || 0));
  }
  return out;
}

export function pct(part, whole) {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10; // one decimal
}

/** Latest revision of a quotation (highest rev_no). */
export function latestRevision(quotationId, revisions) {
  let best = null;
  for (const r of revisions) {
    if (!alive(r) || r.quotation_id !== quotationId) continue;
    if (!best || Number(r.rev_no) > Number(best.rev_no)) best = r;
  }
  return best;
}

export function netValue(rev) {
  if (!rev) return 0;
  if (rev.net_value != null) return Number(rev.net_value);
  return round2(Number(rev.gross_value) * (1 - (Number(rev.discount_pct) || 0) / 100));
}

/** Index helper: Map id -> row. */
export function byId(rows) {
  return new Map(rows.filter(alive).map((r) => [r.id, r]));
}

/** POs (alive) that belong to an employer, or all when employerId is null. */
function posFor(pos, employerId) {
  return pos.filter((p) => alive(p) && (!employerId || p.employer_id === employerId));
}

/**
 * Dashboard numbers for one year.
 * data = { pos, invoices, collections, targets }, settings, year, employerId (null = all)
 */
export function dashboard(data, settings, year, employerId = null) {
  const ys = String(year);
  const pos = posFor(data.pos, employerId);
  const poIds = new Set(pos.map((p) => p.id));
  const invoices = data.invoices.filter((i) => alive(i) && poIds.has(i.po_id));
  const invIds = new Set(invoices.map((i) => i.id));
  const collections = data.collections.filter((c) => alive(c) && invIds.has(c.invoice_id));

  const poYear = pos.filter((p) => p.po_date?.startsWith(ys));
  const invYear = invoices.filter((i) => i.invoice_date?.startsWith(ys));
  const colYear = collections.filter((c) => c.collected_date?.startsWith(ys));

  const target = data.targets
    .filter((t) => alive(t) && Number(t.year) === Number(year) && (!employerId || t.employer_id === employerId))
    .reduce((s, t) => s + Number(t.amount), 0);

  const po = round2(poYear.reduce((s, p) => s + poEgp(p), 0));
  const invoiced = round2(invYear.reduce((s, i) => s + actualEgp(i), 0));
  const collected = round2(colYear.reduce((s, c) => s + actualEgp(c), 0));
  const achieved = { po, invoiced, collected }[settings.target_basis || 'invoiced'];

  return {
    target,
    po: { egp: po, pct: pct(po, target), count: poYear.length },
    invoiced: { egp: invoiced, pct: pct(invoiced, target), count: invYear.length },
    collected: { egp: collected, pct: pct(collected, target), count: colYear.length },
    achieved: { egp: achieved, pct: pct(achieved, target) },
    remaining: round2(Math.max(0, target - achieved)),
  };
}

/** EGP still to invoice on a PO. 0 when invoicing_closed. */
export function notInvoiced(po, invoices) {
  if (po.invoicing_closed) return 0;
  const done = invoices.filter((i) => alive(i) && i.po_id === po.id).reduce((s, i) => s + actualEgp(i), 0);
  return round2(Math.max(0, poEgp(po) - done));
}

/** EGP still to collect on an invoice. 0 when collection_closed. */
export function outstanding(inv, collections) {
  if (inv.collection_closed) return 0;
  const got = collections.filter((c) => alive(c) && c.invoice_id === inv.id).reduce((s, c) => s + actualEgp(c), 0);
  return round2(Math.max(0, actualEgp(inv) - got));
}

/** Overdue buckets of outstanding invoices by days past due_date. */
export function overdueBuckets(invoices, collections, todayIso) {
  const b = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0 };
  const t = Date.parse(todayIso);
  for (const inv of invoices) {
    if (!alive(inv)) continue;
    const left = outstanding(inv, collections);
    if (!left) continue;
    const late = inv.due_date ? Math.floor((t - Date.parse(inv.due_date)) / 86400000) : 0;
    if (late <= 0) b.current += left;
    else if (late <= 30) b.d1_30 += left;
    else if (late <= 60) b.d31_60 += left;
    else if (late <= 90) b.d61_90 += left;
    else b.d90p += left;
  }
  for (const k of Object.keys(b)) b[k] = round2(b[k]);
  return b;
}

/** Short money text: 1,250,000 -> "1.25M", 85,000 -> "85K". */
export function compact(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M`;
  if (a >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(Math.round(n));
}

/** Full money text: "1,250,000 EGP". */
export function full(n, currency = 'EGP') {
  return `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency}`;
}
