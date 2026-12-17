// Sales Tracker - reminder logic (no Deno or network code here, so the tests in app/tests can run it with Node).
// index.ts wires it to Supabase and web-push.
//
// Rules:
// - If any read fails (settings, quotes, projects, activities, push devices), put the error in the report
//   and send nothing for that user, so the next run (15 minutes later) tries again.
// - The Weekly review is held back too when the follow-up reads fail.
// - Order per push: read devices, insert today's push_log row (the claim), send, delete the row if every send failed.
//   If the insert fails nothing is sent. A unique violation (23505) means "already sent today".

// deno-lint-ignore-file no-explicit-any
export type Report = Record<string, unknown>;
export type Deps = {
  db: any; // supabase-js client (service role)
  push: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, body: string, opts: Record<string, unknown>) => Promise<unknown>;
  now?: () => Date;
  log?: (...a: unknown[]) => void;
};
type Due = { kind: string; title: string; date: string };

/** Local date "YYYY-MM-DD", minutes since midnight and weekday (0=Sun) in a time zone. */
export function localNow(tz: string, at: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")),
  };
}
const toMin = (t: string) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };

/** Everything with a next date on or before today. Any failed read is returned in errors (nothing may be sent then). */
async function dueItems(db: any, userId: string, today: string): Promise<{ items: Due[]; errors: string[] }> {
  const items: Due[] = [];
  const errors: string[] = [];
  const q = await db.from("quotations").select("quote_no, follow_up_date, status")
    .eq("user_id", userId).is("deleted_at", null).lte("follow_up_date", today)
    .in("status", ["draft", "sent", "negotiation", "on_hold"]);
  if (q.error) errors.push(`quotations: ${q.error.message}`);
  else for (const r of q.data ?? []) {
    items.push({ kind: "Quote", title: r.status === "on_hold" ? `Check again: quote ${r.quote_no}` : `Quote ${r.quote_no}`, date: r.follow_up_date });
  }
  const p = await db.from("projects").select("name, next_step, next_step_date, status")
    .eq("user_id", userId).is("deleted_at", null).lte("next_step_date", today).in("status", ["open", "on_hold"]);
  if (p.error) errors.push(`projects: ${p.error.message}`);
  else for (const r of p.data ?? []) {
    const title = r.status === "on_hold" ? `Check again: ${r.name}` : r.next_step ? `${r.name}: ${r.next_step}` : r.name;
    items.push({ kind: "Project", title, date: r.next_step_date });
  }
  const a = await db.from("activities").select("next_step, next_step_date")
    .eq("user_id", userId).is("deleted_at", null).eq("done", false).lte("next_step_date", today);
  if (a.error) errors.push(`activities: ${a.error.message}`);
  else for (const r of a.data ?? []) items.push({ kind: "Follow-up", title: r.next_step ?? "Follow-up", date: r.next_step_date });
  return { items: items.sort((x, y) => x.date.localeCompare(y.date)), errors };
}

/**
 * Sends one kind of push (morning / review) at most once a day.
 * Order: read devices -> insert today's push_log row (the claim) -> send -> delete the row if every send failed.
 * push_log has a unique key (user_id, kind, sent_on), so when two runs start at the same moment only one insert wins.
 */
async function sendOncePerDay(deps: Deps, userId: string, kind: string, date: string, payload: Record<string, unknown>, r: Report): Promise<{ status: string; sent: boolean }> {
  const { db, push, log = console.error } = deps;

  const { data: subs, error } = await db.from("push_subscriptions").select("*").eq("user_id", userId).is("deleted_at", null);
  if (error) { r.subError = error.message; return { status: "devices read failed, nothing sent, will retry", sent: false }; }
  r.devices = (subs ?? []).length;
  if (!subs?.length) return { status: "no devices, will retry", sent: false };

  // Claim the day. 23505 = unique violation = push_log really has today's row.
  const ins = await db.from("push_log").insert({ user_id: userId, kind, sent_on: date });
  if (ins.error) {
    if (ins.error.code === "23505") return { status: "already sent today", sent: false };
    r.pushLogError = ins.error.message;
    return { status: "push_log write failed, nothing sent, will retry", sent: false };
  }

  let ok = 0;
  for (const s of subs) {
    try {
      await push({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 86400, urgency: "normal" });
      ok++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      log("push send failed", code, (e as Error).message);
      r.sendError = `${code ?? ""} ${(e as Error).message}`.slice(0, 200);
      // 404/410 = subscription gone (app removed or permission revoked): soft delete it.
      if (code === 404 || code === 410) {
        await db.from("push_subscriptions").update({ deleted_at: new Date().toISOString() }).eq("id", s.id);
      }
    }
  }
  if (!ok) {
    // Nothing reached any device: give the day back so the next run tries again.
    const del = await db.from("push_log").delete().eq("user_id", userId).eq("kind", kind).eq("sent_on", date);
    if (del.error) r.releaseError = del.error.message;
    return { status: "send failed, will retry", sent: false };
  }
  return { status: `sent to ${ok}`, sent: true };
}

export async function runReminders(deps: Deps): Promise<{ ok: boolean; sent: number; users: number; report: Report[]; settingsError?: string }> {
  const { db, now = () => new Date(), log = console.error } = deps;
  const { data: users, error } = await db.from("settings").select("*");
  if (error) {
    log("settings query failed", error.message);
    return { ok: false, sent: 0, users: 0, report: [{ error: `settings: ${error.message}` }], settingsError: error.message };
  }
  let sent = 0;
  const report: Report[] = []; // shown in the response (protected by CRON_SECRET) to see why nothing was sent
  for (const s of users ?? []) {
    const t = localNow(s.timezone ?? "Africa/Cairo", now());
    const r: Report = { tz: s.timezone, localDate: t.date, localMinutes: t.minutes, morningTime: s.morning_time, weekday: t.weekday };
    report.push(r);

    const morningDue = t.minutes >= toMin(s.morning_time);
    const reviewDue = t.weekday === s.review_day && t.minutes >= toMin(s.review_time);
    if (!morningDue) r.morning = "too early";
    if (!morningDue && !reviewDue) continue;

    // One read of the follow-ups serves both pushes. If it fails, neither is sent.
    const { items, errors } = await dueItems(db, s.user_id, t.date);
    r.dueItems = items.length;
    if (errors.length) {
      r.error = errors.join("; ");
      log("read failed", r.error);
      if (morningDue) r.morning = "read failed, nothing sent, will retry";
      if (reviewDue) r.review = "read failed, nothing sent, will retry";
      continue;
    }

    // Morning summary: first run at or after morning_time, once per day, only when something is due.
    if (morningDue) {
      if (!items.length) r.morning = "nothing due";
      else {
        const overdue = items.filter((i) => i.date < t.date).length;
        const title = `${items.length} follow-up${items.length > 1 ? "s" : ""} today` + (overdue ? `, ${overdue} overdue` : "");
        const body = items.slice(0, 3).map((i) => i.title).join(" - ");
        const res = await sendOncePerDay(deps, s.user_id, "morning", t.date, { title, body, url: "./#/home" }, r);
        r.morning = res.status;
        if (res.sent) sent++;
      }
    }

    // Weekly review (the day set in settings).
    if (reviewDue) {
      const res = await sendOncePerDay(deps, s.user_id, "review", t.date,
        { title: "Weekly review", body: "See what moved and what is stuck this week.", url: "./#/review" }, r);
      r.review = res.status;
      if (res.sent) sent++;
    }
  }
  return { ok: true, sent, users: users?.length ?? 0, report };
}
