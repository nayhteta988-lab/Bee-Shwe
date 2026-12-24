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
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "").trim();
    if (!token) return Response.json({ error: "Login လိုအပ်ပါသည်။" }, { status: 401, headers: cors });
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) throw new Error("Server configuration missing");
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Login သက်တမ်းကုန်နေပါသည်။" }, { status: 401, headers: cors });
    const body = await req.json();
    const orderId = String(body.order_id || "");
    const amount = Number(body.amount);
    const reason = String(body.reason || "").trim().slice(0, 500);
    if (!/^[0-9a-f-]{36}$/i.test(orderId) || !Number.isSafeInteger(amount) || amount <= 0 || !reason) {
      return Response.json({ error: "Refund အချက်အလက် မမှန်ကန်ပါ။" }, { status: 400, headers: cors });
    }
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: order, error: orderError } = await admin.from("payment_orders")
      .select("id,buyer_id,seller_id,amount,currency,status")
      .eq("id", orderId).maybeSingle();
    if (orderError) throw orderError;
    if (!order || (order.buyer_id !== authData.user.id && order.seller_id !== authData.user.id)) {
      return Response.json({ error: "ဒီအော်ဒါကို Refund တောင်းဆိုခွင့် မရှိပါ။" }, { status: 404, headers: cors });
    }
    if (order.status !== "paid" && order.status !== "partially_refunded") {
      return Response.json({ error: "အတည်ပြုပြီးသော အော်ဒါမှသာ Refund တောင်းဆိုနိုင်ပါသည်။" }, { status: 409, headers: cors });
    }
    const { data: refunds, error: refundError } = await admin.from("payment_refunds")
      .select("amount,status").eq("order_id", orderId).in("status", ["requested", "processing", "succeeded"]);
    if (refundError) throw refundError;
    const alreadyRefunded = (refunds || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const remaining = Number(order.amount) - alreadyRefunded;
    if (amount > remaining || remaining <= 0) {
      return Response.json({ error: "ပြန်အမ်းနိုင်သည့် လက်ကျန်ငွေမှာ " + Math.max(0, remaining) + " " + order.currency + " ဖြစ်ပါသည်။" }, { status: 409, headers: cors });
    }
    const { data: refund, error: insertError } = await admin.from("payment_refunds")
      .insert({ order_id: orderId, requested_by: authData.user.id, amount, reason, status: "requested" })
      .select("id,order_id,amount,reason,status,created_at").single();
    if (insertError) throw insertError;
    return Response.json({ success: true, refund, message: "Refund တောင်းဆိုမှုကို မှတ်တမ်းတင်ပြီးပါပြီ။ ငွေပြန်အမ်းပြီးပြီဟု မဆိုလိုသေးပါ။" }, { status: 201, headers: cors });
  } catch (error) {
    console.error("request-payment-refund:", error);
    return Response.json({ error: "Refund တောင်းဆိုမှု ပြုလုပ်ရာတွင် အမှားရှိပါသည်။" }, { status: 500, headers: cors });
  }
});