import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
Deno.serve(async (req:Request) => {
 if(req.method==="OPTIONS") return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST") return Response.json({error:"Method not allowed"},{status:405,headers:corsHeaders});
 try {
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\\s+/i,"");
  if(!token) return Response.json({error:"Login လိုအပ်ပါသည်။"},{status:401,headers:corsHeaders});
  const url=Deno.env.get("SUPABASE_URL")!, anonKey=Deno.env.get("SUPABASE_ANON_KEY")!, serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const userClient=createClient(url,anonKey,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await userClient.auth.getUser();
  if(userError||!userData.user) return Response.json({error:"Login အတည်ပြုမရပါ။"},{status:401,headers:corsHeaders});
  const body=await req.json(), deviceId=String(body.device_id||"");
  if(!/^[a-zA-Z0-9-]{20,128}$/.test(deviceId)) return Response.json({error:"စက်အမှတ်အသား မမှန်ကန်ပါ။"},{status:400,headers:corsHeaders});
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const userId=userData.user.id, label=String(body.device_label||"Android device").slice(0,120), now=new Date().toISOString();
  const {data:existing,error:lookupError}=await admin.from("account_devices").select("user_id").eq("device_id",deviceId).maybeSingle();
  if(lookupError) throw lookupError;
  if(existing&&existing.user_id!==userId) return Response.json({error:"ဒီဖုန်း/စက်မှာ အခြားအကောင့်တစ်ခုနှင့် ချိတ်ဆက်ထားပြီးဖြစ်ပါသည်။ Owner ထံ ဆက်သွယ်ပါ။",code:"DEVICE_ALREADY_BOUND"},{status:409,headers:corsHeaders});
  if(existing) {
   const {error}=await admin.from("account_devices").update({last_seen_at:now,device_label:label}).eq("device_id",deviceId).eq("user_id",userId);
   if(error) throw error;
  } else {
   const {error}=await admin.from("account_devices").insert({device_id:deviceId,user_id:userId,device_label:label,first_seen_at:now,last_seen_at:now});
   if(error) { if(error.code==="23505") return Response.json({error:"ဒီစက်ကို အခြားအကောင့်တစ်ခုက အသုံးပြုထားပြီးဖြစ်ပါသည်။",code:"DEVICE_ALREADY_BOUND"},{status:409,headers:corsHeaders}); throw error; }
  }
  const ip=req.headers.get("cf-connecting-ip")||req.headers.get("x-real-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||null;
  const lat=Number(body.geo_lat),lng=Number(body.geo_lng),gps=body.location_permission==="granted"&&Number.isFinite(lat)&&lat>=-90&&lat<=90&&Number.isFinite(lng)&&lng>=-180&&lng<=180;
  const {error:auditError}=await admin.from("login_audit").insert({user_id:userId,device_id:deviceId,device_label:label,platform:String(body.platform||"unknown").slice(0,80),user_agent:(req.headers.get("user-agent")||"").slice(0,500),ip_address:ip,geo_lat:gps?lat:null,geo_lng:gps?lng:null,geo_accuracy_m:gps&&Number.isFinite(Number(body.geo_accuracy_m))?Number(body.geo_accuracy_m):null,location_source:gps?"gps":(body.location_permission==="denied"?"gps_denied_ip_only":"ip_only")});
  if(auditError) throw auditError;
  return Response.json({ok:true,location_recorded:gps,location_source:gps?"gps":"ip_only"},{status:200,headers:corsHeaders});
 } catch(error) { console.error("record-login error",error); return Response.json({error:"Login မှတ်တမ်းသိမ်းရာတွင် အမှားရှိပါသည်။"},{status:500,headers:corsHeaders}); }
});