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

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return request.headers.get("origin") === allowedOrigin
      ? new Response("ok", { headers })
      : new Response(null, { status: 403 });
  }
  if (request.method !== "POST" || request.headers.get("origin") !== allowedOrigin) {
    return respond(403, { error: "Pedido não autorizado." });
  }

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!url || !anonKey || !serviceKey) return respond(503, { error: "Serviço de autenticação não configurado." });
  if (!token) return respond(401, { error: "É necessário validar a identidade através do código enviado por email." });

  const authClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user?.email) return respond(401, { error: "Sessão de verificação inválida. Pede um novo código." });

  let payload: { email?: unknown; password?: unknown; confirmPassword?: unknown };
  try { payload = await request.json(); } catch { return respond(400, { error: "Pedido inválido." }); }

  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  const confirmPassword = typeof payload.confirmPassword === "string" ? payload.confirmPassword : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    return respond(400, { error: "Introduz um endereço de email válido." });
  }
  if (password !== confirmPassword) return respond(400, { error: "As palavras-passe não coincidem." });
  if (password.length < 12 || !/[A-ZÀ-Þ]/.test(password) || !/[a-zà-ÿ]/.test(password) ||
      !/\d/.test(password) || !/[^A-Za-zÀ-ÿ0-9]/.test(password)) {
    return respond(400, { error: "A palavra-passe deve ter pelo menos 12 caracteres, incluindo maiúscula, minúscula, número e símbolo." });
  }

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  let targetUser: { id: string; email?: string; app_metadata?: Record<string, unknown> } | null = null;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 });
    if (error) {
      console.error("Falha ao procurar conta para primeiro acesso:", error.message);
      return respond(502, { error: "Não foi possível validar a conta. Tenta novamente." });
    }
    targetUser = data.users.find((user) => user.email?.toLowerCase() === email) ?? null;
    if (targetUser || data.users.length < 100) break;
  }
  if (!targetUser || targetUser.id !== authData.user.id || targetUser.email?.toLowerCase() !== email) {
    return respond(403, { error: "O email não corresponde à identidade confirmada nesta sessão." });
  }
  if (targetUser.app_metadata?.first_access_required !== true) {
    return respond(409, { error: "Esta conta não está marcada para primeiro acesso." });
  }

  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("id, role, status").eq("id", targetUser.id).maybeSingle();
  if (profileError || !profile || !["treinador_principal", "staff", "jogadora"].includes(profile.role)) {
    return respond(404, { error: "Não existe uma conta pendente associada a este email." });
  }
  // Um pedido repetido depois de uma ativação concluída deve ser tratado
  // como sucesso informativo, sem voltar a alterar a palavra-passe.
  if (profile.status === "ativo") {
    return respond(200, {
      message: "Esta conta já foi ativada. Inicia sessão com a palavra-passe que definiste. Se não te recordas, utiliza «Esqueceste-te?» para recuperar o acesso.",
      alreadyActive: true,
    });
  }
  if (targetUser.app_metadata?.first_access_required !== true) {
    return respond(409, { error: "Esta conta não está marcada para primeiro acesso. Utiliza o início de sessão ou a recuperação de palavra-passe." });
  }
  // Apenas contas pendentes podem iniciar a ativação. Uma conta suspensa
  // pelo administrador nunca pode usar o primeiro acesso para reativar-se.
  if (profile.status !== "convite_pendente") {
    return respond(409, { error: "Esta conta já foi ativada ou não está disponível para primeiro acesso." });
  }

  // Reserva atomicamente a ativação. O estado suspenso funciona como bloqueio
  // temporário; pedidos concorrentes deixam de encontrar uma conta pendente.
  const { data: claimed, error: claimError } = await admin.from("profiles")
    .update({ status: "suspenso" })
    .eq("id", targetUser.id).eq("status", "convite_pendente")
    .select("id").maybeSingle();
  if (claimError || !claimed) return respond(409, { error: "Esta conta já está a ser ativada. Aguarda um momento e tenta novamente." });

  const { error: passwordError } = await admin.auth.admin.updateUserById(targetUser.id, {
    password,
    email_confirm: true,
  });
  if (passwordError) {
    await admin.from("profiles").update({ status: "convite_pendente" })
      .eq("id", targetUser.id).eq("status", "suspenso");
    console.error("Falha ao definir palavra-passe no primeiro acesso:", passwordError.message);
    return respond(502, { error: "Não foi possível guardar a palavra-passe. Tenta novamente." });
  }

  if (profile.role === "staff" || profile.role === "treinador_principal") {
    const { error: staffActivateError } = await admin.from("staff_members")
      .update({ status: "ativo" }).eq("profile_id", targetUser.id);
    if (staffActivateError) {
      await admin.from("profiles").update({ status: "convite_pendente" })
        .eq("id", targetUser.id).eq("status", "suspenso");
      console.error("Falha ao atualizar estado da ficha Staff:", staffActivateError.message);
      return respond(500, { error: "A ativação da ficha Staff não ficou concluída. Tenta novamente." });
    }
  }

  const { error: profileActivateError } = await admin.from("profiles")
    .update({ status: "ativo" }).eq("id", targetUser.id).eq("status", "suspenso");
  if (profileActivateError) {
    if (profile.role === "staff" || profile.role === "treinador_principal") {
      await admin.from("staff_members").update({ status: "pendente" }).eq("profile_id", targetUser.id);
    }
    await admin.from("profiles").update({ status: "convite_pendente" })
      .eq("id", targetUser.id).eq("status", "suspenso");
    console.error("Falha ao ativar perfil após primeiro acesso:", profileActivateError.message);
    return respond(500, { error: "A ativação não ficou concluída. Tenta novamente." });
  }

  const { data: refreshedUser } = await admin.auth.admin.getUserById(targetUser.id);
  const currentAppMetadata = refreshedUser.user?.app_metadata ?? {};
  const { error: metadataError } = await admin.auth.admin.updateUserById(targetUser.id, {
    app_metadata: { ...currentAppMetadata, first_access_required: false },
  });
  if (metadataError) console.error("Conta ativada, mas não foi possível limpar o marcador de primeiro acesso:", metadataError.message);

  const { error: auditError } = await admin.from("platform_access_audit").insert({
    target_profile_id: targetUser.id,
    actor_profile_id: targetUser.id,
    event_type: "account_activated",
    previous_status: "convite_pendente",
    new_status: "ativo",
    details: { method: "first_access_password_setup" },
  });
  if (auditError) console.error("Conta ativada, mas falhou a auditoria:", auditError.message);

  return respond(200, { message: "Palavra-passe definida. A conta está ativa. Já podes iniciar sessão." });
});
