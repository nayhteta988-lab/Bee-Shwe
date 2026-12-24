create or replace function public.sync_marketplace_trade_payment_status()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'awaiting_review' and old.status is distinct from new.status then
    update public.marketplace_trade_orders
       set status='payment_submitted', updated_at=now()
     where payment_order_id=new.id and status='awaiting_payment';
    insert into public.marketplace_trade_events(trade_order_id,actor_id,event_type,from_status,to_status,note)
    select id,new.buyer_id,'payment_proof_submitted','awaiting_payment','payment_submitted',
           'Buyer submitted payment proof for review.'
      from public.marketplace_trade_orders where payment_order_id=new.id and status='payment_submitted';
  elsif new.status = 'paid' and old.status is distinct from new.status then
    update public.marketplace_trade_orders
       set status='funds_secured', updated_at=now()
     where payment_order_id=new.id and status in ('awaiting_payment','payment_submitted');
    insert into public.marketplace_trade_events(trade_order_id,actor_id,event_type,from_status,to_status,note)
    select id,new.reviewed_by,'payment_secured','payment_submitted','funds_secured',
           'Payment was marked paid after finance review.'
      from public.marketplace_trade_orders where payment_order_id=new.id and status='funds_secured';
  end if;
  return new;
end;
$$;