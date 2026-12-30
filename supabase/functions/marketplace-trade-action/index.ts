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
  const body=await req.json();
  const id=String(body.order_id||""),action=String(body.action||"");
  const note=String(body.note||"").trim().slice(0,500);
  if(!/^[0-9a-f-]{36}$/i.test(id))return Response.json({error:"အော်ဒါနံပါတ် မမှန်ပါ။"},{status:400,headers:cors});
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:allowed,error:rateError}=await admin.rpc("consume_edge_rate_limit",{p_scope:"marketplace_trade_action",p_subject:u.user.id,p_limit:30,p_window_seconds:900});
  if(rateError)throw rateError;
  if(!allowed)return Response.json({error:"လုပ်ဆောင်မှုများလွန်းနေပါသည်။ ခဏစောင့်ပြီး ထပ်လုပ်ပါ။"},{status:429,headers:cors});
  if(action==="record_payout"){
   const method=String(body.payout_method||"").trim().slice(0,50);
   const reference=String(body.payout_reference||"").trim().slice(0,120);
   if(!method||!reference)return Response.json({error:"ငွေလွှဲနည်းလမ်းနှင့် Transaction Reference လိုအပ်ပါသည်။"},{status:400,headers:cors});
   const {data,error}=await admin.rpc("service_record_marketplace_payout",{
    p_trade_order_id:id,p_actor_id:u.user.id,p_payout_method:method,p_payout_reference:reference,p_note:note||null
   });
   if(error){
    const status=error.code==="42501"?403:(error.code==="40001"||error.code==="23505"?409:400);
    return Response.json({error:error.message||"ငွေရှင်းမရပါ။"},{status,headers:cors});
   }
   return Response.json({success:true,order:{id:data.trade_order_id,status:data.status},payout:data,message:"ငွေရှင်းမှုကို Transaction တစ်ခုတည်းအဖြစ် မှတ်တမ်းတင်ပြီးပါပြီ။"},{headers:cors});
  }
  const tracking=String(body.tracking_ref||"").trim().slice(0,120);
  const {data,error}=await admin.rpc("service_marketplace_trade_action",{
   p_trade_order_id:id,p_actor_id:u.user.id,p_action:action,
   p_tracking_ref:tracking||null,p_note:note||null
  });
  if(error){
   const status=error.code==="42501"?403:(error.code==="40001"?409:(error.code==="P0002"?404:400));
   return Response.json({error:error.message||"အော်ဒါလုပ်ဆောင်မှု မအောင်မြင်ပါ။"},{status,headers:cors});
  }
  return Response.json({success:true,order:{id:data.trade_order_id,status:data.status}},{headers:cors});
 }catch(e){console.error("marketplace-trade-action",e);return Response.json({error:"အော်ဒါလုပ်ဆောင်မှု မအောင်မြင်ပါ။"},{status:500,headers:cors});}
});