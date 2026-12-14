alter table public.marketplace
  add column if not exists category text,
  add column if not exists listing_type text not null default 'sell',
  add column if not exists condition text,
  add column if not exists catalog_item_id text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'marketplace_listing_type_check'
      and conrelid = 'public.marketplace'::regclass
  ) then
    alter table public.marketplace
      add constraint marketplace_listing_type_check
      check (listing_type in ('sell', 'buy'));
  end if;
end $$;

create index if not exists marketplace_category_status_created_idx
  on public.marketplace (category, status, created_at desc);

create index if not exists marketplace_listing_type_status_created_idx
  on public.marketplace (listing_type, status, created_at desc);
