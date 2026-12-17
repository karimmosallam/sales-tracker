-- Sales Tracker — schedule the push function every 15 minutes.
-- Run AFTER deploying the Edge Function send-reminders.
-- Replace <CRON_SECRET> below with the real value ONLY in the SQL editor. Never save the real secret in this file.
-- Needs extensions pg_cron and pg_net (Dashboard > Database > Extensions).

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'send-reminders-every-15-min',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://ttjluprxeoxssgispjlm.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);

-- To stop it:  select cron.unschedule('send-reminders-every-15-min');
