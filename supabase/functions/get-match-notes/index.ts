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
    .select("role,status").eq("id", authData.user.id).maybeSingle();
  if (profileError || !profile || profile.status !== "ativo" ||
      !["treinador_principal", "staff"].includes(profile.role)) {
    return respond(403, { error: "Não tens permissões para consultar as notas internas dos jogos." });
  }
  let payload: { match_id?: unknown };
  try { payload = await request.json(); } catch { return respond(400, { error: "Pedido inválido." }); }
  const matchId = typeof payload.match_id === "string" ? payload.match_id.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(matchId)) {
    return respond(400, { error: "Identificador do jogo inválido." });
  }
  const { data: match, error: matchError } = await admin.from("competition_matches")
    .select("notes").eq("id", matchId)
    .or("home_is_own_team.eq.true,away_is_own_team.eq.true").maybeSingle();
  if (matchError) {
    console.error("Erro ao consultar notas internas:", matchError.message);
    return respond(500, { error: "Não foi possível carregar as notas deste jogo." });
  }
  if (!match) return respond(404, { error: "Jogo não encontrado." });
  return respond(200, { notes: match.notes ?? null });
});
