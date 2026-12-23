-- LAUCH BOX FLIX - Migration 003: Aplicativos Box Flix (Internal APK Store)
create table if not exists public.store_apps (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  package_name text,
  apk_url text not null,
  icon_url text,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.store_apps enable row level security;

drop policy if exists "Admins can manage store_apps" on public.store_apps;
create policy "Admins can manage store_apps"
  on public.store_apps for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.store_apps to authenticated, service_role;
