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
  const {data:authData,error:authError}=await auth.auth.getUser(token);
  if(authError||!authData.user)return Response.json({error:"Login သက်တမ်းကုန်နေပါသည်။"},{status:401,headers:cors});
  const body=await req.json();
  const listingId=String(body.listing_id||"");
  const quantity=Number(body.quantity);
  const deliveryAddress=String(body.delivery_address||"").trim().slice(0,500);
  const deliveryPhone=String(body.delivery_phone||"").trim().slice(0,40);
  const buyerNote=String(body.buyer_note||"").trim().slice(0,500);
  const deliveryFee=Number(body.delivery_fee||0);
  if(!/^[0-9a-f-]{36}$/i.test(listingId)||quantity!==1||!deliveryAddress||!deliveryPhone||
     !Number.isSafeInteger(deliveryFee)||deliveryFee<0||deliveryFee>10000000){
   return Response.json({error:"အော်ဒါအချက်အလက် မပြည့်စုံပါ။"},{status:400,headers:cors});
  }
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:allowed,error:rateError}=await admin.rpc("consume_edge_rate_limit",{p_scope:"marketplace_order",p_subject:authData.user.id,p_limit:5,p_window_seconds:900});
  if(rateError)throw rateError;
  if(!allowed)return Response.json({error:"အော်ဒါတင်မှု အကြိမ်များလွန်းနေပါသည်။ ၁၅ မိနစ်ခန့်စောင့်ပါ။"},{status:429,headers:cors});
  const {data,resultError}=await admin.rpc("service_create_marketplace_trade",{
   p_actor_id:authData.user.id,
   p_listing_id:listingId,
   p_quantity:quantity,
   p_delivery_address:deliveryAddress,
   p_delivery_phone:deliveryPhone,
   p_buyer_note:buyerNote||null,
   p_delivery_fee:deliveryFee
  }).then(r=>({data:r.data,resultError:r.error}));
  if(resultError){
   const status=resultError.code==="42501"?403:(resultError.code==="40001"?409:400);
   return Response.json({error:resultError.message||"Marketplace အော်ဒါဖန်တီးမရပါ။"},{status,headers:cors});
  }
  return Response.json(data,{status:201,headers:cors});
 }catch(e){console.error("create-marketplace-trade",e);return Response.json({error:"Marketplace အော်ဒါဖန်တီးရာတွင် အမှားရှိပါသည်။"},{status:500,headers:cors});}
});