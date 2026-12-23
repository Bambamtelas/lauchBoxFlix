-- LAUCH BOX FLIX - Migration 002: Banners, Fixed-Day Renewal, App Policies, Messages & Payments Prep
-- Idempotent migration: preserves all existing tables and data.

-- 1. APP SETTINGS: Banners & Payment Prep
alter table public.app_settings
  add column if not exists banner_urls jsonb not null default '[]'::jsonb,
  add column if not exists banner_interval_seconds integer not null default 8,
  add column if not exists payment_pix_key text,
  add column if not exists payment_link text,
  add column if not exists payment_qr_url text,
  add column if not exists payment_mp_enabled boolean not null default false;

-- 2. DEVICES: Individual Payment Prep & Fixed Billing Day
alter table public.devices
  add column if not exists billing_day integer check (billing_day between 1 and 31),
  add column if not exists custom_payment_link text,
  add column if not exists custom_pix_key text;

-- 3. DEVICE APP POLICIES (Favorites, Allowed & Blocked apps per device)
create table if not exists public.device_app_policies (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  package_name text not null,
  app_label text,
  is_favorite boolean not null default false,
  is_allowed boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (device_id, package_name)
);

create index if not exists idx_device_app_policies_device on public.device_app_policies(device_id);

drop trigger if exists trg_device_app_policies_updated_at on public.device_app_policies;
create trigger trg_device_app_policies_updated_at
  before update on public.device_app_policies
  for each row execute function public.set_updated_at();

-- 4. DEVICE MESSAGES (Central de Mensagens e Comunicados)
create table if not exists public.device_messages (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  target_type text not null default 'ALL' check (target_type in ('ALL', 'DEVICE')),
  device_id uuid references public.devices(id) on delete cascade,
  duration_seconds integer not null default 20,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  expires_at timestamptz
);

create index if not exists idx_device_messages_active on public.device_messages(is_active, target_type, device_id);

-- 5. RLS & GRANTS FOR NEW TABLES
alter table public.device_app_policies enable row level security;
alter table public.device_messages enable row level security;

drop policy if exists "Admins can manage device_app_policies" on public.device_app_policies;
create policy "Admins can manage device_app_policies"
  on public.device_app_policies for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can manage device_messages" on public.device_messages;
create policy "Admins can manage device_messages"
  on public.device_messages for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.device_app_policies to authenticated, service_role;
grant select, insert, update, delete on public.device_messages to authenticated, service_role;

-- 6. FIXED-DAY RENEWAL FUNCTION (Data Fixa)
-- Preserves the billing day (e.g., 22nd) across months with 28/29/30/31 days and leap years.
create or replace function public.renew_device_fixed_day(
  p_device_id uuid,
  p_months integer default 1
)
returns public.devices
language plpgsql
security definer
set search_path = public
as $$
declare
  v_device public.devices;
  v_anchor timestamptz;
  v_target_day integer;
  v_next_month_start date;
  v_last_day_of_month integer;
  v_final_day integer;
  v_new_expiration timestamptz;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: admin privileges required';
  end if;

  select * into v_device from public.devices where id = p_device_id for update;
  if not found then
    raise exception 'Device not found';
  end if;

  v_anchor := coalesce(v_device.expiration_date, now());
  v_target_day := coalesce(v_device.billing_day, extract(day from v_anchor)::integer);

  -- Advance by p_months from the anchor month (or current month if anchor is far in the past)
  if v_anchor < (now() - interval '15 days') then
    v_anchor := now();
  end if;

  v_next_month_start := (date_trunc('month', v_anchor)::date + make_interval(months => p_months))::date;
  v_last_day_of_month := extract(day from (date_trunc('month', v_next_month_start) + interval '1 month - 1 day'))::integer;
  v_final_day := least(v_target_day, v_last_day_of_month);

  v_new_expiration := make_timestamptz(
    extract(year from v_next_month_start)::integer,
    extract(month from v_next_month_start)::integer,
    v_final_day,
    23, 59, 59, 'UTC'
  );

  insert into public.device_licenses (device_id, start_date, expiration_date, days_granted, status, granted_by)
  values (p_device_id, now(), v_new_expiration, p_months * 30, 'ACTIVE', auth.uid());

  update public.devices
  set
    billing_day = v_target_day,
    license_status = 'ACTIVE',
    expiration_date = v_new_expiration,
    updated_at = now()
  where id = p_device_id
  returning * into v_device;

  insert into public.device_commands (device_id, command_type, command_payload)
  values (
    p_device_id,
    'UNBLOCK',
    jsonb_build_object('expiration_date', v_new_expiration, 'license_status', 'ACTIVE', 'mode', 'FIXED_DAY')
  );

  return v_device;
end;
$$;

grant execute on function public.renew_device_fixed_day(uuid, integer) to authenticated, service_role;

-- 7. REALTIME FOR MESSAGES
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'device_messages'
  ) then
    alter publication supabase_realtime add table public.device_messages;
  end if;
end;
$$;
