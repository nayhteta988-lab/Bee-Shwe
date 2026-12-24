drop policy if exists "Owner reads all marketplace escrow accounts" on public.marketplace_escrow_accounts;
create policy "Owner reads all marketplace escrow accounts"
on public.marketplace_escrow_accounts for select to authenticated
using (exists (select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner'));