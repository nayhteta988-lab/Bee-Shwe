import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return Response.json({ error: "Login လိုအပ်ပါသည်။" }, { status: 401, headers: cors });
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) throw new Error("Server configuration missing");
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Login သက်တမ်းကုန်နေပါသည်။" }, { status: 401, headers: cors });
    const body = await req.json();
    const purpose = String(body.purpose || "");
    const allowed = ["membership_fee", "equipment_purchase", "honey_sale", "other"];
    let amount = Number(body.amount);
    let description = String(body.description || "").trim().slice(0, 180);
    let currency = String(body.currency || "MMK");
    const planId = String(body.plan_id || "").trim();
    if (!allowed.includes(purpose)) return Response.json({ error: "အော်ဒါအမျိုးအစား မမှန်ပါ။" }, { status: 400, headers: cors });
    if (planId && purpose !== "membership_fee") return Response.json({ error: "Membership Plan ကို Membership အော်ဒါတွင်သာ အသုံးပြုနိုင်ပါသည်။" }, { status: 400, headers: cors });
    if (!description || !["MMK", "USD"].includes(currency)) return Response.json({ error: "အော်ဒါအချက်အလက် မပြည့်စုံပါ။" }, { status: 400, headers: cors });
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    if (planId) {
      if (!/^[0-9a-f-]{36}$/i.test(planId)) return Response.json({ error: "Membership Plan မမှန်ကန်ပါ။" }, { status: 400, headers: cors });
      const { data: plan, error: planError } = await admin.from("membership_plans").select("id,name,amount,currency,active").eq("id", planId).eq("active", true).maybeSingle();
      if (planError) throw planError;
      if (!plan) return Response.json({ error: "အသုံးပြုနိုင်သော Membership Plan မတွေ့ပါ။" }, { status: 404, headers: cors });
      amount = Number(plan.amount); currency = plan.currency;
      if (!description) description = String(plan.name || "Membership").slice(0,180);
      if (!Number.isSafeInteger(amount) || amount < 100) return Response.json({ error: "Membership Plan ငွေပမာဏ မမှန်ပါ။" }, { status: 400, headers: cors });
    }
    if (!Number.isSafeInteger(amount) || amount < 100 || amount > 100000000) return Response.json({ error: "ငွေပမာဏ မမှန်ပါ။" }, { status: 400, headers: cors });
    if (!description || !["MMK", "USD"].includes(currency)) return Response.json({ error: "အော်ဒါအချက်အလက် မပြည့်စုံပါ။" }, { status: 400, headers: cors });
    const { data: allowed, error: rateError } = await admin.rpc("consume_edge_rate_limit", { p_scope: "payment_order", p_subject: authData.user.id, p_limit: 10, p_window_seconds: 900 });
    if (rateError) throw rateError;
    if (!allowed) return Response.json({ error: "ငွေပေးချေမှုအော်ဒါ ဖန်တီးမှုများလွန်းနေပါသည်။ ခဏစောင့်ပြီး ထပ်လုပ်ပါ။" }, { status: 429, headers: cors });
    const orderNo = "BS-" + new Date().toISOString().slice(0,10).replaceAll("-","") + "-" + crypto.randomUUID().slice(0,8).toUpperCase();
    const { data: order, error } = await admin.from("payment_orders").insert({
      order_no: orderNo, buyer_id: authData.user.id, purpose, description,
      amount, currency, status: "pending",
      metadata: { created_via: "app", payment_gateway_status: "not_configured", ...(planId ? { plan_id: planId } : {}) }
    }).select("id,order_no,purpose,description,amount,currency,status,created_at").single();
    if (error) throw error;
    return Response.json({
      success: true,
      order,
      payment_status: "pending",
      message: "အော်ဒါကို မှတ်တမ်းတင်ပြီးပါပြီ။ ငွေပေးချေမှု Gateway မချိတ်ဆက်ရသေးသဖြင့် ငွေမကောက်ခံရသေးပါ။"
    }, { status: 201, headers: cors });
  } catch (error) {
    console.error("create-payment-order:", error);
    return Response.json({ error: "အော်ဒါဖန်တီးရာတွင် အမှားရှိပါသည်။" }, { status: 500, headers: cors });
  }
});