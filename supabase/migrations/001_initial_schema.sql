-- LAUCH BOX FLIX - Initial Supabase Schema, RLS, Functions & Storage
-- Enable required extensions
create extension if not exists "pgcrypto";

-- 1. ADMIN PROFILES
create table if not exists public.admin_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role text not null default 'admin' check (role in ('super_admin', 'admin')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. DEVICES
create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  device_code text not null unique,
  activation_code text unique,
  device_token_hash text,
  device_name text not null,
  customer_name text,
  hardware_id text unique,
  activation_status text not null default 'PENDING' check (activation_status in ('PENDING', 'ACTIVATED', 'REVOKED')),
  license_status text not null default 'PENDING' check (license_status in ('PENDING', 'ACTIVE', 'BLOCKED', 'EXPIRED')),
  expiration_date timestamptz,
  last_seen_at timestamptz,
  app_version text,
  device_mode text not null default 'NORMAL' check (device_mode in ('NORMAL', 'MANAGED')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_devices_device_code on public.devices(device_code);
create index if not exists idx_devices_activation_code on public.devices(activation_code);
create index if not exists idx_devices_license_status on public.devices(license_status);
create index if not exists idx_devices_expiration_date on public.devices(expiration_date);

-- 3. DEVICE LICENSES
create table if not exists public.device_licenses (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  start_date timestamptz not null default now(),
  expiration_date timestamptz not null,
  days_granted integer,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'EXPIRED', 'REVOKED')),
  granted_by uuid references public.admin_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_device_licenses_device_id on public.device_licenses(device_id);

-- 4. DEVICE COMMANDS
create table if not exists public.device_commands (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  command_type text not null check (command_type in ('BLOCK', 'UNBLOCK', 'SYNC_CONFIG', 'UPDATE_APP', 'REBOOT', 'REFRESH_LICENSE')),
  command_payload jsonb not null default '{}'::jsonb,
  status text not null default 'PENDING' check (status in ('PENDING', 'DELIVERED', 'EXECUTED', 'FAILED')),
  created_at timestamptz not null default now(),
  executed_at timestamptz
);

create index if not exists idx_device_commands_device_status on public.device_commands(device_id, status);

-- 5. APP SETTINGS
create table if not exists public.app_settings (
  id uuid primary key default gen_random_uuid(),
  platform_name text not null default 'LAUCH BOX FLIX',
  logo_url text,
  background_url text,
  primary_color text not null default '#E50914',
  welcome_message text not null default 'Bem-vindo ao LAUCH BOX FLIX. Aproveite sua programação.',
  blocked_message text not null default 'ACESSO TEMPORARIAMENTE BLOQUEADO. Sua licença precisa ser renovada. Entre em contato com o administrador.',
  offline_grace_hours integer not null default 24,
  updated_at timestamptz not null default now()
);

-- Insert default settings row if none exists
insert into public.app_settings (platform_name, primary_color, welcome_message, blocked_message)
select
  'LAUCH BOX FLIX',
  '#E50914',
  'Bem-vindo ao LAUCH BOX FLIX. Aproveite sua programação.',
  'ACESSO TEMPORARIAMENTE BLOQUEADO. Sua licença precisa ser renovada. Entre em contato com o administrador.'
where not exists (select 1 from public.app_settings);

-- 6. APP VERSIONS (APK Update Center)
create table if not exists public.app_versions (
  id uuid primary key default gen_random_uuid(),
  version_code integer not null unique,
  version_name text not null,
  apk_url text not null,
  release_notes text,
  is_mandatory boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- UPDATED_AT TRIGGER
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_admin_profiles_updated_at on public.admin_profiles;
create trigger trg_admin_profiles_updated_at
  before update on public.admin_profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_devices_updated_at on public.devices;
create trigger trg_devices_updated_at
  before update on public.devices
  for each row execute function public.set_updated_at();

drop trigger if exists trg_app_settings_updated_at on public.app_settings;
create trigger trg_app_settings_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

-- ADMIN CHECK HELPER (SECURITY DEFINER)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_profiles
    where id = auth.uid()
      and is_active = true
  );
$$;

-- ROW LEVEL SECURITY (RLS)
alter table public.admin_profiles enable row level security;
alter table public.devices enable row level security;
alter table public.device_licenses enable row level security;
alter table public.device_commands enable row level security;
alter table public.app_settings enable row level security;
alter table public.app_versions enable row level security;

-- Policies for admin_profiles
drop policy if exists "Admins can view admin_profiles" on public.admin_profiles;
create policy "Admins can view admin_profiles"
  on public.admin_profiles for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can update own profile" on public.admin_profiles;
create policy "Admins can update own profile"
  on public.admin_profiles for update
  to authenticated
  using (id = auth.uid() and public.is_admin())
  with check (id = auth.uid() and public.is_admin());

-- Policies for devices (Admin full access; devices access via secure backend API)
drop policy if exists "Admins can manage devices" on public.devices;
create policy "Admins can manage devices"
  on public.devices for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Policies for device_licenses
drop policy if exists "Admins can manage device_licenses" on public.device_licenses;
create policy "Admins can manage device_licenses"
  on public.device_licenses for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Policies for device_commands
drop policy if exists "Admins can manage device_commands" on public.device_commands;
create policy "Admins can manage device_commands"
  on public.device_commands for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Policies for app_settings
drop policy if exists "Admins can manage app_settings" on public.app_settings;
create policy "Admins can manage app_settings"
  on public.app_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Policies for app_versions
drop policy if exists "Admins can manage app_versions" on public.app_versions;
create policy "Admins can manage app_versions"
  on public.app_versions for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- SECURE BUSINESS LOGIC FUNCTIONS

-- Grant or renew license: if device is currently ACTIVE and expiration_date > now(),
-- adds p_days to the existing expiration_date so remaining days are preserved.
create or replace function public.grant_device_license(
  p_device_id uuid,
  p_days integer default null,
  p_custom_expiration timestamptz default null
)
returns public.devices
language plpgsql
security definer
set search_path = public
as $$
declare
  v_device public.devices;
  v_base_date timestamptz;
  v_new_expiration timestamptz;
  v_days_granted integer;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: admin privileges required';
  end if;

  select * into v_device from public.devices where id = p_device_id for update;
  if not found then
    raise exception 'Device not found';
  end if;

  if p_custom_expiration is not null then
    v_new_expiration := p_custom_expiration;
    v_days_granted := greatest(1, ceil(extract(epoch from (v_new_expiration - now())) / 86400.0)::integer);
  elsif p_days is not null and p_days > 0 then
    if v_device.license_status = 'ACTIVE' and v_device.expiration_date is not null and v_device.expiration_date > now() then
      v_base_date := v_device.expiration_date;
    else
      v_base_date := now();
    end if;
    v_new_expiration := v_base_date + make_interval(days => p_days);
    v_days_granted := p_days;
  else
    raise exception 'Either p_days (> 0) or p_custom_expiration must be provided';
  end if;

  insert into public.device_licenses (device_id, start_date, expiration_date, days_granted, status, granted_by)
  values (p_device_id, now(), v_new_expiration, v_days_granted, 'ACTIVE', auth.uid());

  update public.devices
  set
    license_status = case when v_new_expiration > now() then 'ACTIVE' else 'EXPIRED' end,
    expiration_date = v_new_expiration,
    updated_at = now()
  where id = p_device_id
  returning * into v_device;

  insert into public.device_commands (device_id, command_type, command_payload)
  values (
    p_device_id,
    case when v_device.license_status = 'ACTIVE' then 'UNBLOCK' else 'REFRESH_LICENSE' end,
    jsonb_build_object('expiration_date', v_new_expiration, 'license_status', v_device.license_status)
  );

  return v_device;
end;
$$;

-- Manual block
create or replace function public.block_device(
  p_device_id uuid,
  p_reason text default 'Bloqueio manual pelo administrador'
)
returns public.devices
language plpgsql
security definer
set search_path = public
as $$
declare
  v_device public.devices;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: admin privileges required';
  end if;

  update public.devices
  set license_status = 'BLOCKED', updated_at = now()
  where id = p_device_id
  returning * into v_device;

  if not found then
    raise exception 'Device not found';
  end if;

  insert into public.device_commands (device_id, command_type, command_payload)
  values (p_device_id, 'BLOCK', jsonb_build_object('reason', p_reason));

  return v_device;
end;
$$;

-- Manual unblock (respects expiration_date)
create or replace function public.unblock_device(p_device_id uuid)
returns public.devices
language plpgsql
security definer
set search_path = public
as $$
declare
  v_device public.devices;
  v_new_status text;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: admin privileges required';
  end if;

  select * into v_device from public.devices where id = p_device_id for update;
  if not found then
    raise exception 'Device not found';
  end if;

  if v_device.expiration_date is null or v_device.expiration_date <= now() then
    v_new_status := 'EXPIRED';
  else
    v_new_status := 'ACTIVE';
  end if;

  update public.devices
  set license_status = v_new_status, updated_at = now()
  where id = p_device_id
  returning * into v_device;

  insert into public.device_commands (device_id, command_type, command_payload)
  values (p_device_id, 'UNBLOCK', jsonb_build_object('license_status', v_new_status));

  return v_device;
end;
$$;

-- Auto-expire overdue devices
create or replace function public.expire_overdue_devices()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.devices
  set license_status = 'EXPIRED', updated_at = now()
  where license_status = 'ACTIVE'
    and expiration_date is not null
    and expiration_date <= now();

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- STORAGE BUCKET FOR LOGOS, BACKGROUNDS & APKS
insert into storage.buckets (id, name, public)
values ('lauch-boxflix-assets', 'lauch-boxflix-assets', true)
on conflict (id) do nothing;

drop policy if exists "Public read access for lauch-boxflix-assets" on storage.objects;
create policy "Public read access for lauch-boxflix-assets"
  on storage.objects for select
  to public
  using (bucket_id = 'lauch-boxflix-assets');

drop policy if exists "Admins can upload to lauch-boxflix-assets" on storage.objects;
create policy "Admins can upload to lauch-boxflix-assets"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'lauch-boxflix-assets' and public.is_admin());

drop policy if exists "Admins can update lauch-boxflix-assets" on storage.objects;
create policy "Admins can update lauch-boxflix-assets"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'lauch-boxflix-assets' and public.is_admin());

drop policy if exists "Admins can delete from lauch-boxflix-assets" on storage.objects;
create policy "Admins can delete from lauch-boxflix-assets"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'lauch-boxflix-assets' and public.is_admin());

-- REALTIME PUBLICATION (idempotent)
do $$
declare
  v_table text;
begin
  foreach v_table in array array['devices', 'device_commands', 'app_settings'] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;
