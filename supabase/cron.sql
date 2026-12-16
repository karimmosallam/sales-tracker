-- Sales Tracker — schedule the push function every 15 minutes.
-- TODO (Claude Code + owner): run AFTER deploying the Edge Function `send-reminders`.
-- Replace <PROJECT_REF> and <CRON_SECRET> (same value as the function secret CRON_SECRET).
-- Needs extensions pg_cron and pg_net (Dashboard > Database > Extensions).

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'send-reminders-every-15-min',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);

-- To stop it:  select cron.unschedule('send-reminders-every-15-min');
