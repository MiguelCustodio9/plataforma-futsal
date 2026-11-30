import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

const allowedOrigin = Deno.env.get("APP_ALLOWED_ORIGIN") ?? "https://miguelcustodio9.github.io";
const headers = {
  "access-control-allow-origin": allowedOrigin,
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "content-type": "application/json",
  vary: "Origin",
};
const respond = (status: number, body: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers });
const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return request.headers.get("origin") === allowedOrigin ? new Response("ok", { headers }) : new Response(null, { status: 403 });
  }
  if (request.method !== "POST" || request.headers.get("origin") !== allowedOrigin) return respond(403, { error: "Pedido não autorizado." });

  const tokenHeader = request.headers.get("authorization") ?? "";
  const token = tokenHeader.startsWith("Bearer ") ? tokenHeader.slice(7) : "";
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!token || !url || !anonKey || !serviceKey) return respond(401, { error: "Sessão inválida ou serviço não configurado." });

  const auth = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await auth.auth.getUser(token);
  if (authError || !authData.user) return respond(401, { error: "Sessão inválida." });

  const managerClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: manager, error: managerError } = await managerClient.from("profiles")
    .select("role, status").eq("id", authData.user.id).maybeSingle();
  if (managerError || !manager || manager.role !== "treinador_principal" || manager.status !== "ativo") {
    return respond(403, { error: "Apenas um Treinador Principal com conta ativa pode criar contas Staff." });
  }

  let payload: { staffMemberId?: unknown };
  try { payload = await request.json(); } catch { return respond(400, { error: "Pedido inválido." }); }
  if (!isUuid(payload.staffMemberId)) return respond(400, { error: "Ficha Staff inválida." });

  const { data: member, error: memberError } = await admin.from("staff_members")
    .select("id, name, email, status, profile_id").eq("id", payload.staffMemberId).maybeSingle();
  if (memberError || !member) return respond(404, { error: "Ficha Staff não encontrada." });
  if (member.profile_id) return respond(409, { error: "Esta ficha já tem uma conta associada." });
  if (member.status !== "pendente") return respond(409, { error: "A ficha tem de estar pendente e sem conta associada." });

  const temporaryPassword = `${crypto.randomUUID()}A9!`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: member.email,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: { display_name: member.name },
    app_metadata: { managed_account: true, first_access_required: true },
  });
  if (createError || !created.user) {
    console.error("Erro ao criar conta Staff:", createError?.message);
    return respond(409, { error: "Não foi possível criar a conta. Confirma se o email já está associado a outra conta." });
  }

  const userId = created.user.id;
  const { error: profileError } = await admin.from("profiles").insert({
    id: userId, display_name: member.name, role: "staff", status: "convite_pendente",
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(userId);
    console.error("Erro ao criar perfil Staff:", profileError.message);
    return respond(500, { error: "Não foi possível associar a conta à ficha Staff. A conta criada foi anulada." });
  }

  const { data: linked, error: linkError } = await admin.from("staff_members")
    .update({ profile_id: userId, status: "pendente", invite_sent_at: null, invite_expires_at: null })
    .eq("id", member.id).is("profile_id", null).eq("status", "pendente").select("id").maybeSingle();
  if (linkError || !linked) {
    await admin.from("profiles").delete().eq("id", userId);
    await admin.auth.admin.deleteUser(userId);
    console.error("Erro ao associar conta à ficha:", linkError?.message ?? "Ficha alterada entretanto.");
    return respond(409, { error: "A ficha foi alterada entretanto. Atualiza a lista e tenta novamente." });
  }

  return respond(200, { message: "Conta criada e associada à ficha Staff existente. A pessoa já pode definir a palavra-passe em «Primeiro acesso»." });
});
