import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const body = await req.json().catch(() => ({}));
    if (body.confirmation !== "DELETE_MY_ACCOUNT") {
      return new Response(JSON.stringify({ error: "Explicit account deletion confirmation required" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) throw new Error("Server auth configuration is incomplete");

    const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return new Response(JSON.stringify({ error: "Session is invalid or expired. Please sign in again." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    // Require a recent authenticated session before irreversible deletion.
    const tokenPayload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    const authTime = Number(tokenPayload.auth_time || 0);
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!authTime || authTime > nowSeconds + 60 || nowSeconds - authTime > 600) {
      return new Response(JSON.stringify({ error: "အကောင့်ဖျက်ရန် လုံခြုံရေးအတွက် ၁၀ မိနစ်အတွင်း ပြန်လည် Login ဝင်ပြီးမှ ထပ်လုပ်ပါ။" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const userId = user.id;

    // Preserve financial and administrative audit references; block deletion rather than partially deleting data.
    const restrictedRefs = [
      ["payment_orders", "buyer_id"], ["payment_orders", "seller_id"],
      ["payment_refunds", "requested_by"], ["membership_subscriptions", "user_id"],
      ["marketplace_trade_orders", "buyer_id"], ["marketplace_trade_orders", "seller_id"],
      ["marketplace_escrow_payouts", "recorded_by"], ["marketplace_escrow_payouts", "seller_id"],
      ["audit_logs", "admin_id"], ["announcements", "created_by"],
      ["admin_data_permissions", "granted_by"]
    ];
    for (const [table, column] of restrictedRefs) {
      const { count, error } = await admin.from(table).select("*", { count: "exact", head: true }).eq(column, userId);
      if (error) throw new Error(table + " deletion preflight failed: " + error.message);
      if ((count || 0) > 0) {
        return new Response(JSON.stringify({ error: "ငွေကြေး/စီမံခန့်ခွဲမှု မှတ်တမ်းများနှင့် ချိတ်ဆက်နေသောကြောင့် အကောင့်ကို အလိုအလျောက်ဖျက်၍ မရပါ။ Owner/Support ထံ ဆက်သွယ်ပါ။" }), { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const removeStorageFolder = async (bucket: string, folder: string): Promise<void> => {
      const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 1000 });
      if (error) {
        if (/not found|does not exist/i.test(error.message)) return;
        throw new Error("Storage listing failed: " + error.message);
      }
      const files: string[] = [];
      for (const item of data || []) {
        const path = folder ? folder + "/" + item.name : item.name;
        if (item.id === null) await removeStorageFolder(bucket, path);
        else files.push(path);
      }
      if (files.length) {
        const { error: removeError } = await admin.storage.from(bucket).remove(files);
        if (removeError) throw new Error("Storage cleanup failed: " + removeError.message);
      }
    };

    await removeStorageFolder("bee-media", userId);
    await removeStorageFolder("kyc-documents", userId);

    const removeRows = async (table: string, column: string) => {
      const { error } = await admin.from(table).delete().eq(column, userId);
      if (error) throw new Error(table + " cleanup failed: " + error.message);
    };

    await removeRows("community_comments", "author_id");
    await removeRows("community_reactions", "user_id");
    await removeRows("community_posts", "author_id");
    await removeRows("videos", "uploader_id");
    await removeRows("marketplace", "owner_id");
    await removeRows("hive_inspections", "owner_id");
    await removeRows("apiaries", "owner_id");
    await removeRows("honey_harvests", "owner_id");
    await removeRows("honey_prices", "recorded_by");
    await removeRows("announcement_reads", "user_id");
    await removeRows("announcements", "created_by");
    await removeRows("app_user_roles", "user_id");

    const { error: reportedError } = await admin.from("reports").delete().eq("reported_user_id", userId);
    if (reportedError) throw new Error("reports cleanup failed: " + reportedError.message);
    const { error: reporterError } = await admin.from("reports").delete().eq("reporter_id", userId);
    if (reporterError) throw new Error("reports cleanup failed: " + reporterError.message);

    // Revoke all active sessions before deleting the identity.
    const { error: revokeError } = await admin.auth.admin.signOut(token, "global");
    if (revokeError) throw new Error("Session revocation failed: " + revokeError.message);

    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) throw new Error("Auth account deletion failed: " + deleteError.message);

    return new Response(JSON.stringify({ success: true, message: "Account and associated personal records deleted." }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Account deletion failed" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});