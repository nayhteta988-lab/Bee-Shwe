import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
  if (req.method !== "POST") return Response.json({error:"Method not allowed"},{status:405,headers:cors});
  try {
    const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"").trim();
    if(!token) return Response.json({error:"Login လိုအပ်ပါသည်။"},{status:401,headers:cors});
    const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:u,error:ue}=await auth.auth.getUser(token);
    if(ue||!u.user) return Response.json({error:"Login သက်တမ်းကုန်နေပါသည်။"},{status:401,headers:cors});
    const body=await req.json();
    const orderId=String(body.order_id||""), method=String(body.payment_method||"").trim().slice(0,40);
    const reference=String(body.transfer_reference||"").trim().slice(0,120);
    const path=String(body.proof_path||"");
    if(!/^[0-9a-f-]{36}$/i.test(orderId)||!method||!reference||!path) return Response.json({error:"ငွေလွှဲအချက်အလက် မပြည့်စုံပါ။"},{status:400,headers:cors});
    if(!path.startsWith(u.user.id+"/"+orderId+"/")||path.includes("..")) return Response.json({error:"Screenshot ဖိုင်လမ်းကြောင်း မမှန်ပါ။"},{status:400,headers:cors});
    const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:allowed,error:rateError}=await admin.rpc("consume_edge_rate_limit",{p_scope:"payment_proof",p_subject:u.user.id,p_limit:10,p_window_seconds:900});
    if(rateError)throw rateError;
    if(!allowed)return Response.json({error:"ငွေလွှဲအထောက်အထား တင်သွင်းမှုများလွန်းနေပါသည်။ ခဏစောင့်ပါ။"},{status:429,headers:cors});
    const {data:duplicate,error:duplicateError}=await admin.from("payment_transactions").select("id").eq("provider","manual").ilike("provider_transaction_id",reference).limit(1).maybeSingle();
    if(duplicateError) throw duplicateError;
    if(duplicate) return Response.json({error:"ဤ Transaction ID ကို ယခင်အော်ဒါတစ်ခုတွင် အသုံးပြုပြီးဖြစ်ပါသည်။ မှန်ကန်သော Transaction ID ကိုစစ်ဆေးပါ။"},{status:409,headers:cors});
    const {data:order,error:oe}=await admin.from("payment_orders").select("id,buyer_id,status").eq("id",orderId).maybeSingle();
    if(oe) throw oe;
    if(!order||order.buyer_id!==u.user.id) return Response.json({error:"ဤအော်ဒါကို တင်သွင်းခွင့်မရှိပါ။"},{status:404,headers:cors});
    if(!["pending","rejected"].includes(order.status)) return Response.json({error:"ဤအော်ဒါအတွက် Screenshot တင်သွင်း၍မရတော့ပါ။"},{status:409,headers:cors});
    const {data:updated,error}=await admin.from("payment_orders").update({payment_method:method,transfer_reference:reference,proof_path:path,submitted_at:new Date().toISOString(),status:"awaiting_review",reviewed_by:null,reviewed_at:null,review_note:null}).eq("id",orderId).eq("buyer_id",u.user.id).in("status",["pending","rejected"]).select("id,order_no,status,submitted_at").maybeSingle();
    if(error) throw error;
    if(!updated) return Response.json({error:"အော်ဒါအခြေအနေ ပြောင်းလဲသွားပါသည်။ ပြန်ဖတ်ပြီး ထပ်ကြိုးစားပါ။"},{status:409,headers:cors});
    return Response.json({success:true,order:updated},{status:200,headers:cors});
  } catch(e) { console.error("submit-payment-proof",e); return Response.json({error:"ငွေပေးချေမှုအထောက်အထား တင်သွင်းရာတွင် အမှားရှိပါသည်။"},{status:500,headers:cors}); }
});