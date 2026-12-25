-- LAUCH BOX FLIX - Migration 004: Multi-Tenant SaaS Architecture
-- Idempotent migration: preserves all existing data, licenses, devices, and Master account.

-- 1. TENANTS TABLE
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid references auth.users(id) on delete set null,
  is_master boolean not null default false,
  plan_type text not null default 'TRIAL' check (plan_type in ('TRIAL', 'LIFETIME', 'BLOCKED')),
  trial_ends_at timestamptz,
  max_devices integer not null default 2,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_tenants_updated_at on public.tenants;
create trigger trg_tenants_updated_at
  before update on public.tenants
  for each row execute function public.set_updated_at();

-- 2. ADD tenant_id TO EXISTING TABLES (nullable first for safe backfill)
alter table public.admin_profiles
  add column if not exists tenant_id uuid references public.tenants(id) on delete cascade;

alter table public.admin_profiles
  drop constraint if exists admin_profiles_role_check;
alter table public.admin_profiles
  add constraint admin_profiles_role_check check (role in ('super_admin', 'tenant_admin', 'admin'));

alter table public.devices
  add column if not exists tenant_id uuid references public.tenants(id) on delete cascade;

alter table public.app_settings
  add column if not exists tenant_id uuid references public.tenants(id) on delete cascade;

alter table public.device_messages
  add column if not exists tenant_id uuid references public.tenants(id) on delete cascade;

alter table public.store_apps
  add column if not exists tenant_id uuid references public.tenants(id) on delete cascade;

-- Optional targeting columns for OTA campaigns (Master only)
alter table public.app_versions
  add column if not exists target_tenant_id uuid references public.tenants(id) on delete set null,
  add column if not exists target_device_id uuid references public.devices(id) on delete set null;

-- 3. IDEMPOTENT BACKFILL TO MASTER TENANT
do $$
declare
  v_master_id uuid;
  v_super_admin_id uuid;
begin
  select id into v_master_id from public.tenants where is_master = true limit 1;

  if v_master_id is null then
    select id into v_super_admin_id
    from public.admin_profiles
    where role = 'super_admin'
    order by created_at asc
    limit 1;

    if v_super_admin_id is null then
      raise exception 'Super Admin profile not found in admin_profiles. Aborting Master Tenant creation.';
    end if;

    insert into public.tenants (name, owner_id, is_master, plan_type, trial_ends_at, max_devices, is_active)
    values ('LAUCH BOX FLIX (Master)', v_super_admin_id, true, 'LIFETIME', null, 999999, true)
    returning id into v_master_id;
  end if;

  update public.admin_profiles set tenant_id = v_master_id where tenant_id is null;
  update public.devices set tenant_id = v_master_id where tenant_id is null;
  update public.app_settings set tenant_id = v_master_id where tenant_id is null;
  update public.device_messages set tenant_id = v_master_id where tenant_id is null;
  update public.store_apps set tenant_id = v_master_id where tenant_id is null;
end;
$$;

-- Enforce NOT NULL after backfill
alter table public.devices alter column tenant_id set not null;
alter table public.app_settings alter column tenant_id set not null;
alter table public.device_messages alter column tenant_id set not null;
alter table public.store_apps alter column tenant_id set not null;

create index if not exists idx_devices_tenant_id on public.devices(tenant_id);
create index if not exists idx_app_settings_tenant_id on public.app_settings(tenant_id);
create index if not exists idx_device_messages_tenant_id on public.device_messages(tenant_id);
create index if not exists idx_store_apps_tenant_id on public.store_apps(tenant_id);
create index if not exists idx_admin_profiles_tenant_id on public.admin_profiles(tenant_id);

-- 4. TENANT SECURITY HELPER FUNCTIONS
create or replace function public.current_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select tenant_id
  from public.admin_profiles
  where id = auth.uid()
    and is_active = true
  limit 1;
$$;

create or replace function public.is_super_admin()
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
      and role = 'super_admin'
      and is_active = true
  );
$$;

create or replace function public.is_tenant_active()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_super_admin()
    or exists (
      select 1
      from public.tenants t
      join public.admin_profiles ap on ap.tenant_id = t.id
      where ap.id = auth.uid()
        and ap.is_active = true
        and t.is_active = true
        and (
          t.plan_type = 'LIFETIME'
          or (t.plan_type = 'TRIAL' and t.trial_ends_at is not null and t.trial_ends_at > now())
        )
    );
$$;

-- 5. ATOMIC DEVICE LIMIT TRIGGER (Prevents exceeding max_devices even on concurrent inserts)
create or replace function public.enforce_tenant_device_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max_devices integer;
  v_is_master boolean;
  v_current_count integer;
begin
  select max_devices, is_master into v_max_devices, v_is_master
  from public.tenants
  where id = new.tenant_id
  for update;

  if v_max_devices is null then
    raise exception 'Tenant not found';
  end if;

  if v_is_master then
    return new;
  end if;

  select count(*) into v_current_count
  from public.devices
  where tenant_id = new.tenant_id;

  if v_current_count >= v_max_devices then
    raise exception 'Limite de dispositivos atingido (% de %).', v_current_count, v_max_devices;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_tenant_device_limit on public.devices;
create trigger trg_enforce_tenant_device_limit
  before insert on public.devices
  for each row execute function public.enforce_tenant_device_limit();

-- 6. UPDATE EXISTING RPCs TO ENFORCE TENANT ISOLATION & ACTIVE PLAN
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
  if not public.is_admin() or not public.is_tenant_active() then
    raise exception 'Unauthorized or trial expired';
  end if;

  select * into v_device from public.devices where id = p_device_id for update;
  if not found then
    raise exception 'Device not found';
  end if;

  if not public.is_super_admin() and v_device.tenant_id <> public.current_tenant_id() then
    raise exception 'Forbidden: device belongs to another tenant';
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
  if not public.is_admin() or not public.is_tenant_active() then
    raise exception 'Unauthorized or trial expired';
  end if;

  select * into v_device from public.devices where id = p_device_id for update;
  if not found then
    raise exception 'Device not found';
  end if;

  if not public.is_super_admin() and v_device.tenant_id <> public.current_tenant_id() then
    raise exception 'Forbidden: device belongs to another tenant';
  end if;

  update public.devices
  set license_status = 'BLOCKED', updated_at = now()
  where id = p_device_id
  returning * into v_device;

  insert into public.device_commands (device_id, command_type, command_payload)
  values (p_device_id, 'BLOCK', jsonb_build_object('reason', p_reason));

  return v_device;
end;
$$;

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
  if not public.is_admin() or not public.is_tenant_active() then
    raise exception 'Unauthorized or trial expired';
  end if;

  select * into v_device from public.devices where id = p_device_id for update;
  if not found then
    raise exception 'Device not found';
  end if;

  if not public.is_super_admin() and v_device.tenant_id <> public.current_tenant_id() then
    raise exception 'Forbidden: device belongs to another tenant';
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
  if not public.is_admin() or not public.is_tenant_active() then
    raise exception 'Unauthorized or trial expired';
  end if;

  select * into v_device from public.devices where id = p_device_id for update;
  if not found then
    raise exception 'Device not found';
  end if;

  if not public.is_super_admin() and v_device.tenant_id <> public.current_tenant_id() then
    raise exception 'Forbidden: device belongs to another tenant';
  end if;

  v_anchor := coalesce(v_device.expiration_date, now());
  v_target_day := coalesce(v_device.billing_day, extract(day from v_anchor)::integer);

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

-- 7. MULTI-TENANT RLS POLICIES (Enable RLS explicitly on all 10 tables)
alter table public.tenants enable row level security;
alter table public.admin_profiles enable row level security;
alter table public.devices enable row level security;
alter table public.app_settings enable row level security;
alter table public.device_messages enable row level security;
alter table public.store_apps enable row level security;
alter table public.device_licenses enable row level security;
alter table public.device_commands enable row level security;
alter table public.device_app_policies enable row level security;
alter table public.app_versions enable row level security;

-- Trigger to prevent non-Master admins from modifying role, tenant_id, is_active, or id (avoids RLS recursion)
create or replace function public.protect_admin_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (auth.uid() is not null or current_user not in ('postgres', 'service_role', 'supabase_admin'))
     and not public.is_super_admin() then
    if new.id <> old.id
      or new.role <> old.role
      or new.tenant_id is distinct from old.tenant_id
      or new.is_active <> old.is_active then
      raise exception 'Forbidden: only Master can change role, tenant_id, or is_active';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_admin_profile_fields on public.admin_profiles;
create trigger trg_protect_admin_profile_fields
  before update on public.admin_profiles
  for each row execute function public.protect_admin_profile_fields();

-- Admin Profiles
drop policy if exists "Admins can view admin_profiles" on public.admin_profiles;
drop policy if exists "Admins can view own profile" on public.admin_profiles;
drop policy if exists "Admins can update own profile" on public.admin_profiles;
drop policy if exists "Admins can view own profile or master" on public.admin_profiles;
drop policy if exists "Admins can update own name only" on public.admin_profiles;
drop policy if exists "Master manages admin_profiles" on public.admin_profiles;

create policy "Admins can view own profile or master"
  on public.admin_profiles for select
  to authenticated
  using (public.is_super_admin() or id = auth.uid());

create policy "Admins can update own name only"
  on public.admin_profiles for update
  to authenticated
  using (id = auth.uid() and public.is_admin())
  with check (id = auth.uid());

create policy "Master manages admin_profiles"
  on public.admin_profiles for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "Tenants select own or master" on public.tenants;
create policy "Tenants select own or master"
  on public.tenants for select
  to authenticated
  using (public.is_super_admin() or id = public.current_tenant_id());

drop policy if exists "Master manages tenants" on public.tenants;
create policy "Master manages tenants"
  on public.tenants for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- Devices (Read allowed even if trial expired; Write requires active tenant or Master)
drop policy if exists "Admins can manage devices" on public.devices;
drop policy if exists "Tenant select devices" on public.devices;
create policy "Tenant select devices"
  on public.devices for select
  to authenticated
  using (public.is_super_admin() or tenant_id = public.current_tenant_id());

drop policy if exists "Tenant write devices" on public.devices;
create policy "Tenant write devices"
  on public.devices for all
  to authenticated
  using (public.is_super_admin() or (tenant_id = public.current_tenant_id() and public.is_tenant_active()))
  with check (public.is_super_admin() or (tenant_id = public.current_tenant_id() and public.is_tenant_active()));

-- App Settings
drop policy if exists "Admins can manage app_settings" on public.app_settings;
drop policy if exists "Tenant select app_settings" on public.app_settings;
create policy "Tenant select app_settings"
  on public.app_settings for select
  to authenticated
  using (public.is_super_admin() or tenant_id = public.current_tenant_id());

drop policy if exists "Tenant write app_settings" on public.app_settings;
create policy "Tenant write app_settings"
  on public.app_settings for all
  to authenticated
  using (public.is_super_admin() or (tenant_id = public.current_tenant_id() and public.is_tenant_active()))
  with check (public.is_super_admin() or (tenant_id = public.current_tenant_id() and public.is_tenant_active()));

-- Device Messages
drop policy if exists "Admins can manage device_messages" on public.device_messages;
drop policy if exists "Tenant select device_messages" on public.device_messages;
create policy "Tenant select device_messages"
  on public.device_messages for select
  to authenticated
  using (public.is_super_admin() or tenant_id = public.current_tenant_id());

drop policy if exists "Tenant write device_messages" on public.device_messages;
create policy "Tenant write device_messages"
  on public.device_messages for all
  to authenticated
  using (public.is_super_admin() or (tenant_id = public.current_tenant_id() and public.is_tenant_active()))
  with check (public.is_super_admin() or (tenant_id = public.current_tenant_id() and public.is_tenant_active()));

-- Store Apps
drop policy if exists "Admins can manage store_apps" on public.store_apps;
drop policy if exists "Tenant select store_apps" on public.store_apps;
create policy "Tenant select store_apps"
  on public.store_apps for select
  to authenticated
  using (public.is_super_admin() or tenant_id = public.current_tenant_id());

drop policy if exists "Tenant write store_apps" on public.store_apps;
create policy "Tenant write store_apps"
  on public.store_apps for all
  to authenticated
  using (public.is_super_admin() or (tenant_id = public.current_tenant_id() and public.is_tenant_active()))
  with check (public.is_super_admin() or (tenant_id = public.current_tenant_id() and public.is_tenant_active()));

-- Device Licenses, Commands & App Policies (Read-only when trial expired; Write requires active tenant or Master)
drop policy if exists "Admins can manage device_licenses" on public.device_licenses;
drop policy if exists "Tenant manage device_licenses" on public.device_licenses;
drop policy if exists "Tenant select device_licenses" on public.device_licenses;
drop policy if exists "Tenant write device_licenses" on public.device_licenses;

create policy "Tenant select device_licenses"
  on public.device_licenses for select
  to authenticated
  using (
    public.is_super_admin() or exists (
      select 1 from public.devices d
      where d.id = device_id and d.tenant_id = public.current_tenant_id()
    )
  );

create policy "Tenant write device_licenses"
  on public.device_licenses for all
  to authenticated
  using (
    public.is_super_admin() or (
      public.is_tenant_active() and exists (
        select 1 from public.devices d
        where d.id = device_id and d.tenant_id = public.current_tenant_id()
      )
    )
  )
  with check (
    public.is_super_admin() or (
      public.is_tenant_active() and exists (
        select 1 from public.devices d
        where d.id = device_id and d.tenant_id = public.current_tenant_id()
      )
    )
  );

drop policy if exists "Admins can manage device_commands" on public.device_commands;
drop policy if exists "Tenant manage device_commands" on public.device_commands;
drop policy if exists "Tenant select device_commands" on public.device_commands;
drop policy if exists "Tenant write device_commands" on public.device_commands;

create policy "Tenant select device_commands"
  on public.device_commands for select
  to authenticated
  using (
    public.is_super_admin() or exists (
      select 1 from public.devices d
      where d.id = device_id and d.tenant_id = public.current_tenant_id()
    )
  );

create policy "Tenant write device_commands"
  on public.device_commands for all
  to authenticated
  using (
    public.is_super_admin() or (
      public.is_tenant_active() and exists (
        select 1 from public.devices d
        where d.id = device_id and d.tenant_id = public.current_tenant_id()
      )
    )
  )
  with check (
    public.is_super_admin() or (
      public.is_tenant_active() and exists (
        select 1 from public.devices d
        where d.id = device_id and d.tenant_id = public.current_tenant_id()
      )
    )
  );

drop policy if exists "Admins can manage device_app_policies" on public.device_app_policies;
drop policy if exists "Tenant manage device_app_policies" on public.device_app_policies;
drop policy if exists "Tenant select device_app_policies" on public.device_app_policies;
drop policy if exists "Tenant write device_app_policies" on public.device_app_policies;

create policy "Tenant select device_app_policies"
  on public.device_app_policies for select
  to authenticated
  using (
    public.is_super_admin() or exists (
      select 1 from public.devices d
      where d.id = device_id and d.tenant_id = public.current_tenant_id()
    )
  );

create policy "Tenant write device_app_policies"
  on public.device_app_policies for all
  to authenticated
  using (
    public.is_super_admin() or (
      public.is_tenant_active() and exists (
        select 1 from public.devices d
        where d.id = device_id and d.tenant_id = public.current_tenant_id()
      )
    )
  )
  with check (
    public.is_super_admin() or (
      public.is_tenant_active() and exists (
        select 1 from public.devices d
        where d.id = device_id and d.tenant_id = public.current_tenant_id()
      )
    )
  );

-- App Versions (Global: Read for authenticated, Write ONLY for Master)
drop policy if exists "Admins can manage app_versions" on public.app_versions;
drop policy if exists "Authenticated read app_versions" on public.app_versions;
create policy "Authenticated read app_versions"
  on public.app_versions for select
  to authenticated
  using (true);

drop policy if exists "Master manage app_versions" on public.app_versions;
create policy "Master manage app_versions"
  on public.app_versions for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- 8. STORAGE ISOLATION BY TENANT FOLDER (tenants/<tenant_id>/...)
drop policy if exists "Admins can upload to lauch-boxflix-assets" on storage.objects;
create policy "Admins can upload to lauch-boxflix-assets"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'lauch-boxflix-assets' and (
      public.is_super_admin() or (
        public.is_tenant_active()
        and (storage.foldername(name))[1] = 'tenants'
        and (storage.foldername(name))[2] = public.current_tenant_id()::text
      )
    )
  );

drop policy if exists "Admins can update lauch-boxflix-assets" on storage.objects;
create policy "Admins can update lauch-boxflix-assets"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'lauch-boxflix-assets' and (
      public.is_super_admin() or (
        public.is_tenant_active()
        and (storage.foldername(name))[1] = 'tenants'
        and (storage.foldername(name))[2] = public.current_tenant_id()::text
      )
    )
  );

drop policy if exists "Admins can delete from lauch-boxflix-assets" on storage.objects;
create policy "Admins can delete from lauch-boxflix-assets"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'lauch-boxflix-assets' and (
      public.is_super_admin() or (
        public.is_tenant_active()
        and (storage.foldername(name))[1] = 'tenants'
        and (storage.foldername(name))[2] = public.current_tenant_id()::text
      )
    )
  );

-- 9. GRANTS
grant select, insert, update, delete on public.tenants to authenticated, service_role;
grant execute on function public.current_tenant_id() to authenticated, service_role;
grant execute on function public.is_super_admin() to authenticated, service_role;
grant execute on function public.is_tenant_active() to authenticated, service_role;
