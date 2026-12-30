import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="POST") return Response.json({error:"Method not allowed"},{status:405,headers:cors});
 try{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"").trim();
  if(!token) return Response.json({error:"Login လိုအပ်ပါသည်။"},{status:401,headers:cors});
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:u,error:ue}=await auth.auth.getUser(token);
  if(ue||!u.user) return Response.json({error:"Login သက်တမ်းကုန်နေပါသည်။"},{status:401,headers:cors});
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const [{data:owner,error:oe},{data:adminRole,error:ae},{data:finance,error:fe}]=await Promise.all([
   admin.from("app_user_roles").select("user_id").eq("user_id",u.user.id).eq("role","owner").maybeSingle(),
   admin.from("app_user_roles").select("user_id").eq("user_id",u.user.id).eq("role","admin").maybeSingle(),
   admin.from("admin_data_permissions").select("admin_id").eq("admin_id",u.user.id).eq("category","finance").maybeSingle()
  ]);
  if(oe) throw oe; if(ae) throw ae; if(fe) throw fe;
  if(!owner&&(!adminRole||!finance)) return Response.json({error:"Finance အတည်ပြုခွင့် မရှိပါ။"},{status:403,headers:cors});
  const body=await req.json(),orderId=String(body.order_id||""),decision=String(body.decision||""),note=String(body.note||"").trim().slice(0,500);
  if(!/^[0-9a-f-]{36}$/i.test(orderId)||!["approve","reject"].includes(decision)) return Response.json({error:"အချက်အလက် မမှန်ကန်ပါ။"},{status:400,headers:cors});
  const {data:order,error:oe2}=await admin.from("payment_orders").select("id,order_no,amount,currency,status,transfer_reference,proof_path,metadata").eq("id",orderId).maybeSingle();
  if(oe2) throw oe2;
  if(!order||order.status!=="awaiting_review") return Response.json({error:"စစ်ဆေးရန်စောင့်ဆိုင်းနေသော အော်ဒါ မရှိပါ။"},{status:409,headers:cors});
  const verifiedBankReference=String(body.verified_bank_reference||"").trim().slice(0,120);
  const verifiedAmount=Number(body.verified_amount);
  const isMarketplaceEscrow=order.metadata?.source==="marketplace_escrow";
  if(decision==="approve"&&isMarketplaceEscrow&&(!verifiedBankReference||!Number.isSafeInteger(verifiedAmount)||verifiedAmount!==Number(order.amount)))
   return Response.json({error:"Marketplace ငွေကို လက်ခံအကောင့်ထဲ တကယ်ဝင်လာကြောင်း စစ်ဆေးပြီး Reference နှင့် အမှန်တကယ်ရရှိသည့် ငွေပမာဏကို ဖြည့်ပါ။"},{status:400,headers:cors});
  if(decision==="reject"){
   if(!note) return Response.json({error:"Reject အကြောင်းပြချက် ထည့်ပါ။"},{status:400,headers:cors});
   const {data:updated,error}=await admin.from("payment_orders").update({status:"rejected",reviewed_by:u.user.id,reviewed_at:new Date().toISOString(),review_note:note}).eq("id",orderId).eq("status","awaiting_review").select("id,order_no,status,review_note").maybeSingle();
   if(error) throw error; if(!updated) return Response.json({error:"အော်ဒါအခြေအနေ ပြောင်းလဲသွားပါသည်။"},{status:409,headers:cors});
   return Response.json({success:true,order:updated},{headers:cors});
  }
  const {data:approved,error:approveError}=await admin.rpc("service_approve_manual_payment",{
   p_order_id:orderId,
   p_actor_id:u.user.id,
   p_verified_bank_reference:verifiedBankReference||null,
   p_verified_amount:Number.isSafeInteger(verifiedAmount)?verifiedAmount:null,
   p_note:note||null
  });
  if(approveError){
   const status=approveError.code==="42501"?403:(approveError.code==="40001"||approveError.code==="23505"?409:400);
   return Response.json({error:approveError.message||"ငွေပေးချေမှု အတည်ပြုမရပါ။"},{status,headers:cors});
  }
  if(!approved?.success) return Response.json({error:"ငွေပေးချေမှု အတည်ပြုမရပါ။"},{status:409,headers:cors});
  return Response.json({success:true,order:{id:approved.order_id,order_no:order.order_no,status:"paid"},receipt_no:approved.receipt_no},{headers:cors});
 }catch(e){console.error("review-manual-payment",e);return Response.json({error:"ငွေပေးချေမှု စစ်ဆေးရာတွင် အမှားရှိပါသည်။"},{status:500,headers:cors});}
});