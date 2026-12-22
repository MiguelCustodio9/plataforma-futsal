import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

const allowedOrigin = Deno.env.get("APP_ALLOWED_ORIGIN") ?? "https://miguelcustodio9.github.io";
const corsHeaders = {
  "access-control-allow-origin": allowedOrigin,
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "content-type": "application/json",
  vary: "Origin",
};

function respond(status: number, body: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    if (request.headers.get("origin") !== allowedOrigin) return new Response(null, { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST" || request.headers.get("origin") !== allowedOrigin) {
    return respond(403, { error: "Pedido não autorizado." });
  }

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!token || !supabaseUrl || !anonKey || !serviceRoleKey) return respond(401, { error: "Sessão inválida." });

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user || !authData.user.email) return respond(401, { error: "Sessão inválida." });

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const clearFirstAccessFlag = async () => {
    const { data: refreshed, error: readError } = await admin.auth.admin.getUserById(authData.user.id);
    if (readError || !refreshed.user) {
      console.error("Não foi possível consultar os metadados após ativação:", readError?.message);
      return;
    }
    const appMetadata = refreshed.user.app_metadata ?? {};
    if (appMetadata.first_access_required !== true) return;
    const { error: metadataError } = await admin.auth.admin.updateUserById(authData.user.id, {
      app_metadata: { ...appMetadata, first_access_required: false },
    });
    if (metadataError) console.error("Conta ativada, mas não foi possível limpar o marcador de primeiro acesso:", metadataError.message);
  };
  const { data: profile, error: profileReadError } = await admin.from("profiles")
    .select("role, status").eq("id", authData.user.id).maybeSingle();
  if (profileReadError) {
    console.error("Erro ao consultar perfil durante ativação de convite:", profileReadError);
    return respond(500, {
      error: "Não foi possível validar o perfil.",
      diagnostic: [profileReadError.code, profileReadError.message].filter(Boolean).join(" — "),
    });
  }
  // A função também é chamada após recuperação de palavra-passe. Contas que já
  // estão ativas (ou que não são Staff/Treinador Principal) não precisam de ativação.
  if (!profile) {
    return respond(200, { message: "Não existe uma ativação Staff pendente para esta conta." });
  }
  if (!["staff", "treinador_principal", "jogadora"].includes(profile.role)) {
    return respond(200, { message: "A palavra-passe foi atualizada." });
  }
  if (profile.status === "ativo") {
    return respond(200, { message: "A conta já se encontra ativa." });
  }
  if (profile.status !== "convite_pendente") {
    return respond(409, { error: "O estado atual da conta não permite concluir a ativação." });
  }

  if (profile.role === "jogadora") {
    const { data: player, error: playerReadError } = await admin.from("players")
      .select("id").eq("profile_id", authData.user.id).maybeSingle();
    if (playerReadError || !player) {
      console.error("Erro ao validar ficha da jogadora durante ativação:", playerReadError);
      return respond(403, { error: "O convite não está associado a uma ficha de jogadora válida." });
    }
    const { error: playerProfileUpdateError } = await admin.from("profiles")
      .update({ status: "ativo" }).eq("id", authData.user.id).eq("status", "convite_pendente");
    if (playerProfileUpdateError) {
      console.error("Erro ao ativar perfil da jogadora:", playerProfileUpdateError);
      return respond(500, { error: "Não foi possível ativar a conta da jogadora." });
    }
    const { error: auditError } = await admin.from("platform_access_audit").insert({
      target_profile_id: authData.user.id,
      actor_profile_id: authData.user.id,
      event_type: "account_activated",
      previous_status: "convite_pendente",
      new_status: "ativo",
      details: { method: "verified_email_password_setup" },
    });
    if (auditError) console.error("Conta de jogadora ativada, mas falhou a auditoria:", auditError.message);
    await clearFirstAccessFlag();
    return respond(200, { message: "Conta de jogadora ativada." });
  }

  const { data: member, error: memberReadError } = await admin.from("staff_members")
    .select("id, email").eq("profile_id", authData.user.id).maybeSingle();
  if (memberReadError) {
    console.error("Erro ao consultar ficha Staff durante ativação de convite:", memberReadError);
    return respond(500, {
      error: "Não foi possível validar a ficha Staff.",
      diagnostic: [memberReadError.code, memberReadError.message].filter(Boolean).join(" — "),
    });
  }
  if (!member || member.email.toLowerCase() !== authData.user.email.toLowerCase()) {
    return respond(403, { error: "O convite não corresponde a esta conta." });
  }

  const { error: profileUpdateError } = await admin.from("profiles")
    .update({ status: "ativo" }).eq("id", authData.user.id);
  if (profileUpdateError) {
    console.error("Erro ao ativar perfil após convite:", profileUpdateError);
    return respond(500, {
      error: "Não foi possível ativar o perfil.",
      diagnostic: [profileUpdateError.code, profileUpdateError.message, profileUpdateError.details].filter(Boolean).join(" — "),
    });
  }

  const { error: memberUpdateError } = await admin.from("staff_members")
    .update({ status: "ativo" }).eq("id", member.id);
  if (memberUpdateError) {
    console.error("Erro ao ativar ficha Staff após convite:", memberUpdateError);
    await admin.from("profiles").update({ status: "convite_pendente" }).eq("id", authData.user.id);
    return respond(500, {
      error: "Não foi possível concluir a ativação do Staff.",
      diagnostic: [memberUpdateError.code, memberUpdateError.message, memberUpdateError.details].filter(Boolean).join(" — "),
    });
  }

  const { error: auditError } = await admin.from("platform_access_audit").insert({
    target_profile_id: authData.user.id,
    actor_profile_id: authData.user.id,
    event_type: "account_activated",
    previous_status: "convite_pendente",
    new_status: "ativo",
    details: { method: "verified_email_password_setup" },
  });
  if (auditError) console.error("Conta Staff ativada, mas falhou a auditoria:", auditError.message);
  await clearFirstAccessFlag();
  return respond(200, { message: profile.role === "treinador_principal" ? "Conta de Treinador Principal ativada." : "Conta de Staff ativada." });
});
