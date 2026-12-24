import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers:cors});
 try{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"").trim();
  if(!token)return Response.json({error:"Login လိုအပ်ပါသည်။"},{status:401,headers:cors});
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:u,error:ue}=await auth.auth.getUser(token);
  if(ue||!u.user)return Response.json({error:"Login သက်တမ်းကုန်နေပါသည်။"},{status:401,headers:cors});
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const body=await req.json(),id=String(body.order_id||""),action=String(body.action||""),note=String(body.note||"").trim().slice(0,500);
  if(!/^[0-9a-f-]{36}$/i.test(id))return Response.json({error:"အော်ဒါနံပါတ် မမှန်ပါ။"},{status:400,headers:cors});
  const {data:o,error:oe}=await admin.from("marketplace_trade_orders").select("*").eq("id",id).maybeSingle();
  if(oe)throw oe;if(!o)return Response.json({error:"အော်ဒါမတွေ့ပါ။"},{status:404,headers:cors});
  const actor=u.user.id,now=new Date().toISOString();
  const isOwner=!!(await admin.from("app_user_roles").select("user_id").eq("user_id",actor).eq("role","owner").maybeSingle()).data;
  const isFinance=!!(await admin.from("admin_data_permissions").select("admin_id").eq("admin_id",actor).eq("category","finance").maybeSingle()).data;
  let patch:any=null,from=o.status,to="",event="",eventNote=note||null;
  if(action==="mark_shipped"){
   if(o.seller_id!==actor||o.status!=="funds_secured")return Response.json({error:"ငွေလက်ခံအတည်ပြုပြီးသော သင့်အော်ဒါကိုသာ ပို့ဆောင်နိုင်ပါသည်။"},{status:403,headers:cors});
   const tracking=String(body.tracking_ref||"").trim().slice(0,120);
   if(!tracking)return Response.json({error:"ပို့ဆောင်မှု Tracking နံပါတ် ထည့်ပါ။"},{status:400,headers:cors});
   to="shipped";event="seller_shipped";patch={status:to,seller_tracking_ref:tracking,seller_shipped_at:now,updated_at:now};
  }else if(action==="confirm_received"){
   if(o.buyer_id!==actor||o.status!=="shipped")return Response.json({error:"ပို့ဆောင်ပြီး အခြေအနေရှိသော သင့်အော်ဒါကိုသာ လက်ခံအတည်ပြုနိုင်ပါသည်။"},{status:403,headers:cors});
   to="delivered";event="buyer_confirmed_delivery";patch={status:to,buyer_received_at:now,updated_at:now};
  }else if(action==="open_dispute"){
   if(![o.buyer_id,o.seller_id].includes(actor)||!["funds_secured","shipped","delivered"].includes(o.status)||!note)
    return Response.json({error:"အငြင်းပွားမှုတင်ရန် အခွင့်မရှိပါ သို့မဟုတ် အကြောင်းပြချက် မပါပါ။"},{status:403,headers:cors});
   to="disputed";event="dispute_opened";patch={status:to,updated_at:now};
  }else if(action==="cancel_order"){
   if(o.buyer_id!==actor||!["awaiting_payment","payment_submitted"].includes(o.status))
    return Response.json({error:"မပေးချေရသေးသော သင့်အော်ဒါကိုသာ ပယ်ဖျက်နိုင်ပါသည်။"},{status:403,headers:cors});
   if(o.payment_order_id){
    const {data:po,error:poErr}=await admin.from("payment_orders").select("id,status").eq("id",o.payment_order_id).maybeSingle();
    if(poErr)throw poErr;
    if(po&& !["pending","rejected"].includes(po.status))return Response.json({error:"ငွေပေးချေမှုကို စစ်ဆေးနေပြီဖြစ်၍ အော်ဒါကို တိုက်ရိုက်ပယ်ဖျက်၍မရပါ။"},{status:409,headers:cors});
    if(po){const {error:cancelPaymentErr}=await admin.from("payment_orders").update({status:"cancelled"}).eq("id",po.id).in("status",["pending","rejected"]);if(cancelPaymentErr)throw cancelPaymentErr;}
   }
   to="cancelled";event="buyer_cancelled_order";patch={status:to,updated_at:now};
  }else if(action==="record_payout"){
   if(!isOwner&&!isFinance)return Response.json({error:"Finance ခွင့်ပြုချက် မရှိပါ။"},{status:403,headers:cors});
   if(o.status!=="delivered")return Response.json({error:"ဝယ်သူက ပစ္စည်းလက်ခံပြီးကြောင်း အတည်ပြုပြီးမှ ငွေရှင်းနိုင်ပါသည်။"},{status:409,headers:cors});
   const method=String(body.payout_method||"").trim().slice(0,50),reference=String(body.payout_reference||"").trim().slice(0,120);
   if(!method||!reference)return Response.json({error:"ရောင်းသူထံ အမှန်တကယ်ငွေလွှဲပြီးသော နည်းလမ်းနှင့် Transaction Reference ထည့်ပါ။"},{status:400,headers:cors});
   const {data:payout,error:pe}=await admin.from("marketplace_escrow_payouts").insert({trade_order_id:id,seller_id:o.seller_id,amount:Number(o.total_amount)-Number(o.platform_fee),currency:o.currency,status:"paid",payout_method:method,payout_reference:reference,recorded_by:actor,note:note||"External payout independently verified."}).select("id").single();
   if(pe)throw pe;
   to="released";event="seller_payout_recorded";patch={status:to,released_at:now,updated_at:now};
   const {data:updated,error:upErr}=await admin.from("marketplace_trade_orders").update(patch).eq("id",id).eq("status","delivered").select("id,status").maybeSingle();
   if(upErr||!updated){await admin.from("marketplace_escrow_payouts").delete().eq("id",payout.id);if(upErr)throw upErr;return Response.json({error:"အော်ဒါအခြေအနေ ပြောင်းလဲသွားပါသည်။"},{status:409,headers:cors});}
   await admin.from("marketplace").update({status:"sold"}).eq("id",o.listing_id);
   await admin.from("marketplace_trade_events").insert({trade_order_id:id,actor_id:actor,event_type:event,from_status:from,to_status:to,note:eventNote});
   return Response.json({success:true,order:updated,message:"ပြင်ပငွေလွှဲမှုကို မှတ်တမ်းတင်ပြီးပါပြီ။"},{headers:cors});
  }else{
   return Response.json({error:"လုပ်ဆောင်ချက် မမှန်ပါ။"},{status:400,headers:cors});
  }
  const {data:updated,error:upErr}=await admin.from("marketplace_trade_orders").update(patch).eq("id",id).eq("status",from).select("id,status").maybeSingle();
  if(upErr)throw upErr;if(!updated)return Response.json({error:"အော်ဒါအခြေအနေ ပြောင်းလဲသွားပါသည်။"},{status:409,headers:cors});
  if(action==="cancel_order")await admin.from("marketplace").update({status:"active"}).eq("id",o.listing_id).eq("status","reserved");
  await admin.from("marketplace_trade_events").insert({trade_order_id:id,actor_id:actor,event_type:event,from_status:from,to_status:to,note:eventNote});
  return Response.json({success:true,order:updated},{headers:cors});
 }catch(e){console.error("marketplace-trade-action",e);return Response.json({error:"အော်ဒါလုပ်ဆောင်မှု မအောင်မြင်ပါ။"},{status:500,headers:cors});}
});