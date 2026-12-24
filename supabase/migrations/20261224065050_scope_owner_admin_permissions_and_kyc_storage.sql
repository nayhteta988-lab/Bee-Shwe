create schema if not exists private;
create or replace function private.is_app_owner()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner') $$;
create or replace function private.has_admin_permission(p_category text)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category=p_category) $$;
revoke all on function private.is_app_owner() from public,anon;
revoke all on function private.has_admin_permission(text) from public,anon;
grant execute on function private.is_app_owner() to authenticated;
grant execute on function private.has_admin_permission(text) to authenticated;
grant usage on schema private to authenticated;

create policy app_user_roles_owner_read on public.app_user_roles for select to authenticated using (private.is_app_owner());
alter table public.admin_data_permissions drop constraint if exists admin_data_permissions_category_check;
alter table public.admin_data_permissions add constraint admin_data_permissions_category_check
check(category in ('kyc','login_audit','devices','accounts','marketplace','support','reports','apiaries','hive_inspections','honey_harvests','honey_prices','community','content','announcements','settings','audit_logs','media'));

drop policy if exists profile_read on public.profiles;
create policy profile_read on public.profiles for select to authenticated using (id=(select auth.uid()) or private.is_app_owner() or private.has_admin_permission('accounts'));
drop policy if exists profile_update on public.profiles;
create policy profile_update on public.profiles for update to authenticated using (id=(select auth.uid()) or private.is_app_owner() or private.has_admin_permission('accounts'))
with check (id=(select auth.uid()) or private.is_app_owner() or private.has_admin_permission('accounts'));

drop policy if exists kyc_documents_read_own_or_admin on storage.objects;
create policy kyc_documents_read_own_or_admin on storage.objects for select to authenticated using (
 bucket_id='kyc-documents' and ((storage.foldername(name))[1]=(select auth.uid())::text or private.is_app_owner() or private.has_admin_permission('kyc')));
drop policy if exists kyc_documents_delete_own_or_admin on storage.objects;
create policy kyc_documents_delete_own_or_admin on storage.objects for delete to authenticated using (
 bucket_id='kyc-documents' and ((storage.foldername(name))[1]=(select auth.uid())::text or private.is_app_owner() or private.has_admin_permission('kyc')));
