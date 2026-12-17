// Sales Tracker â€” scheduled push sender (Supabase Edge Function, Deno).
// STATUS: deployed with --no-verify-jwt. Uses npm:web-push@3 (works in Supabase Edge / Deno, sends to Apple web.push.apple.com).
//
// Secrets to set (Dashboard > Edge Functions > Secrets, or `supabase secrets set`):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:<his email>),
//   CRON_SECRET (random string, also used in cron.sql)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// Generate VAPID keys once on the PC:  npx web-push generate-vapid-keys
// The public key also goes into app/js/config.js (VAPID_PUBLIC_KEY).

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";

type Due = { kind: string; title: string; date: string };

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

if (!Deno.env.get("VAPID_PRIVATE_KEY") || !Deno.env.get("VAPID_PUBLIC_KEY") || !Deno.env.get("VAPID_SUBJECT")) console.error("Missing VAPID secrets");
webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "",
  Deno.env.get("VAPID_PUBLIC_KEY") ?? "",
  Deno.env.get("VAPID_PRIVATE_KEY") ?? "",
);

/** Local date "YYYY-MM-DD" and minutes since midnight in a time zone. */
function localNow(tz: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
    weekday: day,
  };
}
const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

/** Everything with a next date on or before today: open items, and on-hold items whose "check again" date came. */
async function dueItems(userId: string, today: string): Promise<Due[]> {
  const out: Due[] = [];
  const q = await db.from("quotations").select("quote_no, follow_up_date, status")
    .eq("user_id", userId).is("deleted_at", null).lte("follow_up_date", today)
    .in("status", ["draft", "sent", "negotiation", "on_hold"]);
  if (q.error) console.error("quotations query failed", q.error.message);
  for (const r of q.data ?? []) {
    out.push({ kind: "Quote", title: r.status === "on_hold" ? `Check again: quote ${r.quote_no}` : `Quote ${r.quote_no}`, date: r.follow_up_date });
  }
  const p = await db.from("projects").select("name, next_step, next_step_date, status")
    .eq("user_id", userId).is("deleted_at", null).lte("next_step_date", today).in("status", ["open", "on_hold"]);
  if (p.error) console.error("projects query failed", p.error.message);
  for (const r of p.data ?? []) {
    const title = r.status === "on_hold" ? `Check again: ${r.name}` : r.next_step ? `${r.name}: ${r.next_step}` : r.name;
    out.push({ kind: "Project", title, date: r.next_step_date });
  }
  const a = await db.from("activities").select("next_step, next_step_date")
    .eq("user_id", userId).is("deleted_at", null).eq("done", false).lte("next_step_date", today);
  if (a.error) console.error("activities query failed", a.error.message);
  for (const r of a.data ?? []) out.push({ kind: "Follow-up", title: r.next_step ?? "Follow-up", date: r.next_step_date });
  return out.sort((x, y) => x.date.localeCompare(y.date));
}

/** Insert into push_log; returns false if already sent today (unique key). */
async function claim(userId: string, kind: string, date: string) {
  const { error } = await db.from("push_log").insert({ user_id: userId, kind, sent_on: date });
  if (error && error.code !== "23505") console.error("push_log claim failed", error.message); // 23505 = already sent
  return !error;
}

/** Undo a claim when nothing reached any device, so the next run (15 min later) tries again. */
async function release(userId: string, kind: string, date: string) {
  const { error } = await db.from("push_log").delete().eq("user_id", userId).eq("kind", kind).eq("sent_on", date);
  if (error) console.error("push_log release failed", error.message);
}

/** Sends to every device of the user. Returns how many devices accepted it. */
async function sendToUser(userId: string, payload: Record<string, unknown>, r: Record<string, unknown> = {}): Promise<number> {
  const { data: subs, error } = await db.from("push_subscriptions").select("*")
    .eq("user_id", userId).is("deleted_at", null);
  if (error) console.error("push_subscriptions query failed", error.message);
  let ok = 0;
  r.devices = (subs ?? []).length;
  if (error) r.subError = error.message;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 86400, urgency: "normal" },
      );
      ok++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      console.error("push send failed", code, (e as Error).message);
      r.sendError = `${code ?? ""} ${(e as Error).message}`.slice(0, 200);
      // 404/410 = subscription gone (app removed or permission revoked): soft delete it.
      if (code === 404 || code === 410) {
        await db.from("push_subscriptions").update({ deleted_at: new Date().toISOString() }).eq("id", s.id);
      }
    }
  }
  return ok;
}

// Deploy with:  supabase functions deploy send-reminders --no-verify-jwt
// (CRON_SECRET is not a Supabase JWT, so the platform's JWT check must be off; this secret check replaces it.)
Deno.serve(async (req) => {
  if (!Deno.env.get("CRON_SECRET") || req.headers.get("Authorization") !== `Bearer ${Deno.env.get("CRON_SECRET")}`) {
    return new Response("unauthorized", { status: 401 });
  }
  const { data: users, error } = await db.from("settings").select("*");
  if (error) console.error("settings query failed", error.message);
  if (error) return Response.json({ ok: false, settingsError: error.message }, { status: 500 });
  if (!users?.length) console.error("settings: no rows");
  let sent = 0;
  const report: Record<string, unknown>[] = []; // shown in the response (protected by CRON_SECRET) to see why nothing was sent
  for (const s of users ?? []) {
    const now = localNow(s.timezone ?? "Africa/Cairo");
    const r: Record<string, unknown> = { tz: s.timezone, localDate: now.date, localMinutes: now.minutes, morningTime: s.morning_time, weekday: now.weekday };
    report.push(r);

    // Morning summary: first run at or after morning_time, once per day.
    // The day is claimed only when there is something to send, so adding a follow-up later today still works.
    if (now.minutes < toMin(s.morning_time)) r.morning = "too early";
    else {
      const items = await dueItems(s.user_id, now.date);
      r.dueItems = items.length;
      if (!items.length) r.morning = "nothing due";
      else if (!await claim(s.user_id, "morning", now.date)) r.morning = "already sent today";
      else {
        const overdue = items.filter((i) => i.date < now.date).length;
        const title = `${items.length} follow-up${items.length > 1 ? "s" : ""} today` + (overdue ? `, ${overdue} overdue` : "");
        const body = items.slice(0, 3).map((i) => i.title).join(" · ");
        const n = await sendToUser(s.user_id, { title, body, url: "./#/home" }, r);
        if (n) { sent++; r.morning = "sent to " + n; }
        else { await release(s.user_id, "morning", now.date); r.morning = "send failed, will retry"; }
      }
    }

    // Friday review (or the day set in settings).
    if (now.weekday === s.review_day && now.minutes >= toMin(s.review_time) &&
        await claim(s.user_id, "review", now.date)) {
      if (await sendToUser(s.user_id, { title: "Weekly review", body: "See what moved and what is stuck this week.", url: "./#/review" }, r)) sent++;
      else await release(s.user_id, "review", now.date);
    }
  }
  return Response.json({ ok: true, sent, users: users?.length ?? 0, report });
});
