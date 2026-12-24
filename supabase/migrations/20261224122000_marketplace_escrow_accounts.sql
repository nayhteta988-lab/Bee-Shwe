create table if not exists public.marketplace_escrow_accounts (
 provider text primary key check (provider in ('KBZPay','WavePay','AYAPay','CBPay','BankTransfer','Other')),
 enabled boolean not null default false,
 display_name text not null,
 account_name text not null,
 account_number text not null,
 instructions text,
 updated_at timestamptz not null default now()
);
alter table public.marketplace_escrow_accounts enable row level security;
drop policy if exists "Users read enabled marketplace escrow accounts" on public.marketplace_escrow_accounts;
create policy "Users read enabled marketplace escrow accounts"
on public.marketplace_escrow_accounts for select to authenticated using (enabled=true);
comment on table public.marketplace_escrow_accounts is 'Dedicated receiving destinations for marketplace conditional settlement; should be a separately controlled safeguarded account.';
