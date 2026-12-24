create or replace function public.protect_kyc_review_fields()
returns trigger language plpgsql security invoker
set search_path = public, private, pg_temp
as $$
begin
  if auth.uid() = old.user_id
     and not private.is_app_owner()
     and not private.has_admin_permission('kyc') then
    if new.status is distinct from 'pending'
       or new.reviewed_at is not null
       or new.reviewed_by is not null then
      raise exception 'KYC အတည်ပြုအခြေအနေကို Owner/Admin ခွင့်ပြုထားသူသာ ပြောင်းလဲနိုင်ပါသည်。'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_kyc_review_fields on public.kyc_submissions;
create trigger protect_kyc_review_fields before update on public.kyc_submissions
for each row execute function public.protect_kyc_review_fields();
revoke all on function public.protect_kyc_review_fields() from public, anon, authenticated;
