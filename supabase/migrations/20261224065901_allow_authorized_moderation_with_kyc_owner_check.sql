create or replace function public.enforce_marketplace_approved_kyc()
returns trigger language plpgsql security definer
set search_path = public, private, pg_temp
as $$
declare v_status text;
begin
  if auth.uid() is null then
    raise exception 'Login လုပ်ပြီး KYC အတည်ပြုချက် ရယူပါ။' using errcode='42501';
  end if;
  if tg_op='INSERT' and new.owner_id is distinct from auth.uid() then
    raise exception 'ကိုယ်ပိုင်အကောင့်ဖြင့်သာ ဈေးကွက်စာရင်းတင်နိုင်ပါသည်။' using errcode='42501';
  end if;
  if tg_op='UPDATE' and new.owner_id is distinct from auth.uid()
     and not private.is_app_owner()
     and not private.has_admin_permission('marketplace') then
    raise exception 'ဤဈေးကွက်စာရင်းကို ပြင်ဆင်ခွင့် မရှိပါ။' using errcode='42501';
  end if;
  select status into v_status from public.kyc_submissions where user_id=new.owner_id limit 1;
  if coalesce(v_status,'') <> 'approved' then
    raise exception 'ပစ္စည်းဝယ်ယူရန်နှင့် ရောင်းချရန် KYC အတည်ပြုချက် လိုအပ်ပါသည်။' using errcode='42501';
  end if;
  return new;
end;
$$;
