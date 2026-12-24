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
  const {data:owner,error:oe}=await admin.from("app_user_roles").select("user_id").eq("user_id",u.user.id).eq("role","owner").maybeSingle();
  if(oe) throw oe;
  if(!owner) return Response.json({error:"Owner သာ ငွေလက်ခံအကောင့် ပြင်ဆင်နိုင်ပါသည်။"},{status:403,headers:cors});
  const body=await req.json(),provider=String(body.provider||"").trim().toLowerCase();
  if(!["kbzpay","wavepay","aya_pay","cb_pay","bank_transfer","other"].includes(provider)) return Response.json({error:"Payment provider မမှန်ပါ။"},{status:400,headers:cors});
  const displayName=String(body.display_name||"").trim().slice(0,80),accountName=String(body.account_name||"").trim().slice(0,100),accountNumber=String(body.account_number||"").trim().slice(0,100),instructions=String(body.instructions||"").trim().slice(0,300),enabled=body.enabled!==false;
  if(!displayName||!accountName||!accountNumber) return Response.json({error:"ပြသမည့်အမည်၊ အကောင့်ပိုင်ရှင်အမည်နှင့် အကောင့်နံပါတ် လိုအပ်ပါသည်။"},{status:400,headers:cors});
  const {data,error}=await admin.from("payment_provider_settings").upsert({provider,enabled,display_name:displayName,supported_methods:[displayName],public_config:{account_name:accountName,account_number:accountNumber,instructions,manual:true},updated_at:new Date().toISOString()},{onConflict:"provider"}).select("provider,enabled,display_name,supported_methods,public_config,updated_at").single();
  if(error) throw error;
  return Response.json({success:true,provider:data},{headers:cors});
 }catch(e){console.error("save-manual-payment-method",e);return Response.json({error:"ငွေလက်ခံအကောင့် သိမ်းဆည်းရာတွင် အမှားရှိပါသည်။"},{status:500,headers:cors});}
});