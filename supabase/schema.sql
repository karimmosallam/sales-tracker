-- Sales Tracker — Supabase schema (Postgres)
-- Run once in Supabase: Dashboard > SQL Editor > paste > Run.
-- Every table is private per user through row-level security (RLS).
-- Currency rule: every PO, invoice and collection stores its own currency, amount and the
-- exchange rate on its own date (rate_to_egp). Its EGP value never changes later.

create extension if not exists pgcrypto;

-- ---------- helpers ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Adds the standard columns, RLS policy and updated_at trigger to a table.
create or replace function public._std(t text) returns void
language plpgsql as $$
begin
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists own_rows on public.%I', t);
  execute format(
    'create policy own_rows on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  execute format('drop trigger if exists trg_touch on public.%I', t);
  execute format(
    'create trigger trg_touch before update on public.%I for each row execute function public.touch_updated_at()', t);
  execute format('create index if not exists %I on public.%I (user_id)', t || '_user_idx', t);
end $$;

-- Standard columns are written out in each table for clarity:
--   id, user_id, created_at, updated_at, deleted_at

-- ---------- reference ----------
create table if not exists public.employers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  start_date date,
  end_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('employers');

create table if not exists public.settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  base_currency text not null default 'EGP',
  target_basis text not null default 'invoiced' check (target_basis in ('po','invoiced','collected')),
  default_follow_up text not null default '1w' check (default_follow_up in ('3d','1w','2w','none')),
  stale_days int not null default 14,
  morning_time time not null default '08:00',
  review_day int not null default 5 check (review_day between 0 and 6),  -- 0=Sun ... 5=Fri
  review_time time not null default '17:00',
  timezone text not null default 'Africa/Cairo',
  current_employer_id uuid references public.employers(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Daily sentence on Home, one per line (0.2.11).
alter table public.settings add column if not exists motivation_lines text not null default '';
alter table public.settings enable row level security;
drop policy if exists own_rows on public.settings;
create policy own_rows on public.settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop trigger if exists trg_touch on public.settings;
create trigger trg_touch before update on public.settings for each row execute function public.touch_updated_at();

create table if not exists public.targets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employer_id uuid not null references public.employers(id) on delete cascade,
  year int not null,
  amount numeric(16,2) not null,           -- EGP
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('targets');
-- One target per employer and year, ignoring deleted rows (so delete + add again works).
alter table public.targets drop constraint if exists targets_user_id_employer_id_year_key;
create unique index if not exists targets_one_per_year on public.targets (user_id, employer_id, year) where deleted_at is null;

create table if not exists public.areas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  region text not null default 'Other',
  sort int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('areas');

create table if not exists public.product_lines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employer_id uuid references public.employers(id) on delete set null,
  name text not null,
  brand text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('product_lines');

-- ---------- contacts ----------
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employer_id uuid references public.employers(id) on delete set null,
  name text not null,
  type text not null default 'Other',
  area_id uuid references public.areas(id) on delete set null,
  scope text not null default 'mine' check (scope in ('mine','company')),
  notes text,
  drive_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('companies');

create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  name text not null,
  title text,
  mobile text,
  whatsapp text,
  email text,
  card_photo_path text,                     -- path in storage bucket 'cards'
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('people');

create table if not exists public.competitors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  brands text,
  origin text,
  product_lines text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('competitors');

-- ---------- pipeline ----------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employer_id uuid references public.employers(id) on delete set null,
  name text not null,
  area_id uuid references public.areas(id) on delete set null,
  location_note text,
  stage text not null default 'design_spec'
    check (stage in ('design_spec','tender','awarded','approval','po')),
  status text not null default 'open' check (status in ('open','on_hold','lost','won')),
  est_value numeric(16,2),
  est_currency text default 'EGP' check (est_currency in ('EGP','USD','EUR')),
  tender_date date,
  next_step text,
  next_step_date date,
  lost_reason text,
  lost_to_competitor_id uuid references public.competitors(id) on delete set null,
  notes text,
  drive_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('projects');

create table if not exists public.project_parties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  role text not null check (role in ('owner','consultant','main_contractor','mep_contractor','other')),
  bid_status text check (bid_status in ('bidding','awarded','lost')),
  approval_status text check (approval_status in ('not_submitted','submitted','approved','approved_comments','rejected')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('project_parties');

create table if not exists public.quotations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employer_id uuid references public.employers(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  contractor_id uuid references public.companies(id) on delete set null,
  quote_no text not null,
  product_line_id uuid references public.product_lines(id) on delete set null,
  status text not null default 'sent'
    check (status in ('draft','sent','negotiation','won','lost','on_hold')),
  follow_up_date date,
  lost_reason text,
  lost_to_competitor_id uuid references public.competitors(id) on delete set null,
  notes text,
  drive_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('quotations');

create table if not exists public.quotation_revisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  rev_no int not null default 0,
  rev_date date not null default current_date,
  gross_value numeric(16,2) not null,
  discount_pct numeric(5,2) not null default 0,
  net_value numeric(16,2) generated always as (round(gross_value * (1 - discount_pct / 100), 2)) stored,
  currency text not null default 'EGP' check (currency in ('EGP','USD','EUR')),
  valid_until date,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('quotation_revisions');
-- One row per revision number, ignoring deleted rows.
alter table public.quotation_revisions drop constraint if exists quotation_revisions_quotation_id_rev_no_key;
create unique index if not exists revisions_one_per_no on public.quotation_revisions (quotation_id, rev_no) where deleted_at is null;

-- ---------- project stage history ----------
-- Every stage or status change of a project, written by a trigger (the app never writes it).
-- The Friday review reads it for "what moved this week". Past moves cannot be rebuilt later,
-- so this exists from day one. from_stage is null for the row written when a project is created.
create table if not exists public.project_stage_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  from_status text,
  to_status text not null,
  changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('project_stage_history');
create index if not exists stage_hist_project_idx on public.project_stage_history (project_id, changed_at);

create or replace function public.log_project_stage() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into public.project_stage_history (user_id, project_id, from_stage, to_stage, from_status, to_status, changed_at)
    values (new.user_id, new.id, null, new.stage, null, new.status, coalesce(new.created_at, now()));
  elsif new.stage is distinct from old.stage or new.status is distinct from old.status then
    insert into public.project_stage_history (user_id, project_id, from_stage, to_stage, from_status, to_status)
    values (new.user_id, new.id, old.stage, new.stage, old.status, new.status);
  end if;
  return new;
end $$;
drop trigger if exists trg_stage_history on public.projects;
create trigger trg_stage_history after insert or update of stage, status on public.projects
  for each row execute function public.log_project_stage();

-- ---------- money ----------
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employer_id uuid references public.employers(id) on delete set null,
  quotation_id uuid references public.quotations(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  client_id uuid references public.companies(id) on delete set null,
  po_no text not null,
  po_date date not null default current_date,
  value numeric(16,2) not null,
  currency text not null default 'EGP' check (currency in ('EGP','USD','EUR')),
  rate_to_egp numeric(14,4) not null default 1,   -- rate on PO date, locked forever (1 for EGP)
  down_payment_amount numeric(16,2),
  down_payment_received_date date,
  supply_type text check (supply_type in ('stock','import')),
  delivered_date date,
  invoicing_closed boolean not null default false,
  notes text,
  drive_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('purchase_orders');

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  invoice_no text not null,
  invoice_date date not null default current_date,
  amount numeric(16,2) not null,
  currency text not null default 'EGP' check (currency in ('EGP','USD','EUR')),
  rate_to_egp numeric(14,4) not null default 1,   -- actual rate on invoice date
  due_date date,
  collection_closed boolean not null default false,
  notes text,
  drive_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('invoices');

create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  collected_date date not null default current_date,
  amount numeric(16,2) not null,
  currency text not null default 'EGP' check (currency in ('EGP','USD','EUR')),  -- currency actually paid
  rate_to_egp numeric(14,4) not null default 1,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('collections');

-- ---------- activity and competition ----------
create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employer_id uuid references public.employers(id) on delete set null,
  activity_date date not null default current_date,
  type text not null default 'call'
    check (type in ('visit','call','meeting','whatsapp','email','site_visit','presentation')),
  company_id uuid references public.companies(id) on delete set null,
  person_id uuid references public.people(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  quotation_id uuid references public.quotations(id) on delete set null,
  note text,
  outcome text,
  next_step text,
  next_step_date date,
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('activities');

create table if not exists public.competitor_prices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  item text not null,
  product_line_id uuid references public.product_lines(id) on delete set null,
  brand text,
  origin text,
  price numeric(16,2),
  currency text default 'EGP' check (currency in ('EGP','USD','EUR')),
  unit text,
  seen_date date default current_date,
  source text,
  project_id uuid references public.projects(id) on delete set null,
  quotation_id uuid references public.quotations(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('competitor_prices');

-- ---------- push ----------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
select public._std('push_subscriptions');

create table if not exists public.push_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,                -- 'morning' | 'review'
  sent_on date not null,
  created_at timestamptz not null default now(),
  unique (user_id, kind, sent_on)
);
alter table public.push_log enable row level security;
drop policy if exists own_rows on public.push_log;
create policy own_rows on public.push_log for select using (user_id = auth.uid());

-- ---------- useful indexes ----------
create index if not exists projects_next_idx on public.projects (user_id, next_step_date) where deleted_at is null;
create index if not exists quotes_follow_idx on public.quotations (user_id, follow_up_date) where deleted_at is null;
create index if not exists acts_next_idx on public.activities (user_id, next_step_date) where deleted_at is null and done = false;
create index if not exists po_date_idx on public.purchase_orders (user_id, po_date);
create index if not exists inv_date_idx on public.invoices (user_id, invoice_date);
create index if not exists col_date_idx on public.collections (user_id, collected_date);

-- Locked EGP rule: a foreign-currency record must carry a real rate.
alter table public.purchase_orders drop constraint if exists po_rate_ok;
alter table public.purchase_orders add constraint po_rate_ok check (currency = 'EGP' or rate_to_egp > 1);
alter table public.invoices drop constraint if exists inv_rate_ok;
alter table public.invoices add constraint inv_rate_ok check (currency = 'EGP' or rate_to_egp > 1);
alter table public.collections drop constraint if exists col_rate_ok;
alter table public.collections add constraint col_rate_ok check (currency = 'EGP' or rate_to_egp > 1);

-- ---------- storage for business-card photos ----------
insert into storage.buckets (id, name, public)
values ('cards', 'cards', false)
on conflict (id) do nothing;

drop policy if exists cards_own on storage.objects;
create policy cards_own on storage.objects for all
  using (bucket_id = 'cards' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'cards' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- first-run seed (called by the app once after first sign-in) ----------
create or replace function public.seed_defaults() returns void
language plpgsql security invoker as $$
begin
  insert into public.settings (user_id) values (auth.uid()) on conflict do nothing;
  if not exists (select 1 from public.areas where user_id = auth.uid()) then
    insert into public.areas (name, region, sort) values
      ('New Cairo (Tagamoa)','Cairo',1), ('New Capital','Cairo',2), ('6th of October','Cairo',3),
      ('Sheikh Zayed','Cairo',4), ('Nasr City','Cairo',5), ('Downtown','Cairo',6), ('Giza','Cairo',7),
      ('Sharm El Sheikh','Coast and Sinai',10), ('Hurghada','Coast and Sinai',11),
      ('South Sinai','Coast and Sinai',12), ('North Coast','Coast and Sinai',13),
      ('Ras El Hekma','Coast and Sinai',14), ('Alamein','Coast and Sinai',15),
      ('Alexandria','Other',20), ('Delta','Other',21), ('Upper Egypt','Other',22), ('Suez Canal','Other',23);
  end if;
end $$;

-- ---------- scheduled push (see supabase/cron.sql, run after deploying the function) ----------

-- ---------------------------------------------------------------------------
-- Grants. Newer Supabase projects do not grant table access automatically.
-- Row-level security (policies above) still limits every user to their own rows.
-- Only the signed-in role gets access; anon gets nothing.
-- ---------------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

-- Scheduled push (Edge Function send-reminders) reads all users' rows with the service_role key.
-- RLS is bypassed by that role, but newer projects also need the table grants. Not given to anon.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
