-- Squatterz client portal schema.
-- Apply in the Supabase SQL editor for the Squatterz project.
-- This is a single-company portal. It does not use Rivet businesses.

create table if not exists admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from admin_users where user_id = auth.uid());
$$;

create table if not exists rate_limits (
  id uuid primary key default gen_random_uuid(),
  ip_address text not null,
  endpoint text not null,
  requested_at timestamptz not null default now()
);

create index if not exists idx_rate_limits_lookup
  on rate_limits(ip_address, endpoint, requested_at desc);

create or replace function check_rate_limit(
  p_ip text,
  p_endpoint text,
  p_window_seconds integer,
  p_max_requests integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_lock_key bigint;
begin
  v_lock_key := abs(hashtext(p_ip || '::' || p_endpoint));
  perform pg_advisory_xact_lock(v_lock_key);

  delete from rate_limits
  where requested_at < now() - make_interval(secs => p_window_seconds * 2);

  select count(*) into v_count
  from rate_limits
  where ip_address = p_ip
    and endpoint = p_endpoint
    and requested_at > now() - make_interval(secs => p_window_seconds);

  if v_count >= p_max_requests then
    return false;
  end if;

  insert into rate_limits (ip_address, endpoint) values (p_ip, p_endpoint);
  return true;
end;
$$;

revoke all on function check_rate_limit(text, text, integer, integer) from public;
grant execute on function check_rate_limit(text, text, integer, integer) to service_role;

create table if not exists upload_sessions (
  id uuid primary key default gen_random_uuid(),
  ip_address text not null,
  turnstile_verified boolean not null default false,
  max_photos integer not null default 10,
  max_file_bytes integer not null default 10485760,
  max_total_bytes bigint not null default 52428800,
  status text not null default 'active'
    check (status in ('active', 'consumed', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists session_photos (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references upload_sessions(id) on delete cascade,
  storage_path text not null,
  file_name text,
  content_type text,
  size_bytes integer not null default 0,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists commercial_clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  company_name text,
  contact_name text,
  phone text,
  job_title text,
  onboarding_status text not null default 'in_progress',
  last_onboarding_step int not null default 1,
  attribution jsonb not null default '{}'::jsonb,
  business_id uuid,
  created_at timestamptz not null default now()
);

create or replace function current_client_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from commercial_clients where user_id = auth.uid();
$$;

create or replace function handle_new_client()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.commercial_clients (user_id, contact_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'contact_name', ''))
  on conflict (user_id) do update
    set contact_name = excluded.contact_name;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_client on auth.users;
create trigger on_auth_user_created_client
  after insert on auth.users
  for each row
  execute function handle_new_client();

create table if not exists properties (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references commercial_clients(id) on delete cascade,
  name text not null,
  address text not null,
  primary_contact_name text,
  primary_contact_phone text,
  primary_contact_email text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  status text not null default 'pending_review'
    check (status in (
      'draft', 'pending_review', 'quote_sent', 'awaiting_payment',
      'scheduled', 'in_progress', 'completed', 'cancelled'
    )),
  unit text,
  description text,
  scheduled_date timestamptz,
  completed_at timestamptz,
  estimate numeric(10,2),
  final_amount numeric(10,2),
  items_removed text,
  completion_notes text,
  access_notes text,
  preferred_date timestamptz,
  quote_token_hash text unique,
  quote_expires_at timestamptz,
  quote_sent_at timestamptz,
  stripe_customer_id text,
  stripe_invoice_id text unique,
  stripe_deposit_payment_intent_id text,
  deposit_confirmed_at timestamptz,
  financially_completed_at timestamptz,
  admin_notes text,
  quoted_at timestamptz,
  idempotency_key text,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_jobs_idempotency_key
  on jobs (idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_jobs_property_id on jobs(property_id);
create index if not exists idx_jobs_status on jobs(status);

create table if not exists job_photos (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs(id) on delete cascade,
  kind text not null check (kind in ('submission', 'before', 'after')),
  storage_path text not null,
  caption text,
  created_at timestamptz not null default now()
);

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  job_id uuid references jobs(id) on delete set null,
  property_id uuid references properties(id) on delete set null,
  amount numeric(10,2) not null,
  due_date date not null,
  status text not null default 'outstanding'
    check (status in ('outstanding', 'paid', 'overdue', 'draft')),
  created_at timestamptz not null default now()
);

create table if not exists processed_stripe_events (
  id uuid primary key default gen_random_uuid(),
  stripe_event_id text unique not null,
  event_type text not null,
  processing_status text not null default 'processing'
    check (processing_status in ('processing', 'processed', 'failed')),
  error_message text,
  attempt_count integer not null default 1,
  started_at timestamptz not null default now(),
  processed_at timestamptz,
  last_attempted_at timestamptz not null default now()
);

create or replace function commercial_email_registered(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1 from auth.users
    where lower(email) = lower(trim(p_email))
  );
$$;

revoke all on function commercial_email_registered(text) from public;
grant execute on function commercial_email_registered(text) to service_role;

alter table admin_users enable row level security;
alter table upload_sessions enable row level security;
alter table session_photos enable row level security;
alter table commercial_clients enable row level security;
alter table properties enable row level security;
alter table jobs enable row level security;
alter table job_photos enable row level security;
alter table invoices enable row level security;
alter table processed_stripe_events enable row level security;
alter table rate_limits enable row level security;

drop policy if exists "admins_read_admin_users" on admin_users;
create policy "admins_read_admin_users" on admin_users
  for select to authenticated using (is_admin());

drop policy if exists "clients_select_own_row" on commercial_clients;
create policy "clients_select_own_row" on commercial_clients
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "clients_update_own_row" on commercial_clients;
create policy "clients_update_own_row" on commercial_clients
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "clients_select_own_properties" on properties;
create policy "clients_select_own_properties" on properties
  for select to authenticated
  using (client_id in (select id from commercial_clients where user_id = auth.uid()));

drop policy if exists "clients_insert_own_properties" on properties;
create policy "clients_insert_own_properties" on properties
  for insert to authenticated
  with check (client_id in (select id from commercial_clients where user_id = auth.uid()));

drop policy if exists "clients_update_own_properties" on properties;
create policy "clients_update_own_properties" on properties
  for update to authenticated
  using (client_id in (select id from commercial_clients where user_id = auth.uid()))
  with check (client_id in (select id from commercial_clients where user_id = auth.uid()));

drop policy if exists "clients_select_own_jobs" on jobs;
create policy "clients_select_own_jobs" on jobs
  for select to authenticated
  using (
    property_id in (
      select p.id from properties p
      join commercial_clients cc on cc.id = p.client_id
      where cc.user_id = auth.uid()
    )
  );

drop policy if exists "clients_insert_draft_jobs" on jobs;
create policy "clients_insert_draft_jobs" on jobs
  for insert to authenticated
  with check (
    status = 'draft'
    and property_id in (
      select p.id from properties p
      join commercial_clients cc on cc.id = p.client_id
      where cc.user_id = auth.uid()
    )
  );

drop policy if exists "clients_select_own_job_photos" on job_photos;
create policy "clients_select_own_job_photos" on job_photos
  for select to authenticated
  using (
    job_id in (
      select j.id from jobs j
      join properties p on p.id = j.property_id
      join commercial_clients cc on cc.id = p.client_id
      where cc.user_id = auth.uid()
    )
  );

drop policy if exists "clients_insert_submission_photos" on job_photos;
create policy "clients_insert_submission_photos" on job_photos
  for insert to authenticated
  with check (
    kind = 'submission'
    and job_id in (
      select j.id from jobs j
      join properties p on p.id = j.property_id
      join commercial_clients cc on cc.id = p.client_id
      where cc.user_id = auth.uid()
        and j.status = 'draft'
    )
  );

drop policy if exists "clients_select_own_invoices" on invoices;
create policy "clients_select_own_invoices" on invoices
  for select to authenticated
  using (
    property_id in (
      select id from properties
      where client_id in (select id from commercial_clients where user_id = auth.uid())
    )
  );

drop policy if exists "admin_read_stripe_events" on processed_stripe_events;
create policy "admin_read_stripe_events" on processed_stripe_events
  for select to authenticated using (is_admin());

insert into storage.buckets (id, name, public)
values ('job-photos', 'job-photos', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('booking-photos', 'booking-photos', false)
on conflict (id) do nothing;
