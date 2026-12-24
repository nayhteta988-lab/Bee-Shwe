import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers:cors});
 try{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\\s+/i,"").trim();
  if(!token)return Response.json({error:"Login လိုအပ်ပါသည်။"},{status:401,headers:cors});
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:u,error:ue}=await auth.auth.getUser(token);
  if(ue||!u.user)return Response.json({error:"Login သက်တမ်းကုန်နေပါသည်။"},{status:401,headers:cors});
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:owner,error:oe}=await admin.from("app_user_roles").select("user_id").eq("user_id",u.user.id).eq("role","owner").maybeSingle();
  if(oe)throw oe;if(!owner)return Response.json({error:"Owner သာ ကြားခံငွေလက်ခံအကောင့်ကို စီမံနိုင်ပါသည်။"},{status:403,headers:cors});
  const b=await req.json(),provider=String(b.provider||""),display=String(b.display_name||"").trim().slice(0,100),name=String(b.account_name||"").trim().slice(0,120),number=String(b.account_number||"").trim().slice(0,80),instructions=String(b.instructions||"").trim().slice(0,500),enabled=b.enabled===true;
  if(!["KBZPay","WavePay","AYAPay","CBPay","BankTransfer","Other"].includes(provider)||!display||!name||!number)
   return Response.json({error:"ငွေလက်ခံအကောင့် အချက်အလက် မပြည့်စုံပါ။"},{status:400,headers:cors});
  const {data,error}=await admin.from("marketplace_escrow_accounts").upsert({provider,display_name:display,account_name:name,account_number:number,instructions,enabled,updated_at:new Date().toISOString()},{onConflict:"provider"}).select("provider,enabled,display_name").single();
  if(error)throw error;
  return Response.json({success:true,account:data},{headers:cors});
 }catch(e){console.error("save-marketplace-escrow-account",e);return Response.json({error:"ကြားခံငွေလက်ခံအကောင့် သိမ်းမရပါ။"},{status:500,headers:cors});}
});