-- Marketplace server-side KYC enforcement and login/device/admin permission tables.
create or replace function public.enforce_marketplace_approved_kyc()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_status text;
begin
  if auth.uid() is null then raise exception 'Login လုပ်ပြီး KYC အတည်ပြုချက် ရယူပါ။' using errcode = '42501'; end if;
  if new.owner_id is distinct from auth.uid() then raise exception 'ကိုယ်ပိုင်အကောင့်ဖြင့်သာ ဈေးကွက်စာရင်းတင်နိုင်ပါသည်။' using errcode = '42501'; end if;
  select status into v_status from public.kyc_submissions where user_id=auth.uid() limit 1;
  if coalesce(v_status,'') <> 'approved' then raise exception 'ပစ္စည်းဝယ်ယူရန်နှင့် ရောင်းချရန် KYC အတည်ပြုချက် လိုအပ်ပါသည်။' using errcode = '42501'; end if;
  return new;
end; $$;
drop trigger if exists marketplace_requires_approved_kyc on public.marketplace;
create trigger marketplace_requires_approved_kyc before insert on public.marketplace for each row execute function public.enforce_marketplace_approved_kyc();
revoke all on function public.enforce_marketplace_approved_kyc() from public, anon, authenticated;

create table if not exists public.account_devices (
  device_id text primary key check (char_length(device_id) between 20 and 128),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_label text not null default 'Android device',
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists account_devices_user_id_idx on public.account_devices(user_id);

create table if not exists public.login_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text, device_label text, platform text, user_agent text, ip_address inet,
  geo_lat double precision, geo_lng double precision, geo_accuracy_m double precision,
  location_source text not null default 'ip',
  created_at timestamptz not null default now(),
  constraint login_audit_geo_lat_chk check (geo_lat is null or geo_lat between -90 and 90),
  constraint login_audit_geo_lng_chk check (geo_lng is null or geo_lng between -180 and 180)
);
create index if not exists login_audit_user_created_idx on public.login_audit(user_id,created_at desc);

create table if not exists public.admin_data_permissions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('kyc','login_audit','devices','accounts','marketplace','support','reports')),
  granted_by uuid not null references auth.users(id),
  granted_at timestamptz not null default now(),
  unique(admin_id,category)
);
alter table public.account_devices enable row level security;
alter table public.login_audit enable row level security;
alter table public.admin_data_permissions enable row level security;
grant select on public.account_devices,public.login_audit,public.admin_data_permissions to authenticated;

create policy account_devices_read_scoped on public.account_devices for select to authenticated using (
 user_id=(select auth.uid()) or exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
 or exists(select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category='devices'));
create policy login_audit_read_scoped on public.login_audit for select to authenticated using (
 user_id=(select auth.uid()) or exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
 or exists(select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category='login_audit'));
create policy admin_permissions_read_scoped on public.admin_data_permissions for select to authenticated using (
 admin_id=(select auth.uid()) or exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner'));
create policy admin_permissions_owner_insert on public.admin_data_permissions for insert to authenticated with check (
 exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
 and granted_by=(select auth.uid()) and exists(select 1 from public.app_user_roles a where a.user_id=admin_id and a.role='admin'));
create policy admin_permissions_owner_delete on public.admin_data_permissions for delete to authenticated using (
 exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner'));

drop policy if exists kyc_read_own_or_admin on public.kyc_submissions;
create policy kyc_read_own_or_authorized on public.kyc_submissions for select to authenticated using (
 user_id=(select auth.uid()) or exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
 or exists(select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category='kyc'));
drop policy if exists kyc_update_own_or_admin on public.kyc_submissions;
create policy kyc_update_own_or_authorized on public.kyc_submissions for update to authenticated using (
 user_id=(select auth.uid()) or exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
 or exists(select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category='kyc'))
with check (user_id=(select auth.uid()) or exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
 or exists(select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category='kyc'));
