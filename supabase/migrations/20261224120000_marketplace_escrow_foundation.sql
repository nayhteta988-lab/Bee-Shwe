-- Marketplace conditional-settlement foundation.
-- Money is NOT automatically held or transferred by this schema. A real escrow service requires a contracted payment provider / legally suitable safeguarded account.
create extension if not exists pgcrypto;

create table if not exists public.marketplace_trade_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  listing_id uuid not null references public.marketplace(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  seller_id uuid not null references auth.users(id) on delete restrict,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price > 0),
  item_total numeric(14,2) not null check (item_total > 0),
  delivery_fee numeric(14,2) not null default 0 check (delivery_fee >= 0),
  platform_fee numeric(14,2) not null default 0 check (platform_fee >= 0),
  total_amount numeric(14,2) not null check (total_amount > 0),
  currency text not null default 'MMK' check (currency = 'MMK'),
  payment_order_id uuid unique references public.payment_orders(id) on delete restrict,
  status text not null default 'awaiting_payment'
    check (status in ('awaiting_payment','payment_submitted','funds_secured','shipped','delivered','disputed','refund_pending','refunded','released','cancelled')),
  delivery_address text not null,
  delivery_phone text not null,
  seller_tracking_ref text,
  buyer_note text,
  seller_shipped_at timestamptz,
  buyer_received_at timestamptz,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyer_id <> seller_id),
  check (total_amount = item_total + delivery_fee + platform_fee)
);

create table if not exists public.marketplace_trade_events (
  id uuid primary key default gen_random_uuid(),
  trade_order_id uuid not null references public.marketplace_trade_orders(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  from_status text,
  to_status text,
  note text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.marketplace_escrow_payouts (
  id uuid primary key default gen_random_uuid(),
  trade_order_id uuid not null unique references public.marketplace_trade_orders(id) on delete restrict,
  seller_id uuid not null references auth.users(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'MMK' check (currency = 'MMK'),
  status text not null default 'paid' check (status in ('paid','failed','reversed')),
  payout_method text not null,
  payout_reference text not null,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  recorded_at timestamptz not null default now(),
  note text
);

create index if not exists marketplace_trade_buyer_created_idx on public.marketplace_trade_orders(buyer_id,created_at desc);
create index if not exists marketplace_trade_seller_created_idx on public.marketplace_trade_orders(seller_id,created_at desc);
create index if not exists marketplace_trade_status_created_idx on public.marketplace_trade_orders(status,created_at desc);
create index if not exists marketplace_trade_events_order_idx on public.marketplace_trade_events(trade_order_id,created_at);

alter table public.marketplace_trade_orders enable row level security;
alter table public.marketplace_trade_events enable row level security;
alter table public.marketplace_escrow_payouts enable row level security;

drop policy if exists "Trade parties and authorized staff read trade orders" on public.marketplace_trade_orders;
create policy "Trade parties and authorized staff read trade orders"
on public.marketplace_trade_orders for select to authenticated
using (
  buyer_id = (select auth.uid())
  or seller_id = (select auth.uid())
  or exists (select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
  or exists (select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category in ('finance','marketplace'))
);

drop policy if exists "Trade parties and authorized staff read trade events" on public.marketplace_trade_events;
create policy "Trade parties and authorized staff read trade events"
on public.marketplace_trade_events for select to authenticated
using (
  exists (
    select 1 from public.marketplace_trade_orders o
    where o.id=trade_order_id and (o.buyer_id=(select auth.uid()) or o.seller_id=(select auth.uid()))
  )
  or exists (select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
  or exists (select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category in ('finance','marketplace'))
);

drop policy if exists "Seller and finance staff read escrow payouts" on public.marketplace_escrow_payouts;
create policy "Seller and finance staff read escrow payouts"
on public.marketplace_escrow_payouts for select to authenticated
using (
  seller_id=(select auth.uid())
  or exists (select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='owner')
  or exists (select 1 from public.admin_data_permissions p where p.admin_id=(select auth.uid()) and p.category='finance')
);

-- No client INSERT/UPDATE/DELETE policies: state transitions and payout records are server-only.
create or replace function public.sync_marketplace_trade_payment_status()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'paid' and old.status is distinct from new.status then
    update public.marketplace_trade_orders
       set status='funds_secured', updated_at=now()
     where payment_order_id=new.id
       and status in ('awaiting_payment','payment_submitted');
    if found then
      insert into public.marketplace_trade_events(trade_order_id,actor_id,event_type,from_status,to_status,note)
      select id,new.reviewed_by,'payment_secured', 'payment_submitted','funds_secured',
             'Payment order was marked paid after finance review.'
        from public.marketplace_trade_orders where payment_order_id=new.id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_marketplace_trade_payment_status on public.payment_orders;
create trigger trg_sync_marketplace_trade_payment_status
after update of status on public.payment_orders
for each row execute function public.sync_marketplace_trade_payment_status();

comment on table public.marketplace_trade_orders is 'Marketplace trade workflow. funds_secured means payment was reviewed as received; it does not itself provide regulated escrow custody.';
comment on table public.marketplace_escrow_payouts is 'Manual payout audit ledger. Record only after an actual external transfer has been independently verified.';
