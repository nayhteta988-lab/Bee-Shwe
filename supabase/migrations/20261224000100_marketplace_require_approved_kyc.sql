-- Require an approved KYC submission before a user can create a marketplace listing.
-- This is a server-side guard; the app UI check is only for a clear user message.

create or replace function public.enforce_marketplace_approved_kyc()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Login လုပ်ပြီး KYC အတည်ပြုချက် ရယူပါ။'
      using errcode = '42501';
  end if;

  if new.owner_id is distinct from auth.uid() then
    raise exception 'ကိုယ်ပိုင်အကောင့်ဖြင့်သာ ဈေးကွက်စာရင်းတင်နိုင်ပါသည်။'
      using errcode = '42501';
  end if;

  select status
    into v_status
    from public.kyc_submissions
   where user_id = auth.uid()
   limit 1;

  if coalesce(v_status, '') <> 'approved' then
    raise exception 'ပစ္စည်းဝယ်ယူရန်နှင့် ရောင်းချရန် KYC အတည်ပြုချက် လိုအပ်ပါသည်။'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists marketplace_requires_approved_kyc on public.marketplace;

create trigger marketplace_requires_approved_kyc
before insert on public.marketplace
for each row
execute function public.enforce_marketplace_approved_kyc();

revoke all on function public.enforce_marketplace_approved_kyc() from public, anon, authenticated;
