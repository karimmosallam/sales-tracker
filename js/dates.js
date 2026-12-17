// Date helpers. All dates are ISO strings "YYYY-MM-DD" in the device's local time.

const pad = (n) => String(n).padStart(2, '0');

export function iso(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function today() {
  return iso(new Date());
}

/** Parse "YYYY-MM-DD" as a local date at noon (avoids DST edge cases). */
export function parse(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(s, n) {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return iso(d);
}

export function daysBetween(a, b) {
  return Math.round((parse(b) - parse(a)) / 86400000);
}

/** Quick follow-up buttons: '3d' | '1w' | '2w' | 'none'. 'date' is handled by the form. */
export function quickFollowUp(code, from = today()) {
  switch (code) {
    case '3d': return addDays(from, 3);
    case '1w': return addDays(from, 7);
    case '2w': return addDays(from, 14);
    default: return null;
  }
}

/** Review week: Saturday .. Friday that contains `s` (Egypt work week ends Thursday, review on Friday). */
export function weekRange(s = today()) {
  const d = parse(s);
  const back = (d.getDay() + 1) % 7; // Sat=0 ... Fri=6
  const start = addDays(s, -back);
  return { start, end: addDays(start, 6) };
}

export function inRange(s, start, end) {
  return !!s && s >= start && s <= end;
}

/** Today's sentence from a text with one sentence per line: the same all day, the next one tomorrow, round and round. '' when empty. */
export function dailyLine(text, date = today()) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const n = daysBetween('2026-01-01', date) % lines.length;
  return lines[(n + lines.length) % lines.length];
}

export function yearOf(s) {
  return s ? Number(s.slice(0, 4)) : null;
}

/** "15 Dec" or "15 Dec 2025" when not this year. */
export function short(s) {
  if (!s) return '';
  const d = parse(s);
  const opts = { day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-GB', opts);
}

/** Relative label for a due date: "Today", "Tomorrow", "2d overdue", "in 5d". */
export function relative(s, now = today()) {
  if (!s) return '';
  const n = daysBetween(now, s);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n < 0) return `${-n}d overdue`;
  return `in ${n}d`;
}
