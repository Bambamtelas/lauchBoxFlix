-- LAUCH BOX FLIX - Migration 005: Messages v2 (Display Mode & Per-Device View Tracking)
-- Idempotent migration: preserves all existing messages and data.

alter table public.device_messages
  add column if not exists display_mode text not null default 'CONTINUOUS'
  check (display_mode in ('ONCE', 'CONTINUOUS'));

-- New messages default to ONCE while existing rows keep CONTINUOUS
alter table public.device_messages
  alter column display_mode set default 'ONCE';

create table if not exists public.device_message_views (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.device_messages(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  first_viewed_at timestamptz not null default now(),
  last_viewed_at timestamptz not null default now(),
  view_count integer not null default 1,
  unique (message_id, device_id)
);

create index if not exists idx_device_message_views_device on public.device_message_views(device_id, message_id);

alter table public.device_message_views enable row level security;

drop policy if exists "Tenant select device_message_views" on public.device_message_views;
create policy "Tenant select device_message_views"
  on public.device_message_views for select
  to authenticated
  using (
    public.is_super_admin() or exists (
      select 1 from public.devices d
      where d.id = device_id and d.tenant_id = public.current_tenant_id()
    )
  );

grant select, insert, update, delete on public.device_message_views to authenticated, service_role;
