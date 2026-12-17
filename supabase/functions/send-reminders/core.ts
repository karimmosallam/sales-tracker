// Sales Tracker - reminder logic (no Deno or network code here, so the tests in app/tests can run it with Node).
// index.ts wires it to Supabase and web-push.
//
// Rules:
// - If any read fails (settings, quotes, projects, activities, push devices), put the error in the report,
//   send nothing for that user and write nothing to push_log, so the next run (15 minutes later) tries again.
// - "already sent today" is reported only when push_log really has today's row (unique violation 23505).
//   Any other push_log error goes in the report and nothing is sent.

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

/** Insert today's push_log row: "claimed", "already" (row exists, unique violation 23505) or "error". */
async function claim(db: any, userId: string, kind: string, date: string, r: Report): Promise<"claimed" | "already" | "error"> {
  const { error } = await db.from("push_log").insert({ user_id: userId, kind, sent_on: date });
  if (!error) return "claimed";
  if (error.code === "23505") return "already";
  r.pushLogError = error.message;
  return "error";
}

/** Undo a claim when nothing reached any device, so the next run tries again. */
async function release(db: any, userId: string, kind: string, date: string, r: Report) {
  const { error } = await db.from("push_log").delete().eq("user_id", userId).eq("kind", kind).eq("sent_on", date);
  if (error) r.releaseError = error.message;
}

/** Sends to every device of the user. Returns how many devices accepted it. */
async function sendToUser(deps: Deps, userId: string, payload: Record<string, unknown>, r: Report): Promise<number> {
  const { db, push, log = console.error } = deps;
  const { data: subs, error } = await db.from("push_subscriptions").select("*").eq("user_id", userId).is("deleted_at", null);
  if (error) { r.subError = error.message; return 0; }
  r.devices = (subs ?? []).length;
  let ok = 0;
  for (const s of subs ?? []) {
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
  return ok;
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

    // Morning summary: first run at or after morning_time, once per day.
    // The day is claimed only when there is something to send, so adding a follow-up later today still works.
    if (t.minutes < toMin(s.morning_time)) r.morning = "too early";
    else {
      const { items, errors } = await dueItems(db, s.user_id, t.date);
      r.dueItems = items.length;
      if (errors.length) {
        r.error = errors.join("; ");
        r.morning = "read failed, nothing sent, will retry";
        log("read failed", r.error);
      } else if (!items.length) r.morning = "nothing due";
      else {
        const c = await claim(db, s.user_id, "morning", t.date, r);
        if (c === "already") r.morning = "already sent today";
        else if (c === "error") r.morning = "push_log error, nothing sent, will retry";
        else {
          const overdue = items.filter((i) => i.date < t.date).length;
          const title = `${items.length} follow-up${items.length > 1 ? "s" : ""} today` + (overdue ? `, ${overdue} overdue` : "");
          const body = items.slice(0, 3).map((i) => i.title).join(" - ");
          const n = await sendToUser(deps, s.user_id, { title, body, url: "./#/home" }, r);
          if (n) { sent++; r.morning = "sent to " + n; }
          else { await release(db, s.user_id, "morning", t.date, r); r.morning = "send failed, will retry"; }
        }
      }
    }

    // Weekly review (the day set in settings).
    if (t.weekday === s.review_day && t.minutes >= toMin(s.review_time)) {
      const c = await claim(db, s.user_id, "review", t.date, r);
      if (c === "already") r.review = "already sent today";
      else if (c === "error") r.review = "push_log error, nothing sent, will retry";
      else if (await sendToUser(deps, s.user_id, { title: "Weekly review", body: "See what moved and what is stuck this week.", url: "./#/review" }, r)) { sent++; r.review = "sent"; }
      else { await release(db, s.user_id, "review", t.date, r); r.review = "send failed, will retry"; }
    }
  }
  return { ok: true, sent, users: users?.length ?? 0, report };
}
