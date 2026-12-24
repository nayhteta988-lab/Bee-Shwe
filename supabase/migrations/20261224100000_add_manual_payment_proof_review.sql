alter table public.payment_orders
  add column if not exists payment_method text,
  add column if not exists transfer_reference text,
  add column if not exists proof_path text,
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text;

alter table public.payment_orders drop constraint if exists payment_orders_status_check;
alter table public.payment_orders add constraint payment_orders_status_check
  check (status = any (array['pending','awaiting_review','rejected','paid','failed','cancelled','partially_refunded','refunded','expired']));

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('payment-proofs','payment-proofs',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "Buyer uploads own payment proof" on storage.objects;
create policy "Buyer uploads own payment proof" on storage.objects
for insert to authenticated
with check (
  bucket_id='payment-proofs'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and exists (select 1 from public.payment_orders o
    where o.id::text=(storage.foldername(name))[2]
      and o.buyer_id=(select auth.uid()) and o.status in ('pending','rejected'))
);

drop policy if exists "Buyer and finance staff read payment proofs" on storage.objects;
create policy "Buyer and finance staff read payment proofs" on storage.objects
for select to authenticated
using (
  bucket_id='payment-proofs'
  and ((storage.foldername(name))[1]=(select auth.uid())::text
    or exists (select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
    or exists (select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category='finance'))
);