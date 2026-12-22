import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

const allowedOrigin = Deno.env.get("APP_ALLOWED_ORIGIN") ?? "https://miguelcustodio9.github.io";
const headers = {
  "access-control-allow-origin": allowedOrigin,
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "content-type": "application/json",
  vary: "Origin",
};
const respond = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return request.headers.get("origin") === allowedOrigin
      ? new Response("ok", { headers })
      : new Response(null, { status: 403 });
  }
  if (request.method !== "POST" || request.headers.get("origin") !== allowedOrigin) {
    return respond(403, { error: "Pedido não autorizado." });
  }

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!token || !url || !anonKey || !serviceRoleKey) {
    return respond(401, { error: "Sessão inválida ou serviço não configurado." });
  }

  const authClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return respond(401, { error: "Sessão inválida." });

  const admin = createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("status").eq("id", authData.user.id).maybeSingle();
  if (profileError || !profile || profile.status !== "ativo") {
    return respond(403, { error: "Apenas contas ativas podem gerir as notificações deste dispositivo." });
  }

  let payload: { action?: unknown; endpoint?: unknown; p256dh?: unknown; auth?: unknown };
  try { payload = await request.json(); } catch { return respond(400, { error: "Pedido inválido." }); }
  const action = payload.action;
  const endpoint = typeof payload.endpoint === "string" ? payload.endpoint.trim() : "";
  let parsedEndpoint: URL;
  try { parsedEndpoint = new URL(endpoint); } catch { return respond(400, { error: "Subscrição inválida." }); }
  if (parsedEndpoint.protocol !== "https:" || endpoint.length > 2048) {
    return respond(400, { error: "Endereço da subscrição inválido." });
  }

  if (action === "unregister") {
    const { data: existing, error: lookupError } = await admin.from("push_subscriptions")
      .select("profile_id").eq("endpoint", endpoint).maybeSingle();
    if (lookupError) return respond(500, { error: "Não foi possível verificar a subscrição deste dispositivo." });
    if (!existing || existing.profile_id !== authData.user.id) {
      return respond(404, { error: "Este dispositivo não está associado à conta atual." });
    }
    const { error } = await admin.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("profile_id", authData.user.id);
    if (error) {
      console.error("Erro ao remover subscrição push:", error.message);
      return respond(500, { error: "Não foi possível desativar as notificações deste dispositivo." });
    }
    return respond(200, { message: "Subscrição removida deste dispositivo." });
  }

  if (action !== "register") return respond(400, { error: "Operação desconhecida." });
  const p256dh = typeof payload.p256dh === "string" ? payload.p256dh : "";
  const auth = typeof payload.auth === "string" ? payload.auth : "";
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,100}$/.test(auth)) {
    return respond(400, { error: "Chaves da subscrição inválidas." });
  }

  const { data: existing, error: lookupError } = await admin.from("push_subscriptions")
    .select("p256dh,auth").eq("endpoint", endpoint).maybeSingle();
  if (lookupError) return respond(500, { error: "Não foi possível verificar a subscrição existente." });
  if (existing && (existing.p256dh !== p256dh || existing.auth !== auth)) {
    return respond(409, { error: "A subscrição não corresponde às credenciais deste dispositivo." });
  }
  const { error: saveError } = await admin.from("push_subscriptions").upsert({
    profile_id: authData.user.id,
    endpoint,
    p256dh,
    auth,
    updated_at: new Date().toISOString(),
  }, { onConflict: "endpoint" });
  if (saveError) {
    console.error("Erro ao associar subscrição push à conta atual:", saveError.message);
    return respond(500, { error: "Não foi possível associar as notificações a esta conta." });
  }
  return respond(200, { message: "Dispositivo associado à conta atual." });
});
