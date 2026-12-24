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
  const buyerId=authData.user.id,body=await req.json();
  const listingId=String(body.listing_id||"");
  const quantity=Number(body.quantity);
  const deliveryAddress=String(body.delivery_address||"").trim().slice(0,500);
  const deliveryPhone=String(body.delivery_phone||"").trim().slice(0,40);
  const buyerNote=String(body.buyer_note||"").trim().slice(0,500);
  const deliveryFee=Number(body.delivery_fee||0);
  if(!/^[0-9a-f-]{36}$/i.test(listingId)||!Number.isFinite(quantity)||quantity<=0||quantity>10000||!deliveryAddress||!deliveryPhone||!Number.isSafeInteger(deliveryFee)||deliveryFee<0||deliveryFee>10000000)
   return Response.json({error:"အော်ဒါအချက်အလက် မပြည့်စုံပါ။"},{status:400,headers:cors});
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const [{data:buyerKyc,error:bkErr},{data:listing,error:liErr}]=await Promise.all([
   admin.from("kyc_submissions").select("id").eq("user_id",buyerId).eq("status","approved").order("reviewed_at",{ascending:false}).limit(1).maybeSingle(),
   admin.from("marketplace").select("id,owner_id,title,price,unit,category,status,listing_type,seller_verified").eq("id",listingId).maybeSingle()
  ]);
  if(bkErr)throw bkErr;if(liErr)throw liErr;
  if(!buyerKyc)return Response.json({error:"ဝယ်ယူအော်ဒါတင်ရန် KYC အတည်ပြုချက် လိုအပ်ပါသည်။"},{status:403,headers:cors});
  if(!listing||listing.status!=="active"||listing.listing_type!=="sell"||!listing.seller_verified)
   return Response.json({error:"KYC အတည်ပြုပြီး ရောင်းချနေသော ပစ္စည်းစာရင်း မဟုတ်ပါ။"},{status:409,headers:cors});
  if(listing.owner_id===buyerId)return Response.json({error:"ကိုယ့်ပစ္စည်းကို ကိုယ်ပြန်ဝယ်၍ မရပါ။"},{status:400,headers:cors});
  const {data:sellerKyc,error:skErr}=await admin.from("kyc_submissions").select("id").eq("user_id",listing.owner_id).eq("status","approved").order("reviewed_at",{ascending:false}).limit(1).maybeSingle();
  if(skErr)throw skErr;
  if(!sellerKyc)return Response.json({error:"ရောင်းသူ၏ KYC အတည်ပြုချက် မရှိသေးပါ။"},{status:409,headers:cors});
  const unitPrice=Number(listing.price||0);
  const itemTotal=Math.round(unitPrice*quantity*100)/100;
  const total=itemTotal+deliveryFee;
  if(!Number.isSafeInteger(itemTotal)||itemTotal<100||!Number.isSafeInteger(total)||total>100000000)
   return Response.json({error:"အော်ဒါငွေပမာဏ မမှန်ကန်ပါ။"},{status:400,headers:cors});
  const orderNo="MB-"+new Date().toISOString().slice(0,10).replaceAll("-","")+"-"+crypto.randomUUID().slice(0,8).toUpperCase();
  const {data:trade,error:tradeErr}=await admin.from("marketplace_trade_orders").insert({
   order_no:orderNo,listing_id:listingId,buyer_id:buyerId,seller_id:listing.owner_id,quantity,unit_price:unitPrice,
   item_total:itemTotal,delivery_fee:deliveryFee,platform_fee:0,total_amount:total,currency:"MMK",
   status:"awaiting_payment",delivery_address:deliveryAddress,delivery_phone:deliveryPhone,buyer_note:buyerNote||null
  }).select("id,order_no,status,total_amount,currency").single();
  if(tradeErr)throw tradeErr;
  const purpose=String(listing.category||"").toLowerCase().includes("honey")?"honey_sale":"equipment_purchase";
  const {data:payment,error:paymentErr}=await admin.from("payment_orders").insert({
   order_no:"PAY-"+orderNo,buyer_id:buyerId,seller_id:listing.owner_id,purpose,description:"Marketplace: "+String(listing.title).slice(0,130),
   amount:total,currency:"MMK",status:"pending",metadata:{source:"marketplace_escrow",marketplace_trade_order_id:trade.id,listing_id:listingId,quantity}
  }).select("id").single();
  if(paymentErr){await admin.from("marketplace_trade_orders").delete().eq("id",trade.id);throw paymentErr;}
  const {error:linkErr}=await admin.from("marketplace_trade_orders").update({payment_order_id:payment.id}).eq("id",trade.id);
  if(linkErr){await admin.from("payment_orders").delete().eq("id",payment.id);await admin.from("marketplace_trade_orders").delete().eq("id",trade.id);throw linkErr;}
  // Reserve this listing for one active trade to prevent concurrent buyers from purchasing the same listing.
  const {data:reserved,error:reserveErr}=await admin.from("marketplace").update({status:"reserved"}).eq("id",listingId).eq("status","active").select("id").maybeSingle();
  if(reserveErr||!reserved){
   await admin.from("payment_orders").delete().eq("id",payment.id);
   await admin.from("marketplace_trade_orders").delete().eq("id",trade.id);
   if(reserveErr)throw reserveErr;
   return Response.json({error:"ဤပစ္စည်းကို အခြားဝယ်သူက အရင်မှာယူထားပါသည်။"},{status:409,headers:cors});
  }
  await admin.from("marketplace_trade_events").insert({trade_order_id:trade.id,actor_id:buyerId,event_type:"order_created",from_status:null,to_status:"awaiting_payment",note:"Buyer created a marketplace order; listing reserved for this trade."});
  return Response.json({success:true,trade_order:trade,payment_order_id:payment.id,message:"အော်ဒါဖန်တီးပြီးပါပြီ။ ငွေပေးချေမှုကို လက်ခံရရှိကြောင်း စစ်ဆေးအတည်ပြုပြီးမှ ပစ္စည်းပို့ဆောင်မှု စတင်နိုင်ပါမည်။"},{status:201,headers:cors});
 }catch(e){console.error("create-marketplace-trade",e);return Response.json({error:"Marketplace အော်ဒါဖန်တီးရာတွင် အမှားရှိပါသည်။"},{status:500,headers:cors});}
});