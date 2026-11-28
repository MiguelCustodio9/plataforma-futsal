import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

const allowedOrigin = Deno.env.get("APP_ALLOWED_ORIGIN") ?? "https://miguelcustodio9.github.io";
const corsHeaders = {
  "access-control-allow-origin": allowedOrigin,
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "content-type": "application/json",
  vary: "Origin",
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

type AccountStatus = "ativo" | "convite_pendente" | "suspenso" | "arquivado";
const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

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
  if (!token || !supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(401, { error: "Sessão inválida ou serviço não configurado." });
  }

  const authClient = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return respond(401, { error: "Sessão inválida." });

  const managerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: manager, error: managerError } = await managerClient.from("profiles")
    .select("role, status").eq("id", authData.user.id).maybeSingle();
  if (managerError || !manager || manager.status !== "ativo" ||
      !["administrador_principal", "treinador_principal"].includes(manager.role)) {
    return respond(403, { error: "Apenas o Administrador Principal e o Treinador Principal com conta ativa podem executar esta operação." });
  }

  let payload: { action?: unknown; targetProfileId?: unknown; status?: unknown; displayName?: unknown; email?: unknown; staffMemberId?: unknown };
  try { payload = await request.json(); } catch { return respond(400, { error: "Pedido inválido." }); }

  // O Treinador Principal só pode usar este endpoint para reenviar convites
  // de outros Treinadores Principais. Todas as restantes operações globais
  // continuam exclusivas do Administrador Principal.
  if (manager.role === "treinador_principal" && payload.action !== "resend_trainer_invite") {
    return respond(403, { error: "O Treinador Principal só pode reenviar convites de outros Treinadores Principais nesta secção." });
  }

  if (payload.action === "list_unlinked_staff") {
    const { data: members, error: membersError } = await admin.from("staff_members")
      .select("id, name, full_name, email, staff_member_roles(role_name)")
      .is("profile_id", null)
      .neq("status", "arquivado")
      .order("full_name", { ascending: true });
    if (membersError) {
      console.error("Erro ao listar fichas Staff sem conta:", membersError.message);
      return respond(500, { error: "Não foi possível carregar as fichas Staff disponíveis." });
    }
    return respond(200, {
      staff: (members ?? []).map((member) => ({
        id: member.id,
        name: member.name,
        full_name: member.full_name,
        email: member.email,
        roles: (member.staff_member_roles ?? []).map((role: { role_name: string }) => role.role_name),
      })),
    });
  }

  if (payload.action === "create_trainer_principal") {
    const displayName = typeof payload.displayName === "string" ? payload.displayName.trim() : "";
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    if (!displayName || displayName.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
      return respond(400, { error: "Indica um nome e um endereço de email válido." });
    }

    // A ficha é escolhida explicitamente na Gestão de acessos.
    // Sem seleção, só criamos uma nova se não existir já uma ficha com o mesmo email.
    const selectedStaffId = isUuid(payload.staffMemberId) ? payload.staffMemberId : null;
    let existingStaff: { id: string; profile_id: string | null; account_deleted_at: string | null; name: string; full_name: string; email: string } | null = null;
    if (selectedStaffId) {
      const { data: selectedStaff, error: selectedStaffError } = await admin.from("staff_members")
        .select("id, profile_id, account_deleted_at, name, full_name, email")
        .eq("id", selectedStaffId)
        .maybeSingle();
      if (selectedStaffError || !selectedStaff) {
        return respond(404, { error: "A ficha Staff selecionada já não está disponível. Atualiza a lista e tenta novamente." });
      }
      if (selectedStaff.profile_id) {
        return respond(409, { error: "A ficha Staff selecionada já está associada a uma conta. Atualiza a lista e escolhe outra ficha." });
      }
      if (selectedStaff.email.toLowerCase() !== email) {
        return respond(409, { error: "O email de acesso tem de corresponder ao email da ficha Staff selecionada." });
      }
      existingStaff = selectedStaff;
    } else {
      const { data: sameEmailStaff, error: existingStaffError } = await admin.from("staff_members")
        .select("id, profile_id, account_deleted_at, name, full_name, email")
        .ilike("email", email)
        .maybeSingle();
      if (existingStaffError) {
        console.error("Erro ao verificar ficha Staff existente:", existingStaffError.message);
        return respond(500, { error: "Não foi possível verificar se já existe uma ficha Staff para este email." });
      }
      if (sameEmailStaff) {
        return respond(409, { error: "Já existe uma ficha Staff com este email. Seleciona essa ficha na lista em vez de criar outra." });
      }
    }

    const temporaryPassword = `${crypto.randomUUID()}A9!`;
    const { data: created, error: inviteError } = await admin.auth.admin.createUser({
      email,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: { display_name: displayName },
      app_metadata: { managed_account: true, first_access_required: true },
    });
    if (inviteError || !created.user) {
      console.error("Erro ao criar conta de Treinador Principal:", inviteError?.message);
      return respond(409, { error: inviteError?.message ?? "Não foi possível criar a conta. Confirma se o email já está associado a outra conta." });
    }

    const invitedUserId = created.user.id;
    const { error: profileError } = await admin.from("profiles").insert({
      id: invitedUserId,
      display_name: displayName,
      role: "treinador_principal",
      status: "convite_pendente",
    });
    if (profileError) {
      await admin.auth.admin.deleteUser(invitedUserId);
      console.error("Erro ao criar perfil de Treinador Principal:", profileError.message);
      return respond(500, { error: "O convite não pôde ser associado ao perfil. O acesso foi invalidado." });
    }

    const sentAt = new Date();
    const staffPayload = {
      profile_id: invitedUserId,
      name: existingStaff?.name ?? displayName,
      full_name: existingStaff?.full_name ?? displayName,
      email,
      status: "convite_enviado" as const,
      invite_sent_at: sentAt.toISOString(),
      invite_expires_at: new Date(sentAt.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      account_deleted_at: null,
    };

    let staffMemberId: string | null = null;
    let staffErrorMessage: string | null = null;
    if (existingStaff) {
      const { data: reusedStaff, error: reuseError } = await admin.from("staff_members")
        .update(staffPayload)
        .eq("id", existingStaff.id)
        .is("profile_id", null)
        .select("id")
        .maybeSingle();
      staffMemberId = reusedStaff?.id ?? null;
      staffErrorMessage = reuseError?.message ?? (staffMemberId ? null : "A ficha Staff deixou de estar disponível para reutilização.");
    } else {
      const { data: newStaff, error: insertError } = await admin.from("staff_members")
        .insert({ ...staffPayload, created_by: authData.user.id })
        .select("id")
        .single();
      staffMemberId = newStaff?.id ?? null;
      staffErrorMessage = insertError?.message ?? (staffMemberId ? null : "A base de dados não devolveu a ficha Staff criada.");
    }

    const rollbackInvite = async (keepStaffRecord: boolean) => {
      if (staffMemberId && existingStaff && keepStaffRecord) {
        await admin.from("staff_members").update({
          profile_id: null,
          status: "convite_expirado",
          account_deleted_at: existingStaff.account_deleted_at,
        }).eq("id", staffMemberId);
      } else if (staffMemberId && !existingStaff) {
        await admin.from("staff_members").delete().eq("id", staffMemberId);
      }
      await admin.from("profiles").delete().eq("id", invitedUserId);
      await admin.auth.admin.deleteUser(invitedUserId);
    };

    if (staffErrorMessage || !staffMemberId) {
      await rollbackInvite(false);
      console.error("Erro ao criar/reutilizar ficha Staff do Treinador Principal:", staffErrorMessage);
      return respond(500, { error: "Não foi possível associar o convite à ficha Staff. O convite foi invalidado; a ficha anterior foi preservada." });
    }

    // Não usar upsert: bases de dados antigas podem não ter a constraint
    // de conflito no esquema PostgREST, apesar da ficha e da função já existirem.
    const { data: existingRole, error: roleReadError } = await admin.from("staff_member_roles")
      .select("id")
      .eq("staff_member_id", staffMemberId)
      .eq("role_name", "Treinador Principal")
      .maybeSingle();
    if (roleReadError) {
      await rollbackInvite(true);
      console.error("Erro ao consultar função de Treinador Principal:", roleReadError);
      return respond(500, {
        error: "Não foi possível verificar a função de Treinador Principal.",
        diagnostic: [roleReadError.code, roleReadError.message, roleReadError.details, roleReadError.hint].filter(Boolean).join(" — "),
      });
    }
    if (!existingRole) {
      const { error: roleInsertError } = await admin.from("staff_member_roles").insert({
        staff_member_id: staffMemberId,
        role_name: "Treinador Principal",
      });
      if (roleInsertError && roleInsertError.code !== "23505") {
        await rollbackInvite(true);
        console.error("Erro ao atribuir função de Treinador Principal:", roleInsertError);
        return respond(500, {
          error: "Não foi possível atribuir a função de Treinador Principal.",
          diagnostic: [roleInsertError.code, roleInsertError.message, roleInsertError.details, roleInsertError.hint].filter(Boolean).join(" — "),
        });
      }
    }

    const { error: auditError } = await admin.from("platform_access_audit").insert({
      target_profile_id: invitedUserId,
      actor_profile_id: authData.user.id,
      event_type: "account_created",
      previous_status: null,
      new_status: "convite_pendente",
    });
    if (auditError) {
      await rollbackInvite(true);
      console.error("Erro ao auditar criação do convite; conta revertida:", auditError.message);
      return respond(500, { error: "Não foi possível concluir o registo de auditoria. O convite foi invalidado e a ficha foi preservada." });
    }
    return respond(200, { message: "Conta de Treinador Principal criada. A pessoa já pode definir a palavra-passe no primeiro acesso." });
  }

  if (payload.action === "resend_trainer_invite") {
    if (!isUuid(payload.targetProfileId)) return respond(400, { error: "Conta de Treinador Principal inválida." });
    const targetProfileId = payload.targetProfileId;
    const { data: target, error: targetError } = await admin.from("profiles")
      .select("id, display_name, role, status")
      .eq("id", targetProfileId).maybeSingle();
    if (targetError || !target) return respond(404, { error: "Conta não encontrada." });
    if (target.role !== "treinador_principal" || target.status !== "convite_pendente") {
      return respond(409, { error: "Só é possível reenviar convites pendentes de Treinador Principal." });
    }

    const { data: staffMember, error: staffError } = await admin.from("staff_members")
      .select("id, name, full_name, email, status")
      .eq("profile_id", targetProfileId).maybeSingle();
    if (staffError || !staffMember) return respond(409, { error: "Não foi encontrada a ficha Staff associada a esta conta." });

    const { data: existingAuth, error: existingAuthError } = await admin.auth.admin.getUserById(targetProfileId);
    if (existingAuthError || !existingAuth.user) return respond(502, { error: "Não foi possível validar o convite atual." });
    const email = existingAuth.user.email ?? staffMember.email;
    if (!email || email.toLowerCase() !== staffMember.email.toLowerCase()) {
      return respond(409, { error: "O email da conta não corresponde ao email da ficha Staff." });
    }

    // A validação do OTP de convite confirma o email antes da definição da
    // palavra-passe. Se a conta continuar pendente, reenviar um código de
    // recuperação permite retomar a ativação sem apagar a conta existente.
    if (existingAuth.user.email_confirmed_at) {
      const { error: activationError } = await authClient.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: "https://miguelcustodio9.github.io/plataforma-futsal/" },
      });
      if (activationError) {
        console.error("Erro ao enviar código de ativação para Treinador Principal pendente:", activationError.message);
        return respond(502, { error: "Não foi possível enviar o código de ativação. Tenta novamente mais tarde." });
      }
      const { error: auditError } = await admin.from("platform_access_audit").insert({
        target_profile_id: targetProfileId,
        actor_profile_id: authData.user.id,
        event_type: "account_invite_resent",
        previous_status: "convite_pendente",
        new_status: "convite_pendente",
        details: { method: "activation_otp", email_confirmed: true },
      });
      if (auditError) {
        console.error("Código de ativação enviado, mas falhou a auditoria do reenvio:", auditError.message);
        return respond(500, { error: "O código foi enviado, mas não foi possível concluir o registo de auditoria." });
      }
      return respond(200, { message: "Enviámos um novo código de ativação para definires a palavra-passe e ativares a conta." });
    }

    const { error: deleteOldInviteError } = await admin.auth.admin.deleteUser(targetProfileId);
    if (deleteOldInviteError) return respond(502, { error: "Não foi possível invalidar o convite anterior." });

    const redirectTo = "https://miguelcustodio9.github.io/plataforma-futsal/";
    const { data: invitation, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { display_name: target.display_name, invite_kind: "staff" },
      redirectTo,
    });
    if (inviteError || !invitation.user) {
      await admin.from("staff_members").update({ profile_id: null, status: "convite_expirado" }).eq("id", staffMember.id);
      console.error("Erro ao reenviar convite de Treinador Principal:", inviteError?.message);
      return respond(502, { error: "Não foi possível enviar o novo convite. A ficha foi preservada para permitir nova tentativa através da gestão de Staff." });
    }

    const newUserId = invitation.user.id;
    const { error: profileError } = await admin.from("profiles").insert({
      id: newUserId,
      display_name: target.display_name,
      role: "treinador_principal",
      status: "convite_pendente",
    });
    if (profileError) {
      await admin.auth.admin.deleteUser(newUserId);
      await admin.from("staff_members").update({ profile_id: null, status: "convite_expirado" }).eq("id", staffMember.id);
      console.error("Erro ao criar novo perfil de Treinador Principal:", profileError.message);
      return respond(500, { error: "Não foi possível associar o novo convite. A ficha Staff foi preservada." });
    }

    const sentAt = new Date();
    const { error: memberUpdateError } = await admin.from("staff_members").update({
      profile_id: newUserId,
      status: "convite_enviado",
      invite_sent_at: sentAt.toISOString(),
      invite_expires_at: new Date(sentAt.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }).eq("id", staffMember.id);
    if (memberUpdateError) {
      await admin.from("profiles").delete().eq("id", newUserId);
      await admin.auth.admin.deleteUser(newUserId);
      await admin.from("staff_members").update({ profile_id: null, status: "convite_expirado" }).eq("id", staffMember.id);
      console.error("Erro ao atualizar ficha Staff após reenvio:", memberUpdateError.message);
      return respond(500, { error: "Não foi possível atualizar a ficha Staff. O novo convite foi invalidado." });
    }

    const { error: auditError } = await admin.from("platform_access_audit").insert({
      target_profile_id: newUserId,
      actor_profile_id: authData.user.id,
      event_type: "account_invite_resent",
      previous_status: "convite_pendente",
      new_status: "convite_pendente",
    });
    if (auditError) {
      await admin.from("staff_members").update({ profile_id: null, status: "convite_expirado" }).eq("id", staffMember.id);
      await admin.from("profiles").delete().eq("id", newUserId);
      await admin.auth.admin.deleteUser(newUserId);
      console.error("Erro de auditoria no reenvio; novo convite revertido:", auditError.message);
      return respond(500, { error: "Não foi possível concluir a auditoria. O convite foi invalidado e a ficha foi preservada." });
    }

    return respond(200, { message: "Novo convite de Treinador Principal enviado com sucesso." });
  }

  if (payload.action === "delete_account") {
    if (!isUuid(payload.targetProfileId)) return respond(400, { error: "Conta inválida." });
    const targetProfileId = payload.targetProfileId;
    if (targetProfileId === authData.user.id) {
      return respond(409, { error: "Não podes eliminar a tua própria conta." });
    }

    const { data: target, error: targetError } = await admin.from("profiles")
      .select("id, display_name, role, status").eq("id", targetProfileId).maybeSingle();
    if (targetError || !target) return respond(404, { error: "Conta não encontrada." });
    if (!["staff", "treinador_principal"].includes(target.role)) {
      return respond(409, { error: "Só é possível eliminar contas Staff ou Treinador Principal nesta secção." });
    }

    const { data: staffMember, error: staffError } = await admin.from("staff_members")
      .select("id, profile_id, account_deleted_at, email").eq("profile_id", targetProfileId).maybeSingle();
    if (staffError || !staffMember) {
      return respond(409, { error: "Não foi encontrada a ficha Staff associada. A conta não foi alterada." });
    }

    const deletedAt = new Date().toISOString();
    const { error: detachError } = await admin.from("staff_members").update({
      profile_id: null,
      account_deleted_at: deletedAt,
    }).eq("id", staffMember.id);
    if (detachError) {
      console.error("Não foi possível preservar a ficha antes de eliminar a conta:", detachError.message);
      return respond(500, { error: "Não foi possível preparar a preservação da ficha Staff. A conta mantém-se intacta." });
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(targetProfileId);
    if (deleteError) {
      await admin.from("staff_members").update({
        profile_id: targetProfileId,
        account_deleted_at: staffMember.account_deleted_at,
      }).eq("id", staffMember.id);
      console.error("Erro ao eliminar conta de acesso:", deleteError.message);
      return respond(502, { error: "Não foi possível eliminar a conta. A associação à ficha foi reposta." });
    }

    const { error: auditError } = await admin.from("platform_access_audit").insert({
      target_profile_id: null,
      actor_profile_id: authData.user.id,
      event_type: "account_deleted",
      previous_status: target.status,
      new_status: "arquivado",
      details: { display_name: target.display_name ?? "", email: staffMember.email ?? "" },
    });
    if (auditError) {
      console.error("Conta eliminada, mas falhou a auditoria:", auditError.message);
      return respond(500, { error: "A conta foi eliminada e a ficha preservada, mas o registo de auditoria falhou." });
    }

    return respond(200, { message: "Conta de acesso eliminada. A ficha Staff, as funções e o histórico foram preservados." });
  }

  if (payload.action === "security_overview") {
    const { data: profiles, error: profilesError } = await admin.from("profiles")
      .select("id, display_name, role, status").order("created_at", { ascending: false });
    if (profilesError) {
      console.error("Erro ao obter perfis para segurança:", profilesError.message);
      return respond(500, { error: "Não foi possível carregar o estado das contas." });
    }

    const users: { id: string; email?: string; email_confirmed_at?: string | null; last_sign_in_at?: string | null; banned_until?: string | null }[] = [];
    for (let page = 1; page <= 100; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 });
      if (error) {
        console.error("Erro ao obter utilizadores Auth para segurança:", error.message);
        return respond(502, { error: "Não foi possível obter o estado de autenticação das contas." });
      }
      users.push(...data.users.map((user) => ({
        id: user.id,
        email: user.email ?? "",
        email_confirmed_at: user.email_confirmed_at ?? null,
        last_sign_in_at: user.last_sign_in_at ?? null,
        banned_until: user.banned_until ?? null,
      })));
      if (data.users.length < 100) break;
    }

    const [accessAudit, settingsAudit, staffAudit] = await Promise.all([
      admin.from("platform_access_audit").select("id, target_profile_id, actor_profile_id, event_type, previous_status, new_status, created_at, details").order("created_at", { ascending: false }).limit(100),
      admin.from("platform_settings_audit").select("id, actor_profile_id, setting_key, outcome, created_at").order("created_at", { ascending: false }).limit(100),
      admin.from("staff_account_audit").select("id, staff_member_id, target_auth_user_id, actor_profile_id, event_type, created_at").order("created_at", { ascending: false }).limit(100),
    ]);
    if (accessAudit.error || settingsAudit.error || staffAudit.error) {
      console.error("Erro ao obter registos de atividade:", {
        access: accessAudit.error?.message, settings: settingsAudit.error?.message, staff: staffAudit.error?.message,
      });
      return respond(500, { error: "Não foi possível carregar todos os registos de atividade. Confirma se as migrations de auditoria estão aplicadas." });
    }

    const staffIds = [...new Set((staffAudit.data ?? []).map((row) => row.staff_member_id).filter(Boolean))] as string[];
    const staffNames = new Map<string, string>();
    if (staffIds.length) {
      const { data: members, error: membersError } = await admin.from("staff_members").select("id, name, full_name, email").in("id", staffIds);
      if (membersError) return respond(500, { error: "Não foi possível identificar os elementos Staff nos registos de atividade." });
      for (const member of members ?? []) staffNames.set(member.id, member.full_name || member.name || member.email || "Ficha Staff");
    }

    const profileNames = new Map((profiles ?? []).map((profile) => [profile.id, profile.display_name]));
    const userById = new Map(users.map((user) => [user.id, user]));
    const accounts = (profiles ?? []).map((profile) => {
      const user = userById.get(profile.id);
      return {
        id: profile.id,
        display_name: profile.display_name,
        email: user?.email ?? "",
        role: profile.role,
        status: profile.status,
        email_confirmed: Boolean(user?.email_confirmed_at),
        last_sign_in_at: user?.last_sign_in_at ?? null,
        banned_until: user?.banned_until ?? null,
      };
    });

    const events = [
      ...(accessAudit.data ?? []).map((row) => ({
        id: `access-${row.id}`,
        source: "acessos",
        event_type: row.event_type,
        actor_name: profileNames.get(row.actor_profile_id) ?? "",
        target_name: profileNames.get(row.target_profile_id) ?? row.details?.display_name ?? "",
        detail: row.details?.email ? `Email: ${row.details.email}` : row.previous_status || row.new_status ? `Estado: ${row.previous_status ?? "—"} → ${row.new_status ?? "—"}` : "",
        created_at: row.created_at,
      })),
      ...(settingsAudit.data ?? []).map((row) => ({
        id: `settings-${row.id}`,
        source: "configuracoes",
        event_type: "setting_changed",
        actor_name: profileNames.get(row.actor_profile_id) ?? "",
        target_name: "",
        detail: `Configuração: ${row.setting_key} · ${row.outcome}`,
        created_at: row.created_at,
      })),
      ...(staffAudit.data ?? []).map((row) => ({
        id: `staff-${row.id}`,
        source: "staff",
        event_type: row.event_type,
        actor_name: profileNames.get(row.actor_profile_id) ?? "",
        target_name: row.staff_member_id ? staffNames.get(row.staff_member_id) ?? "" : "",
        detail: row.event_type === "account_deleted" ? "Conta de acesso eliminada; ficha preservada" : "Operação sobre convite Staff",
        created_at: row.created_at,
      })),
    ].sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime()).slice(0, 150);

    return respond(200, { accounts, events });
  }

  if (payload.action === "list") {
    const { data: profiles, error: profilesError } = await admin.from("profiles")
      .select("id, display_name, role, status, created_at")
      .order("created_at", { ascending: false });
    if (profilesError) {
      console.error("Erro ao listar perfis:", profilesError.message);
      return respond(500, { error: "Não foi possível carregar as contas da plataforma." });
    }

    const users: { id: string; email?: string; last_sign_in_at?: string }[] = [];
    for (let page = 1; page <= 100; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 });
      if (error) {
        console.error("Erro ao listar utilizadores Auth:", error.message);
        return respond(502, { error: "Não foi possível obter os emails das contas." });
      }
      users.push(...data.users.map((user) => ({
        id: user.id,
        email: user.email ?? "",
        last_sign_in_at: user.last_sign_in_at ?? "",
      })));
      if (data.users.length < 100) break;
    }

    const { data: staffLinks, error: staffLinksError } = await admin.from("staff_members")
      .select("id, profile_id").not("profile_id", "is", null);
    if (staffLinksError) {
      console.error("Erro ao associar contas às fichas Staff:", staffLinksError.message);
      return respond(500, { error: "Não foi possível associar as contas às respetivas fichas Staff." });
    }
    const staffMemberByProfileId = new Map((staffLinks ?? []).map((member) => [member.profile_id, member.id]));
    const userById = new Map(users.map((user) => [user.id, user]));
    const accounts = (profiles ?? []).map((profile) => {
      const authUser = userById.get(profile.id);
      return {
        id: profile.id,
        display_name: profile.display_name,
        email: authUser?.email ?? "",
        role: profile.role,
        status: profile.status,
        staff_member_id: staffMemberByProfileId.get(profile.id) ?? null,
        created_at: profile.created_at,
        last_sign_in_at: authUser?.last_sign_in_at ?? "",
      };
    });
    return respond(200, { accounts });
  }

  if (payload.action !== "set_status" || !isUuid(payload.targetProfileId) ||
      !["ativo", "suspenso"].includes(String(payload.status))) {
    return respond(400, { error: "Operação ou conta inválida." });
  }

  const targetProfileId = payload.targetProfileId;
  const nextStatus = payload.status as "ativo" | "suspenso";
  if (targetProfileId === authData.user.id) {
    return respond(409, { error: "Não podes suspender ou alterar o estado da tua própria conta." });
  }

  const { data: target, error: targetError } = await admin.from("profiles")
    .select("id, role, status").eq("id", targetProfileId).maybeSingle();
  if (targetError || !target) return respond(404, { error: "Conta não encontrada." });
  if (target.status === nextStatus) return respond(409, { error: "A conta já se encontra nesse estado." });
  if (target.status === "arquivado" || target.status === "convite_pendente") {
    return respond(409, { error: "O estado desta conta não permite esta operação." });
  }

  if (target.role === "administrador_principal" && nextStatus === "suspenso") {
    const { count, error: countError } = await admin.from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "administrador_principal").eq("status", "ativo");
    if (countError || (count ?? 0) <= 1) {
      return respond(409, { error: "Não é possível suspender o último Administrador Principal ativo." });
    }
  }

  const { error: authUpdateError } = await admin.auth.admin.updateUserById(targetProfileId, {
    ban_duration: nextStatus === "suspenso" ? "876000h" : "none",
  });
  if (authUpdateError) {
    console.error("Erro ao atualizar bloqueio Auth:", authUpdateError.message);
    return respond(502, { error: "Não foi possível atualizar o acesso à autenticação." });
  }

  const { error: profileUpdateError } = await admin.from("profiles")
    .update({ status: nextStatus }).eq("id", targetProfileId);
  if (profileUpdateError) {
    await admin.auth.admin.updateUserById(targetProfileId, {
      ban_duration: target.status === "suspenso" ? "876000h" : "none",
    });
    console.error("Erro ao atualizar estado do perfil:", profileUpdateError.message);
    return respond(500, { error: "Não foi possível guardar o novo estado da conta." });
  }

  const { error: auditError } = await admin.from("platform_access_audit").insert({
    target_profile_id: targetProfileId,
    actor_profile_id: authData.user.id,
    event_type: nextStatus === "suspenso" ? "account_suspended" : "account_reactivated",
    previous_status: target.status as AccountStatus,
    new_status: nextStatus,
  });
  if (auditError) {
    console.error("Alteração aplicada, mas a auditoria falhou:", auditError.message);
    return respond(500, { error: "O estado foi alterado, mas não foi possível concluir o registo de auditoria." });
  }

  return respond(200, { message: nextStatus === "suspenso" ? "Conta suspensa." : "Conta reativada." });
});
