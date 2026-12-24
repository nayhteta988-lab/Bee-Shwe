-- Complete payment foundation: orders, transactions, signed webhook audit, refunds and memberships.
-- Provider credentials MUST be stored as Supabase Edge Function secrets, never in this schema or the APK.

create extension if not exists pgcrypto;

create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  seller_id uuid references auth.users(id) on delete restrict,
  purpose text not null check (purpose in ('membership_fee','equipment_purchase','honey_sale','other')),
  description text,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'MMK' check (currency in ('MMK','USD')),
  status text not null default 'pending' check (status in ('pending','paid','failed','cancelled','partially_refunded','refunded','expired')),
  due_at timestamptz,
  paid_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.payment_orders(id) on delete restrict,
  provider text not null,
  provider_reference text,
  provider_transaction_id text,
  status text not null default 'initiated' check (status in ('initiated','pending','succeeded','failed','reversed')),
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'MMK' check (currency in ('MMK','USD')),
  checkout_url text,
  idempotency_key text not null unique,
  provider_payload jsonb not null default '{}'::jsonb,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider, provider_transaction_id)
);

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text,
  transaction_id uuid references public.payment_transactions(id) on delete set null,
  signature_valid boolean not null default false,
  processed boolean not null default false,
  payload_hash text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error_message text,
  unique(provider, event_id)
);

create table if not exists public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.payment_orders(id) on delete restrict,
  transaction_id uuid references public.payment_transactions(id) on delete restrict,
  requested_by uuid not null references auth.users(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  reason text,
  status text not null default 'requested' check (status in ('requested','processing','succeeded','failed','rejected')),
  provider_refund_id text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.membership_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  amount numeric(14,2) not null check (amount >= 0),
  currency text not null default 'MMK' check (currency in ('MMK','USD')),
  billing_period text not null check (billing_period in ('monthly','yearly','one_time')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.membership_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  plan_id uuid not null references public.membership_plans(id) on delete restrict,
  order_id uuid references public.payment_orders(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','active','past_due','cancelled','expired')),
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.payment_provider_settings (
  provider text primary key,
  enabled boolean not null default false,
  display_name text not null,
  supported_methods text[] not null default '{}',
  public_config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists payment_orders_buyer_created_idx on public.payment_orders(buyer_id, created_at desc);
create index if not exists payment_orders_seller_created_idx on public.payment_orders(seller_id, created_at desc);
create index if not exists payment_transactions_order_idx on public.payment_transactions(order_id, created_at desc);
create index if not exists payment_webhook_events_unprocessed_idx on public.payment_webhook_events(processed, received_at);

alter table public.payment_orders enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.payment_webhook_events enable row level security;
alter table public.payment_refunds enable row level security;
alter table public.membership_plans enable row level security;
alter table public.membership_subscriptions enable row level security;
alter table public.payment_provider_settings enable row level security;

drop policy if exists "Users read own payment orders" on public.payment_orders;
create policy "Users read own payment orders" on public.payment_orders for select to authenticated
using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));

drop policy if exists "Owner or finance-authorized admin read payment orders" on public.payment_orders;
create policy "Owner or finance-authorized admin read payment orders" on public.payment_orders for select to authenticated
using (
  exists (select 1 from public.app_user_roles r where r.user_id = (select auth.uid()) and r.role = 'owner')
  or exists (select 1 from public.admin_data_permissions p where p.admin_id = (select auth.uid()) and p.category = 'finance')
);

drop policy if exists "Users read own payment transactions" on public.payment_transactions;
create policy "Users read own payment transactions" on public.payment_transactions for select to authenticated
using (exists (
  select 1 from public.payment_orders o where o.id = payment_transactions.order_id
    and (o.buyer_id = (select auth.uid()) or o.seller_id = (select auth.uid()))
));

drop policy if exists "Owner or finance-authorized admin read payment transactions" on public.payment_transactions;
create policy "Owner or finance-authorized admin read payment transactions" on public.payment_transactions for select to authenticated
using (
  exists (select 1 from public.app_user_roles r where r.user_id = (select auth.uid()) and r.role = 'owner')
  or exists (select 1 from public.admin_data_permissions p where p.admin_id = (select auth.uid()) and p.category = 'finance')
);

drop policy if exists "Owner or finance-authorized admin read webhook events" on public.payment_webhook_events;
create policy "Owner or finance-authorized admin read webhook events" on public.payment_webhook_events for select to authenticated
using (
  exists (select 1 from public.app_user_roles r where r.user_id = (select auth.uid()) and r.role = 'owner')
  or exists (select 1 from public.admin_data_permissions p where p.admin_id = (select auth.uid()) and p.category = 'finance')
);

drop policy if exists "Users read own refunds" on public.payment_refunds;
create policy "Users read own refunds" on public.payment_refunds for select to authenticated
using (requested_by = (select auth.uid()) or exists (
  select 1 from public.payment_orders o where o.id = payment_refunds.order_id
    and (o.buyer_id = (select auth.uid()) or o.seller_id = (select auth.uid()))
));

drop policy if exists "Owner or finance-authorized admin read refunds" on public.payment_refunds;
create policy "Owner or finance-authorized admin read refunds" on public.payment_refunds for select to authenticated
using (
  exists (select 1 from public.app_user_roles r where r.user_id = (select auth.uid()) and r.role = 'owner')
  or exists (select 1 from public.admin_data_permissions p where p.admin_id = (select auth.uid()) and p.category = 'finance')
);

drop policy if exists "Authenticated users read active membership plans" on public.membership_plans;
create policy "Authenticated users read active membership plans" on public.membership_plans for select to authenticated using (active = true);

drop policy if exists "Users read own subscriptions" on public.membership_subscriptions;
create policy "Users read own subscriptions" on public.membership_subscriptions for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Owner or finance-authorized admin read subscriptions" on public.membership_subscriptions;
create policy "Owner or finance-authorized admin read subscriptions" on public.membership_subscriptions for select to authenticated
using (
  exists (select 1 from public.app_user_roles r where r.user_id = (select auth.uid()) and r.role = 'owner')
  or exists (select 1 from public.admin_data_permissions p where p.admin_id = (select auth.uid()) and p.category = 'finance')
);

drop policy if exists "Authenticated users read enabled payment providers" on public.payment_provider_settings;
create policy "Authenticated users read enabled payment providers" on public.payment_provider_settings for select to authenticated using (enabled = true);

grant select on public.payment_orders, public.payment_transactions, public.payment_webhook_events,
  public.payment_refunds, public.membership_plans, public.membership_subscriptions,
  public.payment_provider_settings to authenticated;
