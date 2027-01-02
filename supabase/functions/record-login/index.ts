import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Login လိုအပ်ပါသည်။" }, { status: 401, headers: corsHeaders });

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return Response.json({ error: "Login အတည်ပြုမရပါ။" }, { status: 401, headers: corsHeaders });

    const body = await req.json();
    const deviceId = String(body.device_id || "");
    if (!/^[a-zA-Z0-9-]{20,128}$/.test(deviceId)) {
      return Response.json({ error: "စက်အမှတ်အသား မမှန်ကန်ပါ။" }, { status: 400, headers: corsHeaders });
    }
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const userId = userData.user.id;
    const { data: allowed, error: rateError } = await admin.rpc("consume_edge_rate_limit", { p_scope: "record_login", p_subject: userId, p_limit: 30, p_window_seconds: 900 });
    if (rateError) throw rateError;
    if (!allowed) return Response.json({ error: "Login မှတ်တမ်းတင်မှု အကြိမ်များလွန်းနေပါသည်။ ခဏစောင့်ပြီး ထပ်လုပ်ပါ။" }, { status: 429, headers: corsHeaders });
    const label = String(body.device_label || "Android device").slice(0, 120);
    const deviceSource = deviceId.startsWith("android-") ? "android_id" : "browser_storage";
    const userAgent = (req.headers.get("user-agent") || "").slice(0, 500);
    const ipText = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
    const { data: existing, error: lookupError } = await admin.from("account_devices").select("user_id").eq("device_id", deviceId).maybeSingle();
    if (lookupError) throw lookupError;
    if (existing && existing.user_id !== userId) {
      return Response.json({ error: "ဒီဖုန်း/စက်မှာ အခြားအကောင့်တစ်ခုနှင့် ချိတ်ဆက်ထားပြီးဖြစ်ပါသည်။ Owner ထံ ဆက်သွယ်ပါ။", code: "DEVICE_ALREADY_BOUND" }, { status: 409, headers: corsHeaders });
    }

    const now = new Date().toISOString();
    if (existing) {
      const { error } = await admin.from("account_devices").update({ last_seen_at: now, device_label: label, device_id_source: deviceSource, last_ip: ipText, last_user_agent: userAgent }).eq("device_id", deviceId).eq("user_id", userId);
      if (error) throw error;
    } else {
      const { error } = await admin.from("account_devices").insert({ device_id: deviceId, user_id: userId, device_label: label, device_id_source: deviceSource, last_ip: ipText, last_user_agent: userAgent, first_seen_at: now, last_seen_at: now });
      if (error) {
        if (error.code === "23505") return Response.json({ error: "ဒီစက်ကို အခြားအကောင့်တစ်ခုက အသုံးပြုထားပြီးဖြစ်ပါသည်။", code: "DEVICE_ALREADY_BOUND" }, { status: 409, headers: corsHeaders });
        throw error;
      }
    }

    const lat = Number(body.geo_lat);
    const lng = Number(body.geo_lng);
    const accuracy = Number(body.geo_accuracy_m);
    const gpsTime = Date.parse(String(body.geo_timestamp || ""));
    const gpsAgeMs = Date.now() - gpsTime;
    let validGps = body.location_permission === "granted"
      && Number.isFinite(lat) && lat >= -90 && lat <= 90
      && Number.isFinite(lng) && lng >= -180 && lng <= 180
      && Number.isFinite(accuracy) && accuracy >= 1 && accuracy <= 1000
      && Number.isFinite(gpsTime) && gpsAgeMs >= -60000 && gpsAgeMs <= 120000;

    // Treat client GPS as untrusted. Reject obvious impossible travel against the
    // user's most recent recorded GPS fix; this is anomaly detection, not attestation.
    let gpsAnomaly = false;
    if (validGps) {
      const { data: previousFix, error: previousError } = await admin
        .from("login_audit")
        .select("geo_lat,geo_lng,geo_timestamp")
        .eq("user_id", userId)
        .not("geo_lat", "is", null)
        .not("geo_lng", "is", null)
        .not("geo_timestamp", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (previousError) throw previousError;
      if (previousFix) {
        const previousTime = Date.parse(String(previousFix.geo_timestamp));
        const elapsedHours = (gpsTime - previousTime) / 3600000;
        if (Number.isFinite(previousTime) && elapsedHours > 0 && elapsedHours <= 24) {
          const toRadians = (value: number) => value * Math.PI / 180;
          const dLat = toRadians(lat - Number(previousFix.geo_lat));
          const dLng = toRadians(lng - Number(previousFix.geo_lng));
          const a = Math.sin(dLat / 2) ** 2
            + Math.cos(toRadians(Number(previousFix.geo_lat)))
            * Math.cos(toRadians(lat)) * Math.sin(dLng / 2) ** 2;
          const distanceKm = 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
          const speedKmh = distanceKm / elapsedHours;
          if (Number.isFinite(speedKmh) && speedKmh > 1200) {
            validGps = false;
            gpsAnomaly = true;
          }
        }
      }
    }
    const { error: auditError } = await admin.from("login_audit").insert({
      user_id: userId,
      device_id: deviceId,
      device_label: label,
      device_id_source: deviceSource,
      platform: String(body.platform || "unknown").slice(0, 80),
      user_agent: userAgent,
      ip_address: ipText,
      geo_lat: validGps ? lat : null,
      geo_lng: validGps ? lng : null,
      geo_accuracy_m: validGps ? accuracy : null,
      geo_timestamp: validGps ? new Date(gpsTime).toISOString() : null,
      geo_attestation: validGps ? "client_unverified" : "not_provided",
      location_source: validGps ? "gps_client_unverified" : (gpsAnomaly ? "gps_anomaly_ip_only" : (body.location_permission === "denied" ? "gps_denied_ip_only" : "ip_only")),
    });
    if (auditError) throw auditError;

    return Response.json({ ok: true, location_recorded: validGps, location_source: validGps ? "gps_client_unverified" : (gpsAnomaly ? "gps_anomaly_ip_only" : "ip_only"), device_id_source: deviceSource, device_attestation: "not_configured" }, { status: 200, headers: corsHeaders });
  } catch (error) {
    console.error("record-login error", error);
    return Response.json({ error: "Login မှတ်တမ်းသိမ်းရာတွင် အမှားရှိပါသည်။" }, { status: 500, headers: corsHeaders });
  }
});