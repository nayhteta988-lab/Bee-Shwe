create or replace function public.owner_set_admin_role(target_user_id uuid, make_admin boolean)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_role text;
begin
  if auth.uid() is null or not exists (
    select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='owner'
  ) then raise exception 'စနစ်ပိုင်ရှင်သာ Admin အခန်းကဏ္ဍ ပြောင်းနိုင်ပါသည်။' using errcode='42501'; end if;
  if target_user_id is null or target_user_id=auth.uid() then
    raise exception 'မိမိ Owner အကောင့်၏ Role ကို ဤနေရာမှ မပြောင်းနိုင်ပါ။' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users u where u.id=target_user_id) then
    raise exception 'အသုံးပြုသူအကောင့် မတွေ့ပါ။' using errcode='22023';
  end if;
  v_role:=case when make_admin then 'admin' else 'user' end;
  insert into public.app_user_roles(user_id,role) values(target_user_id,v_role)
  on conflict(user_id) do update set role=excluded.role;
  update public.profiles set role=v_role,updated_at=now() where id=target_user_id;
  insert into public.audit_logs(admin_id,action,target_type,target_id,details)
  values(auth.uid(),'role_changed','user',target_user_id::text,jsonb_build_object('new_role',v_role));
end;
$$;
revoke all on function public.owner_set_admin_role(uuid,boolean) from public,anon;
grant execute on function public.owner_set_admin_role(uuid,boolean) to authenticated;
