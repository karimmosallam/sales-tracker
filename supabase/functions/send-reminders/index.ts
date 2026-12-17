// Sales Tracker - scheduled push sender (Supabase Edge Function, Deno).
// Deployed with --no-verify-jwt. Uses npm:web-push@3 (works in Supabase Edge / Deno, sends to Apple web.push.apple.com).
// The logic lives in core.ts (tested with Node); this file only connects it to Supabase and web-push.
//
// Secrets to set (Dashboard > Edge Functions > Secrets, or `supabase secrets set`):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:<his email>),
//   CRON_SECRET (random string, also used in cron.sql)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// The public key also goes into app/js/config.js (VAPID_PUBLIC_KEY).

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";
import { runReminders } from "./core.ts";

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

// Deploy with:  supabase functions deploy send-reminders --no-verify-jwt
// (CRON_SECRET is not a Supabase JWT, so the platform's JWT check must be off; this secret check replaces it.)
Deno.serve(async (req) => {
  if (!Deno.env.get("CRON_SECRET") || req.headers.get("Authorization") !== `Bearer ${Deno.env.get("CRON_SECRET")}`) {
    return new Response("unauthorized", { status: 401 });
  }
  const res = await runReminders({ db, push: (sub, body, opts) => webpush.sendNotification(sub, body, opts) });
  return Response.json(res, { status: res.ok ? 200 : 500 });
});
