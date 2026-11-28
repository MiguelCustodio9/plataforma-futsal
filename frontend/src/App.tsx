import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase, testSupabaseConnection } from "./lib/supabase";
import { PlatformSettings } from "./PlatformSettings";
import { SecurityActivity } from "./SecurityActivity";
import { UsageLimits } from "./UsageLimits";
import { PlayerRoster } from "./PlayerRoster";

const modules = [
  "Plantel", "Staff", "Competições", "Jogos", "Análise", "Treinos",
  "Biblioteca de vídeos", "Perfil da jogadora",
];

const administratorModules = [
  "Gestão de acessos", "Configurações da plataforma",
  "Segurança e atividade", "Utilização e limites",
];

const staffRoles = [
  "Treinador Principal", "Treinador Estagiário", "Treinador Adjunto", "Treinador de GR",
  "Delegado", "Presidente", "Diretor", "Fisioterapeuta", "Massagista", "Enfermeira", "Estagiário",
];

type StaffStatus = "Ativo" | "Convite pendente" | "Convite expirado" | "Suspenso" | "Arquivado";
type StaffMember = {
  id: string;
  profileId: string | null;
  name: string;
  fullName: string;
  email: string;
  birthDate: string;
  roles: string[];
  status: StaffStatus;
  createdAt: string;
  accountDeletedAt: string | null;
};

type StaffDbRow = {
  id: string;
  profile_id: string | null;
  name: string;
  full_name: string;
  email: string;
  birth_date: string | null;
  status: "pendente" | "convite_enviado" | "ativo" | "suspenso" | "convite_expirado" | "arquivado";
  created_at: string;
  account_deleted_at?: string | null;
  staff_member_roles: { role_name: string }[] | null;
};

const statusFromDatabase: Record<StaffDbRow["status"], StaffStatus> = {
  pendente: "Convite pendente",
  convite_enviado: "Convite pendente",
  ativo: "Ativo",
  suspenso: "Suspenso",
  convite_expirado: "Convite expirado",
  arquivado: "Arquivado",
};

const statusToDatabase: Record<StaffStatus, StaffDbRow["status"]> = {
  "Ativo": "ativo",
  "Convite pendente": "pendente",
  "Convite expirado": "convite_expirado",
  "Suspenso": "suspenso",
  "Arquivado": "arquivado",
};

function mapStaffRow(row: StaffDbRow): StaffMember {
  return {
    id: row.id,
    profileId: row.profile_id,
    name: row.name,
    fullName: row.full_name,
    email: row.email,
    birthDate: row.birth_date ?? "",
    roles: (row.staff_member_roles ?? []).map((role) => role.role_name),
    status: statusFromDatabase[row.status],
    createdAt: row.created_at.slice(0, 10),
    accountDeletedAt: row.account_deleted_at ?? null,
  };
}

type AppRole = "administrador_principal" | "treinador_principal" | "staff" | "jogadora";
type UserProfile = { id?: string; displayName: string; role: AppRole; status: string };

const roleLabels: Record<AppRole, string> = {
  administrador_principal: "Administrador Principal",
  treinador_principal: "Treinador Principal",
  staff: "Staff",
  jogadora: "Jogadora",
};

type PlatformAccount = {
  id: string;
  display_name: string;
  email: string;
  role: AppRole;
  status: "ativo" | "convite_pendente" | "suspenso" | "arquivado";
  created_at: string;
  last_sign_in_at: string;
  staff_member_id?: string | null;
};

function AccessManagement({ currentProfileId }: { currentProfileId?: string }) {
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("Todas");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [selectedAccount, setSelectedAccount] = useState<PlatformAccount | null>(null);
  const [nextStatus, setNextStatus] = useState<"ativo" | "suspenso" | null>(null);
  const [busy, setBusy] = useState(false);
  const [showTrainerForm, setShowTrainerForm] = useState(false);
  const [trainerName, setTrainerName] = useState("");
  const [trainerEmail, setTrainerEmail] = useState("");
  const [trainerFormError, setTrainerFormError] = useState("");
  const [availableStaff, setAvailableStaff] = useState<Array<{ id: string; name: string; full_name: string; email: string; roles: string[] }>>([]);
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const [inviteTarget, setInviteTarget] = useState<PlatformAccount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PlatformAccount | null>(null);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("manage-platform-access", {
        body: { action: "list" },
      });
      if (invokeError) throw invokeError;
      if (!data || !Array.isArray(data.accounts)) throw new Error("Resposta inválida do serviço.");
      setAccounts(data.accounts as PlatformAccount[]);
    } catch (loadError) {
      console.error("Erro ao carregar gestão de acessos:", loadError);
      setError("Não foi possível carregar as contas. Confirma se a função de gestão de acessos está publicada e tenta novamente.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadAccounts(); }, [loadAccounts]);

  useEffect(() => {
    if (!showTrainerForm) return;
    let cancelled = false;
    const loadAvailableStaff = async () => {
      setBusy(true);
      setTrainerFormError("");
      try {
        const { data, error: invokeError } = await supabase.functions.invoke("manage-platform-access", {
          body: { action: "list_unlinked_staff" },
        });
        if (invokeError) throw invokeError;
        if (!data || !Array.isArray(data.staff)) throw new Error("Resposta inválida ao carregar fichas Staff.");
        if (!cancelled) setAvailableStaff(data.staff);
      } catch (loadError) {
        console.error("Erro ao carregar fichas Staff disponíveis:", loadError);
        if (!cancelled) setTrainerFormError("Não foi possível carregar as fichas Staff existentes. Podes tentar novamente fechando e reabrindo esta janela.");
      } finally {
        if (!cancelled) setBusy(false);
      }
    };
    void loadAvailableStaff();
    return () => { cancelled = true; };
  }, [showTrainerForm]);

  const filteredAccounts = useMemo(() => accounts.filter((account) => {
    const search = [account.display_name, account.email, roleLabels[account.role]].join(" ").toLocaleLowerCase("pt-PT");
    return search.includes(query.toLocaleLowerCase("pt-PT")) &&
      (roleFilter === "Todas" || account.role === roleFilter) &&
      (statusFilter === "Todos" || account.status === statusFilter);
  }), [accounts, query, roleFilter, statusFilter]);

  const counts = useMemo(() => ({
    total: accounts.length,
    active: accounts.filter((account) => account.status === "ativo").length,
    pending: accounts.filter((account) => account.status === "convite_pendente").length,
    suspended: accounts.filter((account) => account.status === "suspenso").length,
  }), [accounts]);

  const updateAccountStatus = async () => {
    if (!selectedAccount || !nextStatus) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("manage-platform-access", {
        body: { action: "set_status", targetProfileId: selectedAccount.id, status: nextStatus },
      });
      if (invokeError) {
        if (invokeError.context instanceof Response) {
          try {
            const payload = await invokeError.context.clone().json() as { error?: string };
            if (payload.error) throw new Error(payload.error);
          } catch (readError) {
            if (readError instanceof Error && readError.message !== "Unexpected end of JSON input") throw readError;
          }
        }
        throw invokeError;
      }
      setNotice(typeof data?.message === "string" ? data.message : "Estado da conta atualizado.");
      setSelectedAccount(null);
      setNextStatus(null);
      await loadAccounts();
    } catch (updateError) {
      console.error("Erro ao alterar estado da conta:", updateError);
      setError(updateError instanceof Error && updateError.message !== "Edge Function returned a non-2xx status code"
        ? updateError.message
        : "Não foi possível alterar o estado da conta. Tenta novamente.");
    } finally {
      setBusy(false);
    }
  };

  const createTrainerPrincipal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = trainerName.trim();
    const email = trainerEmail.trim().toLocaleLowerCase("pt-PT");
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setTrainerFormError("Confirma o nome e introduz um endereço de email válido.");
      return;
    }
    setBusy(true);
    setError("");
    setTrainerFormError("");
    setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("manage-platform-access", {
        body: { action: "create_trainer_principal", displayName: name, email, staffMemberId: selectedStaffId || null },
      });
      if (invokeError) {
        if (invokeError.context instanceof Response) {
          try {
            const payload = await invokeError.context.clone().json() as { error?: string };
            if (payload.error) throw new Error(payload.error);
          } catch (readError) {
            if (readError instanceof Error && readError.message !== "Unexpected end of JSON input") throw readError;
          }
        }
        throw invokeError;
      }
      setNotice(typeof data?.message === "string" ? data.message : "Convite para Treinador Principal enviado.");
      setTrainerName("");
      setTrainerEmail("");
      setSelectedStaffId("");
      setTrainerFormError("");
      setShowTrainerForm(false);
      await loadAccounts();
    } catch (createError) {
      console.error("Erro ao criar Treinador Principal:", createError);
      setTrainerFormError(createError instanceof Error && createError.message !== "Edge Function returned a non-2xx status code"
        ? createError.message
        : "Não foi possível criar a conta. Confirma se o email já está associado a outra conta e tenta novamente.");
    } finally {
      setBusy(false);
    }
  };

  const deleteAccessAccount = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("manage-platform-access", {
        body: { action: "delete_account", targetProfileId: deleteTarget.id },
      });
      if (invokeError) {
        if (invokeError.context instanceof Response) {
          try {
            const payload = await invokeError.context.clone().json() as { error?: string };
            if (payload.error) throw new Error(payload.error);
          } catch (readError) {
            if (readError instanceof Error && readError.message !== "Unexpected end of JSON input") throw readError;
          }
        }
        throw invokeError;
      }
      setNotice(typeof data?.message === "string" ? data.message : "Conta de acesso eliminada.");
      setDeleteTarget(null);
      await loadAccounts();
    } catch (deleteError) {
      console.error("Erro ao eliminar conta de acesso:", deleteError);
      setError(deleteError instanceof Error && deleteError.message !== "Edge Function returned a non-2xx status code"
        ? deleteError.message
        : "Não foi possível eliminar a conta de acesso. A ficha desportiva deverá permanecer intacta.");
    } finally {
      setBusy(false);
    }
  };

  const resendTrainerInvite = async () => {
    if (!inviteTarget) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const isStaffAccount = inviteTarget.role === "staff";
      const { data, error: invokeError } = isStaffAccount
        ? await supabase.functions.invoke("manage-staff-account", {
            body: { action: "resend_invite", staffMemberId: inviteTarget.staff_member_id },
          })
        : await supabase.functions.invoke("manage-platform-access", {
            body: { action: "resend_trainer_invite", targetProfileId: inviteTarget.id },
          });
      if (invokeError) {
        if (invokeError.context instanceof Response) {
          try {
            const payload = await invokeError.context.clone().json() as { error?: string };
            if (payload.error) throw new Error(payload.error);
          } catch (readError) {
            if (readError instanceof Error && readError.message !== "Unexpected end of JSON input") throw readError;
          }
        }
        throw invokeError;
      }
      setNotice(typeof data?.message === "string" ? data.message : "Novo convite enviado.");
      setInviteTarget(null);
      await loadAccounts();
    } catch (inviteError) {
      console.error("Erro ao reenviar convite:", inviteError);
      setError(inviteError instanceof Error && inviteError.message !== "Edge Function returned a non-2xx status code"
        ? inviteError.message
        : "Não foi possível reenviar o convite. Verifica o estado da conta e a configuração de email.");
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = (status: PlatformAccount["status"]) => ({
    ativo: "Ativa",
    convite_pendente: "Convite pendente",
    suspenso: "Suspensa",
    arquivado: "Arquivada",
  })[status];

  return (
    <div className="content staff-content">
      <div className="staff-heading">
        <div><span className="eyebrow">ADMINISTRAÇÃO PRINCIPAL · CONTAS</span><h2>Gestão de acessos</h2><p>Consulta as contas de todas as áreas e controla o acesso à plataforma.</p></div>
        <div className="staff-heading-actions"><button className="primary-button" onClick={() => { setShowTrainerForm(true); setError(""); }}>+ Criar Treinador Principal</button><button className="secondary-button" onClick={() => void loadAccounts()} disabled={loading}>↻ Atualizar</button></div>
      </div>
      {showTrainerForm && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) { setShowTrainerForm(false); setTrainerFormError(""); } }}>
        <section className="staff-modal trainer-create-modal" role="dialog" aria-modal="true" aria-labelledby="create-trainer-title" aria-describedby="create-trainer-description">
          <div className="modal-heading"><div><span className="eyebrow">ADMINISTRAÇÃO PRINCIPAL · NOVA CONTA</span><h2 id="create-trainer-title">Criar Treinador Principal</h2></div><button className="icon-button" onClick={() => { setShowTrainerForm(false); setTrainerFormError(""); }} aria-label="Fechar" disabled={busy}>×</button></div>
          <div className="trainer-form-intro"><span className="trainer-form-icon" aria-hidden="true">✉</span><p id="create-trainer-description">Preenche os dados da pessoa que vai assumir a gestão desportiva da plataforma. A conta será associada à ficha escolhida ou a uma ficha nova.</p></div>
          <form className="trainer-create-form" onSubmit={(event) => void createTrainerPrincipal(event)} noValidate>
            <div className="trainer-form-section"><span className="trainer-form-step">01</span><div><h3>Ficha Staff</h3><p>Escolhe uma ficha existente ou cria uma nova se a pessoa ainda não estiver registada.</p></div></div>
            <label htmlFor="trainer-staff-record"><span className="trainer-field-label">Ficha Staff</span><select id="trainer-staff-record" value={selectedStaffId} onChange={(event) => {
              const nextId = event.target.value;
              setSelectedStaffId(nextId);
              const selected = availableStaff.find((member) => member.id === nextId);
              if (selected) {
                setTrainerName(selected.full_name || selected.name);
                setTrainerEmail(selected.email);
              } else {
                setTrainerName("");
                setTrainerEmail("");
              }
              setTrainerFormError("");
            }} disabled={busy}>
              <option value="">Criar uma ficha Staff nova</option>
              {availableStaff.map((member) => <option key={member.id} value={member.id}>{member.full_name || member.name} · {member.email}{member.roles.length ? ` · ${member.roles.join(", ")}` : ""}</option>)}
            </select>
            <small>As fichas já associadas a uma conta não aparecem nesta lista. Ao escolher uma ficha, os dados existentes e as funções são preservados.</small></label>
            <div className="trainer-form-section"><span className="trainer-form-step">02</span><div><h3>Dados de acesso</h3><p>Confirma o nome e o email para o convite.</p></div></div>
            <label htmlFor="trainer-display-name"><span className="trainer-field-label">Nome apresentado <span className="required-mark">*</span></span><input id="trainer-display-name" name="displayName" type="text" autoComplete="name" value={trainerName} onChange={(event) => { setTrainerName(event.target.value); setTrainerFormError(""); }} placeholder="Ex.: Ana Silva" required maxLength={120} /></label>
            <label htmlFor="trainer-invite-email"><span className="trainer-field-label">Email de acesso <span className="required-mark">*</span></span><input id="trainer-invite-email" name="email" type="email" inputMode="email" autoComplete="email" value={trainerEmail} onChange={(event) => { setTrainerEmail(event.target.value); setTrainerFormError(""); }} placeholder="nome@exemplo.pt" required maxLength={320} /><small>Utiliza um endereço a que a pessoa tenha acesso. Será enviado para aqui o convite de ativação.</small></label>
            {trainerFormError && <p className="trainer-form-error" role="alert">{trainerFormError}</p>}
            <div className="trainer-invite-preview"><span className="trainer-preview-check" aria-hidden="true">✓</span><div><strong>O que acontece a seguir?</strong><p>É criada a conta com o perfil Treinador Principal e a respetiva ficha Staff. A pessoa recebe um email para aceitar o convite e definir a sua palavra-passe. A ficha e o histórico Staff existentes são preservados.</p></div></div>
            <div className="modal-actions trainer-form-actions"><button type="button" className="secondary-button" onClick={() => { setShowTrainerForm(false); setTrainerFormError(""); }} disabled={busy}>Cancelar</button><button type="submit" className="primary-button" disabled={busy}>{busy ? "A preparar convite…" : "Criar conta e enviar convite"}</button></div>
          </form>
        </section>
      </div>}
      <section className="staff-stats" aria-label="Resumo das contas">
        <article><span>Total de contas</span><strong>{counts.total}</strong></article>
        <article><span>Ativas</span><strong>{counts.active}</strong></article>
        <article><span>Convites pendentes</span><strong>{counts.pending}</strong></article>
        <article><span>Suspensas</span><strong>{counts.suspended}</strong></article>
      </section>
      <section className="staff-toolbar" aria-label="Pesquisa e filtros de contas">
        <label className="search-field"><span>Pesquisar</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou email..." /></label>
        <label><span>Perfil</span><select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="Todas">Todos os perfis</option><option value="administrador_principal">Administrador Principal</option><option value="treinador_principal">Treinador Principal</option><option value="staff">Staff</option><option value="jogadora">Jogadora</option></select></label>
        <label><span>Estado</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="Todos">Todos os estados</option><option value="ativo">Ativa</option><option value="convite_pendente">Convite pendente</option><option value="suspenso">Suspensa</option><option value="arquivado">Arquivada</option></select></label>
      </section>
      <section className="staff-table-wrap" aria-label="Contas da plataforma">
        <div className="table-title"><div><h3>Contas registadas</h3><span>{filteredAccounts.length} resultado(s)</span></div></div>
        {loading ? <div className="empty-state"><strong>A carregar contas…</strong></div> : error && accounts.length === 0 ? <div className="empty-state"><strong>{error}</strong><button className="secondary-button" onClick={() => void loadAccounts()}>Tentar novamente</button></div> : filteredAccounts.length === 0 ? <div className="empty-state"><strong>Não foram encontradas contas.</strong><span>Altera os filtros ou a pesquisa.</span></div> : (
          <div className="staff-list access-list">
            <div className="staff-row access-row access-table-head" aria-hidden="true">
              <span>Conta</span><span>Perfil</span><span>Estado</span><span>Último acesso</span><span>Ações</span>
            </div>
            {filteredAccounts.map((account) => (
              <article className="staff-row access-row" key={account.id}>
                <div className="staff-person"><span className="staff-avatar">{account.display_name.split(" ").map((part) => part[0]).slice(0, 2).join("").toLocaleUpperCase("pt-PT")}</span><div><strong>{account.display_name}{account.id === currentProfileId ? " (tu)" : ""}</strong><span>{account.email || "Email indisponível"}</span></div></div>
                <div className="staff-roles"><span>{roleLabels[account.role]}</span></div>
                <div><span className={`status-pill status-${statusLabel(account.status).toLocaleLowerCase("pt-PT").replaceAll(" ", "-")}`}>{statusLabel(account.status)}</span></div>
                <div className="access-last-seen">{account.last_sign_in_at ? new Date(account.last_sign_in_at).toLocaleString("pt-PT") : "Ainda sem sessão"}</div>
                <div className="staff-actions access-actions">
                  {["treinador_principal", "staff"].includes(account.role) && account.status === "convite_pendente" && (account.role !== "staff" || Boolean(account.staff_member_id)) && <button onClick={() => setInviteTarget(account)}>Reenviar convite</button>}
                  {account.id !== currentProfileId && account.status === "ativo" && <button onClick={() => { setSelectedAccount(account); setNextStatus("suspenso"); }}>Suspender</button>}
                  {account.id !== currentProfileId && account.status === "suspenso" && <button onClick={() => { setSelectedAccount(account); setNextStatus("ativo"); }}>Reativar</button>}
                  {account.id !== currentProfileId && ["treinador_principal", "staff"].includes(account.role) && account.staff_member_id && <button className="danger-button" onClick={() => setDeleteTarget(account)}>Eliminar conta</button>}
                  {!((["treinador_principal", "staff"].includes(account.role) && account.status === "convite_pendente" && (account.role !== "staff" || Boolean(account.staff_member_id))) || (account.id !== currentProfileId && ["ativo", "suspenso"].includes(account.status)) || (account.id !== currentProfileId && ["treinador_principal", "staff"].includes(account.role) && Boolean(account.staff_member_id))) && <span className="access-no-action">—</span>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      {error && !(loading || accounts.length === 0) && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="demo-notice" role="status">{notice}</p>}
      <p className="demo-notice">A alteração de estado bloqueia ou repõe o início de sessão. Não altera o papel nem elimina a ficha desportiva ou o histórico da pessoa. A tua própria conta não pode ser suspensa aqui.</p>
      {inviteTarget && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setInviteTarget(null); }}>
        <section className="staff-modal" role="dialog" aria-modal="true" aria-labelledby="resend-trainer-title">
          <div className="modal-heading"><div><span className="eyebrow">GESTÃO DE CONVITES</span><h2 id="resend-trainer-title">Reenviar convite</h2></div><button className="icon-button" onClick={() => setInviteTarget(null)} aria-label="Fechar" disabled={busy}>×</button></div>
          <p>Será enviado um novo convite para <strong>{inviteTarget.display_name}</strong> ({inviteTarget.email}). O convite anterior será invalidado e a ficha Staff, as funções e o histórico serão preservados.</p>
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setInviteTarget(null)} disabled={busy}>Cancelar</button><button type="button" className="primary-button" onClick={() => void resendTrainerInvite()} disabled={busy}>{busy ? "A enviar…" : "Confirmar reenvio"}</button></div>
        </section>
      </div>}
      {deleteTarget && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setDeleteTarget(null); }}>
        <section className="staff-modal" role="dialog" aria-modal="true" aria-labelledby="delete-access-title">
          <div className="modal-heading"><div><span className="eyebrow">SEGURANÇA DA CONTA</span><h2 id="delete-access-title">Eliminar conta de acesso</h2></div><button className="icon-button" onClick={() => setDeleteTarget(null)} aria-label="Fechar" disabled={busy}>×</button></div>
          <p>Vais eliminar o acesso de <strong>{deleteTarget.display_name}</strong> ({deleteTarget.email}). A pessoa deixará de conseguir iniciar sessão. A ficha Staff, as funções e todo o histórico desportivo serão preservados. Esta ação não pode ser anulada.</p>
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setDeleteTarget(null)} disabled={busy}>Cancelar</button><button type="button" className="danger-button" onClick={() => void deleteAccessAccount()} disabled={busy}>{busy ? "A eliminar…" : "Confirmar eliminação"}</button></div>
        </section>
      </div>}
      {selectedAccount && nextStatus && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) { setSelectedAccount(null); setNextStatus(null); } }}>
        <section className="staff-modal" role="dialog" aria-modal="true" aria-labelledby="access-action-title">
          <div className="modal-heading"><div><span className="eyebrow">CONFIRMAÇÃO DE SEGURANÇA</span><h2 id="access-action-title">{nextStatus === "suspenso" ? "Suspender conta" : "Reativar conta"}</h2></div><button className="icon-button" onClick={() => { setSelectedAccount(null); setNextStatus(null); }} aria-label="Fechar" disabled={busy}>×</button></div>
          <p>{nextStatus === "suspenso" ? <>A conta de <strong>{selectedAccount.display_name}</strong> ({selectedAccount.email}) ficará impedida de iniciar sessão. A ficha, os dados e o histórico serão preservados.</> : <>A conta de <strong>{selectedAccount.display_name}</strong> ({selectedAccount.email}) voltará a poder iniciar sessão, mantendo o perfil e os dados existentes.</>}</p>
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => { setSelectedAccount(null); setNextStatus(null); }} disabled={busy}>Cancelar</button><button type="button" className="primary-button" onClick={() => void updateAccountStatus()} disabled={busy}>{busy ? "A processar…" : nextStatus === "suspenso" ? "Confirmar suspensão" : "Confirmar reativação"}</button></div>
        </section>
      </div>}
    </div>
  );
}

function Dashboard({ profile }: { profile: UserProfile }) {
  const canManageStaff = profile.role === "treinador_principal";
  const visibleModules = profile.role === "administrador_principal"
    ? administratorModules
    : profile.role === "staff"
      ? modules.filter((module) => module !== "Perfil da jogadora")
      : profile.role === "jogadora"
        ? ["O meu perfil", "Os meus treinos", "Os meus jogos", "Biblioteca de vídeos"]
        : modules;
  useEffect(() => {
    void testSupabaseConnection();
  }, []);

  const [activeArea, setActiveArea] = useState("Painel inicial");

  useEffect(() => {
    const featureKeyByArea: Record<string, string> = {
      "Painel inicial": "dashboard",
      Staff: "staff",
      "Gestão de acessos": "access_management",
      "Configurações da plataforma": "platform_settings",
      "Segurança e atividade": "security_activity",
      "Utilização e limites": "usage_limits",
    };
    const featureKey = featureKeyByArea[activeArea];
    if (!featureKey) return;

    const recordFeatureUsage = async () => {
      try {
        const { error } = await supabase.rpc("record_platform_feature_usage", { p_feature_key: featureKey });
        if (error) console.warn("Não foi possível registar a utilização da funcionalidade:", error.message);
      } catch (error) {
        console.warn("Falha ao registar a utilização da funcionalidade:", error);
      }
    };
    void recordFeatureUsage();
  }, [activeArea]);

  useEffect(() => {
    let pendingOfflineEvent = false;

    const recordConnectivityEvent = async (eventKey: "browser_online" | "browser_offline" | "supabase_connected") => {
      try {
        const { error } = await supabase.rpc("record_platform_connectivity_event", { p_event_key: eventKey });
        if (error) console.warn("Não foi possível registar o evento de conectividade:", error.message);
      } catch (error) {
        console.warn("Falha ao registar o evento de conectividade:", error);
      }
    };

    const handleOffline = () => {
      pendingOfflineEvent = true;
    };

    const handleOnline = () => {
      if (pendingOfflineEvent) {
        void recordConnectivityEvent("browser_offline");
        pendingOfflineEvent = false;
      }
      void recordConnectivityEvent("browser_online");
      void recordConnectivityEvent("supabase_connected");
    };

    if (navigator.onLine) void recordConnectivityEvent("supabase_connected");
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffError, setStaffError] = useState("");
  const [savingStaff, setSavingStaff] = useState(false);
  const [invitingStaffId, setInvitingStaffId] = useState<string | null>(null);
  const [accountActionMember, setAccountActionMember] = useState<StaffMember | null>(null);
  const [accountAction, setAccountAction] = useState<"resend_invite" | "delete_account" | null>(null);
  const [accountActionBusy, setAccountActionBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [roleFilter, setRoleFilter] = useState("Todas");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({ name: "", fullName: "", email: "", birthDate: "", roles: [] as string[] });

  const loadStaff = useCallback(async () => {
    setStaffLoading(true);
    setStaffError("");
    try {
      let { data, error } = await supabase
        .from("staff_members")
        .select("id, profile_id, name, full_name, email, birth_date, status, created_at, account_deleted_at, staff_member_roles(role_name)")
        .order("created_at", { ascending: false });
      // Mantém o módulo utilizável enquanto a migration de auditoria ainda não foi aplicada.
      if (error && error.message.includes("account_deleted_at")) {
        const legacyResult = await supabase
          .from("staff_members")
          .select("id, profile_id, name, full_name, email, birth_date, status, created_at, staff_member_roles(role_name)")
          .order("created_at", { ascending: false });
        data = legacyResult.data as unknown as typeof data;
        error = legacyResult.error;
      }
      if (error) throw error;
      setStaff(((data ?? []) as StaffDbRow[]).map((row) => mapStaffRow({
        ...row,
        account_deleted_at: row.account_deleted_at ?? null,
      })));
    } catch (error) {
      console.error("Erro ao carregar Staff:", error);
      setStaffError("Não foi possível carregar os elementos do Staff. Verifica a ligação e as permissões e tenta novamente.");
    } finally {
      setStaffLoading(false);
    }
  }, []);

  useEffect(() => {
    if (profile.role === "treinador_principal" || profile.role === "staff") {
      void loadStaff();
    } else {
      setStaffLoading(false);
    }
  }, [loadStaff, profile.role]);

  const filteredStaff = useMemo(() => staff.filter((member) => {
    const matchesQuery = [member.name, member.fullName, member.email, ...member.roles]
      .join(" ").toLocaleLowerCase("pt-PT").includes(query.toLocaleLowerCase("pt-PT"));
    const matchesStatus = statusFilter === "Todos" || member.status === statusFilter;
    const matchesRole = roleFilter === "Todas" || member.roles.includes(roleFilter);
    return matchesQuery && matchesStatus && matchesRole;
  }), [staff, query, statusFilter, roleFilter]);

  const openNewForm = () => {
    setEditingId(null);
    setForm({ name: "", fullName: "", email: "", birthDate: "", roles: [] });
    setFormError("");
    setShowForm(true);
  };

  const openEditForm = (member: StaffMember) => {
    setEditingId(member.id);
    setForm({ name: member.name, fullName: member.fullName, email: member.email, birthDate: member.birthDate, roles: [...member.roles] });
    setFormError("");
    setShowForm(true);
  };

  const saveStaff = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = form.email.trim().toLocaleLowerCase("pt-PT");
    const name = form.name.trim();
    const fullName = form.fullName.trim() || name;
    if (!name || !email || form.roles.length === 0) {
      setFormError("Preenche o nome, o email e pelo menos uma função.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormError("Indica um endereço de email válido.");
      return;
    }
    if (staff.some((member) => member.email.toLocaleLowerCase("pt-PT") === email && member.id !== editingId)) {
      setFormError("Já existe um registo de Staff com este email.");
      return;
    }

    setSavingStaff(true);
    setFormError("");
    try {
      if (editingId) {
        const existing = staff.find((member) => member.id === editingId);
        const { error: updateError } = await supabase.from("staff_members").update({
          name, full_name: fullName, email, birth_date: form.birthDate || null,
        }).eq("id", editingId);
        if (updateError) throw updateError;

        const removedRoles = (existing?.roles ?? []).filter((role) => !form.roles.includes(role));
        const addedRoles = form.roles.filter((role) => !(existing?.roles ?? []).includes(role));
        if (removedRoles.length) {
          const { error } = await supabase.from("staff_member_roles").delete()
            .eq("staff_member_id", editingId).in("role_name", removedRoles);
          if (error) throw error;
        }
        if (addedRoles.length) {
          const { error } = await supabase.from("staff_member_roles").insert(
            addedRoles.map((role_name) => ({ staff_member_id: editingId, role_name })),
          );
          if (error) throw error;
        }
      } else {
        const { data, error: insertError } = await supabase.from("staff_members").insert({
          name, full_name: fullName, email, birth_date: form.birthDate || null, status: "pendente",
        }).select("id").single();
        if (insertError || !data) throw insertError ?? new Error("Não foi possível obter o registo criado.");
        const { error: rolesError } = await supabase.from("staff_member_roles").insert(
          form.roles.map((role_name) => ({ staff_member_id: data.id, role_name })),
        );
        if (rolesError) throw rolesError;
      }
      await loadStaff();
      setShowForm(false);
    } catch (error) {
      console.error("Erro ao guardar elemento de Staff:", error);
      setFormError("Não foi possível guardar as alterações. Confirma se o email já existe e se tens permissões para gerir o Staff.");
    } finally {
      setSavingStaff(false);
    }
  };

  const sendStaffInvite = async (member: StaffMember) => {
    setInvitingStaffId(member.id);
    setStaffError("");
    try {
      const { error } = await supabase.functions.invoke("invite-staff", {
        body: { staffMemberId: member.id },
      });
      if (error) throw error;
      await loadStaff();
    } catch (error) {
      console.error("Erro ao enviar convite de Staff:", error);
      let message = "Não foi possível enviar o convite. Tenta novamente.";
      if (error && typeof error === "object" && "context" in error) {
        const context = (error as { context?: unknown }).context;
        if (context instanceof Response) {
          try {
            const payload = await context.clone().json() as { error?: unknown; diagnostic?: unknown };
            if (typeof payload.error === "string" && payload.error.trim()) {
              message = payload.error;
            }
            if (typeof payload.diagnostic === "string" && payload.diagnostic.trim()) {
              message = `${message} (diagnóstico: ${payload.diagnostic})`;
            }
          } catch {
            // Mantém a mensagem genérica se a resposta não tiver JSON válido.
          }
        }
      }
      setStaffError(message);
    } finally {
      setInvitingStaffId(null);
    }
  };

  const manageStaffAccount = async () => {
    if (!accountActionMember || !accountAction) return;
    setAccountActionBusy(true);
    setStaffError("");
    try {
      const { error } = await supabase.functions.invoke("manage-staff-account", {
        body: { action: accountAction, staffMemberId: accountActionMember.id },
      });
      if (error) throw error;
      setAccountActionMember(null);
      setAccountAction(null);
      await loadStaff();
    } catch (error) {
      console.error("Erro ao gerir conta Staff:", error);
      let message = "Não foi possível concluir a operação. Tenta novamente.";
      if (error && typeof error === "object" && "context" in error) {
        const context = (error as { context?: unknown }).context;
        if (context instanceof Response) {
          try {
            const payload = await context.clone().json() as { error?: unknown };
            if (typeof payload.error === "string" && payload.error.trim()) message = payload.error;
          } catch { /* Mantém a mensagem genérica. */ }
        }
      }
      setStaffError(message);
    } finally {
      setAccountActionBusy(false);
    }
  };

  const changeStatus = async (id: string, status: StaffStatus) => {
    setStaffError("");
    const { error } = await supabase.from("staff_members")
      .update({ status: statusToDatabase[status] }).eq("id", id);
    if (error) {
      console.error("Erro ao alterar estado do Staff:", error);
      setStaffError("Não foi possível alterar o estado deste elemento.");
      return;
    }
    await loadStaff();
  };

  const toggleRole = (role: string) => {
    setForm((current) => ({
      ...current,
      roles: current.roles.includes(role) ? current.roles.filter((item) => item !== role) : [...current.roles, role],
    }));
  };

  const statusCount = (status: StaffStatus) => staff.filter((member) => member.status === status).length;

  return (
    <main className="app-shell">
      <aside className="sidebar" aria-label="Navegação principal">
        <a className="brand" href="#inicio" aria-label="Plataforma Futsal, início" onClick={() => setActiveArea("Painel inicial")}>
          <span className="brand-mark">PF</span>
          <span><strong>PLATAFORMA</strong><small>FUTSAL</small></span>
        </a>
        <div className="sidebar-label">{profile.role === "administrador_principal" ? "ESPAÇO DE ADMINISTRAÇÃO" : "ESPAÇO DESPORTIVO"}</div>
        <nav>
          <button className={activeArea === "Painel inicial" ? "nav-link active" : "nav-link"} onClick={() => setActiveArea("Painel inicial")}>
            <span aria-hidden="true">◈</span> Painel inicial
          </button>
          {visibleModules.map((module) => (
            <button key={module} className={activeArea === module ? "nav-link active" : "nav-link"} onClick={() => setActiveArea(module)} aria-current={activeArea === module ? "page" : undefined}>
              <span aria-hidden="true">◇</span> {module}
              {module !== "Plantel" && module !== "Staff" && module !== "Gestão de acessos" && module !== "Configurações da plataforma" && module !== "Segurança e atividade" && module !== "Utilização e limites" && <span className="soon">A preparar</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer"><span className="status-dot" /> Fundação do projeto<small>Versão 0.2.0 · Módulo Staff</small></div>
      </aside>

      <section className="main-area" id="inicio">
        <header className="topbar">
          <div><span className="eyebrow">PLATAFORMA PRIVADA</span><h1>{activeArea === "Plantel" ? "Plantel" : activeArea === "Staff" ? "Gestão de Staff" : activeArea === "Gestão de acessos" ? "Gestão de acessos" : activeArea === "Configurações da plataforma" ? "Configurações da plataforma" : activeArea === "Segurança e atividade" ? "Segurança e atividade" : activeArea === "Utilização e limites" ? "Utilização e limites" : "Centro de controlo"}</h1></div>
          <div className="topbar-meta"><div className="account-identity"><strong>{profile.displayName}</strong><span>{roleLabels[profile.role]}</span></div><span className="environment">SESSÃO AUTENTICADA</span><button className="sign-out-button" onClick={() => void supabase.auth.signOut()}>Terminar sessão</button></div>
        </header>

        {activeArea === "Painel inicial" && profile.role === "administrador_principal" ? (
          <div className="content">
            <section className="welcome-panel">
              <div className="welcome-copy">
                <span className="eyebrow">ADMINISTRAÇÃO PRINCIPAL</span>
                <h2>Controlo global da plataforma.</h2>
                <p>Bem-vindo ao espaço de administração. A partir daqui podes gerir os acessos e as configurações, acompanhar a segurança e consultar a utilização dos serviços da plataforma.</p>
              </div>
              <div className="court-art" aria-hidden="true"><div className="court-line center-line" /><div className="court-circle" /><div className="court-box court-box-left" /><div className="court-box court-box-right" /></div>
            </section>
            <div className="section-heading"><div><span className="eyebrow">ADMINISTRAÇÃO</span><h2>Ferramentas exclusivas</h2></div><span className="phase-tag">ADMINISTRADOR PRINCIPAL</span></div>
            <section className="module-grid" aria-label="Ferramentas exclusivas do administrador">
              {administratorModules.map((item, index) => (
                <button type="button" className="module-card admin-shortcut" key={item} onClick={() => setActiveArea(item)}>
                  <span className="module-number">{String(index + 1).padStart(2, "0")}</span><h3>{item}</h3><p>{item === "Gestão de acessos" ? "Contas, convites, funções e permissões." : item === "Configurações da plataforma" ? "Identidade do clube, equipa, época e preferências." : item === "Segurança e atividade" ? "Sessões, acessos e registos de atividade." : "Consumo e limites dos serviços utilizados."}</p><span className="module-state">{["Gestão de acessos", "Configurações da plataforma", "Segurança e atividade", "Utilização e limites"].includes(item) ? "Disponível" : "Planeado"}</span>
                </button>
              ))}
            </section>
            <footer className="page-footer"><span>Plataforma Futsal</span><span>Área exclusiva do Administrador Principal.</span></footer>
          </div>
        ) : profile.role === "administrador_principal" && activeArea === "Gestão de acessos" ? (
          <AccessManagement currentProfileId={profile.id} />
        ) : profile.role === "administrador_principal" && activeArea === "Configurações da plataforma" ? (
          <PlatformSettings />
        ) : profile.role === "administrador_principal" && activeArea === "Segurança e atividade" ? (
          <SecurityActivity />
        ) : profile.role === "administrador_principal" && activeArea === "Utilização e limites" ? (
          <UsageLimits />
        ) : profile.role === "administrador_principal" && administratorModules.includes(activeArea) ? (
          <div className="content">
            <section className="welcome-panel">
              <div className="welcome-copy">
                <span className="eyebrow">ÁREA EXCLUSIVA · ADMINISTRADOR PRINCIPAL</span>
                <h2>{activeArea}</h2>
                <p>Esta área faz parte do plano de administração da plataforma. A implementação será feita numa etapa própria, com as respetivas permissões e testes, antes de ficar disponível.</p>
                <button type="button" className="secondary-button" onClick={() => setActiveArea("Painel inicial")}>Voltar ao painel inicial</button>
              </div>
              <div className="court-art" aria-hidden="true"><div className="court-line center-line" /><div className="court-circle" /><div className="court-box court-box-left" /><div className="court-box court-box-right" /></div>
            </section>
          </div>
        ) : activeArea === "Staff" ? (
          <div className="content staff-content">
            <div className="staff-heading">
              <div><span className="eyebrow">MÓDULO 01 · EQUIPA TÉCNICA</span><h2>Staff</h2><p>Gere os elementos da equipa técnica, as suas funções e o estado dos acessos.</p></div>
              {canManageStaff && <button className="primary-button" onClick={openNewForm}>＋ Adicionar elemento</button>}
            </div>

            <section className="staff-stats" aria-label="Resumo do Staff">
              <article><span>Total de registos</span><strong>{staff.length}</strong></article>
              <article><span>Ativos</span><strong>{statusCount("Ativo")}</strong></article>
              <article><span>Convites pendentes</span><strong>{statusCount("Convite pendente")}</strong></article>
              <article><span>Suspensos</span><strong>{statusCount("Suspenso")}</strong></article>
            </section>

            <section className="staff-toolbar" aria-label="Pesquisa e filtros">
              <label className="search-field"><span>Pesquisar</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, email ou função..." /></label>
              <label><span>Estado</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option>Todos</option><option>Ativo</option><option>Convite pendente</option><option>Convite expirado</option><option>Suspenso</option><option>Arquivado</option></select></label>
              <label><span>Função</span><select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="Todas">Todas</option>{staffRoles.map((role) => <option key={role}>{role}</option>)}</select></label>
            </section>

            <section className="staff-table-wrap" aria-label="Lista de Staff">
              <div className="table-title"><div><h3>Elementos registados</h3><span>{filteredStaff.length} resultado(s)</span></div></div>
              {staffLoading ? <div className="empty-state"><strong>A carregar elementos do Staff…</strong></div> : staffError ? <div className="empty-state"><strong>{staffError}</strong><button className="secondary-button" onClick={() => void loadStaff()}>Tentar novamente</button></div> : filteredStaff.length === 0 ? <div className="empty-state"><strong>Não foram encontrados elementos.</strong><span>Altera os filtros ou adiciona um novo elemento ao Staff.</span></div> : (
                <div className="staff-list">
                  {filteredStaff.map((member) => (
                    <article className="staff-row" key={member.id}>
                      <div className="staff-person"><span className="staff-avatar">{member.name.split(" ").map((part) => part[0]).slice(0, 2).join("").toLocaleUpperCase("pt-PT")}</span><div><strong>{member.name}</strong><span>{member.email}</span></div></div>
                      <div className="staff-roles">{member.roles.map((role) => <span key={role}>{role}</span>)}</div>
                      <div><span className={`status-pill status-${member.status.toLocaleLowerCase("pt-PT").replaceAll(" ", "-")}`}>{member.status}</span></div>
                      {canManageStaff && <div className="staff-actions">
                        <button onClick={() => openEditForm(member)}>Editar</button>
                        {member.status === "Ativo" && member.profileId && <button onClick={() => void changeStatus(member.id, "Suspenso")}>Suspender</button>}
                        {member.status === "Suspenso" && <button onClick={() => void changeStatus(member.id, "Ativo")}>Reativar</button>}
                        {member.status === "Convite pendente" && !member.profileId && <button onClick={() => void sendStaffInvite(member)} disabled={invitingStaffId === member.id}>{invitingStaffId === member.id ? "A enviar…" : "Enviar convite"}</button>}
                        {member.status === "Convite pendente" && member.profileId && <button onClick={() => { setAccountActionMember(member); setAccountAction("resend_invite"); }}>Reenviar convite</button>}
                        {member.status === "Convite expirado" && <button onClick={() => { setAccountActionMember(member); setAccountAction("resend_invite"); }}>Reenviar convite</button>}
                        {member.status === "Ativo" && !member.profileId && member.accountDeletedAt && <button onClick={() => { setAccountActionMember(member); setAccountAction("resend_invite"); }}>Restaurar acesso</button>}
                        {member.status === "Ativo" && member.profileId && <button onClick={() => { setAccountActionMember(member); setAccountAction("delete_account"); }}>Eliminar conta</button>}
                        {member.status === "Suspenso" && member.profileId && <button onClick={() => { setAccountActionMember(member); setAccountAction("delete_account"); }}>Eliminar conta</button>}
                        {member.accountDeletedAt && <span className="invite-sent-label"><span className="invite-sent-copy"><strong>Conta eliminada</strong><small>{new Date(member.accountDeletedAt).toLocaleDateString("pt-PT")}</small></span></span>}
                      </div>}
                    </article>
                  ))}
                </div>
              )}
            </section>
            {canManageStaff ? <p className="demo-notice">Os convites são enviados por email aos elementos registados. A ativação da conta acontece depois de definirem a sua palavra-passe.</p> : <p className="demo-notice">Apenas o Administrador Principal e o Treinador Principal podem adicionar, editar, suspender ou reativar elementos do Staff.</p>}{staffError && !staffLoading && <p className="form-error" role="alert">{staffError}</p>}
          </div>
        ) : (profile.role === "treinador_principal" || profile.role === "staff") && activeArea === "Plantel" ? (
          <PlayerRoster canManage={profile.role === "treinador_principal"} />
        ) : (profile.role === "treinador_principal" || profile.role === "staff") && activeArea === "Painel inicial" ? (
          <div className="content sports-dashboard">
            <section className="welcome-panel sports-dashboard-welcome">
              <div className="welcome-copy">
                <span className="eyebrow">ESPAÇO DESPORTIVO · PAINEL PARTILHADO</span>
                <h2>O trabalho da equipa, num só lugar.</h2>
                <p>O Treinador Principal e o Staff consultam o mesmo painel, com a mesma organização e os mesmos indicadores. A informação será apresentada à medida que os respetivos módulos forem implementados e ligados aos dados reais.</p>
              </div>
              <div className="court-art" aria-hidden="true"><div className="court-line center-line" /><div className="court-circle" /><div className="court-box court-box-left" /><div className="court-box court-box-right" /></div>
            </section>

            <div className="section-heading"><div><span className="eyebrow">ACOMPANHAMENTO DESPORTIVO</span><h2>Resumo da equipa</h2></div><span className="phase-tag">PAINEL PARTILHADO</span></div>
            <section className="sports-dashboard-grid" aria-label="Indicadores desportivos">
              <article className="sports-dashboard-card">
                <div className="sports-dashboard-card-top"><span className="sports-dashboard-icon" aria-hidden="true">◷</span><span className="sports-dashboard-status">A preparar</span></div>
                <h3>Próximo jogo</h3><p>Adversário, competição, data, hora, pavilhão e informação de preparação.</p><small>Disponível após implementação dos módulos Jogos e Competições.</small>
              </article>
              <article className="sports-dashboard-card">
                <div className="sports-dashboard-card-top"><span className="sports-dashboard-icon" aria-hidden="true">▣</span><span className="sports-dashboard-status">A preparar</span></div>
                <h3>Último resultado</h3><p>Resultado final e resumo do encontro mais recente.</p><small>Não existem resultados apresentados enquanto o módulo Jogos não estiver ligado.</small>
              </article>
              <article className="sports-dashboard-card">
                <div className="sports-dashboard-card-top"><span className="sports-dashboard-icon" aria-hidden="true">◷</span><span className="sports-dashboard-status">A preparar</span></div>
                <h3>Próximos treinos</h3><p>Calendário das sessões, horários e informação de cada treino.</p><small>Disponível após implementação do módulo Treinos.</small>
              </article>
              <article className="sports-dashboard-card">
                <div className="sports-dashboard-card-top"><span className="sports-dashboard-icon" aria-hidden="true">◎</span><span className="sports-dashboard-status">A preparar</span></div>
                <h3>Convocatórias</h3><p>Estado das convocatórias e jogadoras selecionadas.</p><small>Sem convocatórias fictícias ou valores de demonstração.</small>
              </article>
              <article className="sports-dashboard-card">
                <div className="sports-dashboard-card-top"><span className="sports-dashboard-icon" aria-hidden="true">♡</span><span className="sports-dashboard-status">A preparar</span></div>
                <h3>Indisponibilidades</h3><p>Jogadoras lesionadas e outras indisponibilidades registadas.</p><small>Disponível quando o Plantel e os respetivos estados estiverem implementados.</small>
              </article>
              <article className="sports-dashboard-card">
                <div className="sports-dashboard-card-top"><span className="sports-dashboard-icon" aria-hidden="true">▤</span><span className="sports-dashboard-status">A preparar</span></div>
                <h3>Classificações</h3><p>Posição e situação da equipa nas competições oficiais.</p><small>Os jogos amigáveis não serão misturados nas classificações oficiais.</small>
              </article>
              <article className="sports-dashboard-card">
                <div className="sports-dashboard-card-top"><span className="sports-dashboard-icon" aria-hidden="true">⌁</span><span className="sports-dashboard-status">A preparar</span></div>
                <h3>Estatísticas coletivas</h3><p>Indicadores de ataque, defesa, posse de bola e evolução dos resultados.</p><small>Os indicadores só serão calculados a partir de registos reais.</small>
              </article>
              <article className="sports-dashboard-card">
                <div className="sports-dashboard-card-top"><span className="sports-dashboard-icon" aria-hidden="true">↗</span><span className="sports-dashboard-status">A preparar</span></div>
                <h3>Destaques individuais</h3><p>Marcadoras, assistências, minutos, avaliações e evolução das jogadoras.</p><small>Sem rankings ou comparações enquanto não houver dados suficientes.</small>
              </article>
            </section>

            <div className="section-heading"><div><span className="eyebrow">ANÁLISE E ACOMPANHAMENTO</span><h2>Evolução e informação</h2></div></div>
            <section className="sports-dashboard-lower">
              <article className="sports-dashboard-panel">
                <div><span className="sports-dashboard-status">A preparar</span><h3>Comparação entre épocas</h3></div>
                <p>Comparação da época ativa com épocas anteriores, preservando os dados históricos e respeitando as diferenças entre plantéis e competições.</p>
              </article>
              <article className="sports-dashboard-panel">
                <div><span className="sports-dashboard-status">A preparar</span><h3>Alertas e notificações</h3></div>
                <p>Avisos de avaliações, assiduidade e atividade recente, com categorias predefinidas e histórico exclusivamente dentro da plataforma.</p>
              </article>
            </section>

            <div className="section-heading"><div><span className="eyebrow">ACESSO RÁPIDO</span><h2>Áreas de trabalho</h2></div></div>
            <section className="module-grid sports-dashboard-shortcuts" aria-label="Acessos rápidos às áreas desportivas">
              {["Plantel", "Staff", "Competições", "Jogos", "Análise", "Treinos", "Biblioteca de vídeos"].map((item, index) => (
                <button type="button" className="module-card admin-shortcut" key={item} onClick={() => setActiveArea(item)}>
                  <span className="module-number">{String(index + 1).padStart(2, "0")}</span><h3>{item}</h3>
                  <p>{item === "Staff" ? (canManageStaff ? "Consultar e gerir a equipa técnica." : "Consultar a equipa técnica.") : "Abrir a área de trabalho."}</p>
                  <span className="module-state">{["Plantel", "Staff"].includes(item) ? "Disponível" : "A preparar"}</span>
                </button>
              ))}
            </section>
            <p className="sports-dashboard-note">Os cartões e indicadores têm a mesma estrutura para o Treinador Principal e para o Staff. As permissões de gestão continuam a depender do perfil. Não são apresentados zeros, estimativas ou estatísticas inventadas.</p>
            <footer className="page-footer"><span>Plataforma Futsal</span><span>Painel desportivo partilhado · Dados reais à medida da implementação.</span></footer>
          </div>
        ) : (
          <div className="content">
            <section className="welcome-panel"><div className="welcome-copy"><span className="eyebrow">BEM-VINDO À FUNDAÇÃO</span><h2>O próximo nível da gestão de futsal começa aqui.</h2><p>A estrutura técnica está a ser preparada. Os módulos serão ativados progressivamente, depois de implementados e testados.</p></div><div className="court-art" aria-hidden="true"><div className="court-line center-line" /><div className="court-circle" /><div className="court-box court-box-left" /><div className="court-box court-box-right" /></div></section>
            <div className="section-heading"><div><span className="eyebrow">CONSTRUÇÃO DA PLATAFORMA</span><h2>Áreas do projeto</h2></div><span className="phase-tag">FASE 01 · FUNDAÇÃO</span></div>
            <section className="module-grid" id="modulos" aria-label="Áreas previstas">{modules.map((module, index) => <article className="module-card" key={module}><span className="module-number">{String(index + 1).padStart(2, "0")}</span><h3>{module}</h3><p>Área prevista no plano funcional do projeto.</p><span className="module-state">{module === "Staff" ? "Em implementação" : "Planeado"}</span></article>)}</section>
            <footer className="page-footer"><span>Plataforma Futsal</span><span>Privacidade e segurança desde a primeira linha de código.</span></footer>
          </div>
        )}
      </section>

      {accountActionMember && accountAction && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !accountActionBusy) { setAccountActionMember(null); setAccountAction(null); } }}>
        <section className="staff-modal" role="dialog" aria-modal="true" aria-labelledby="account-action-title">
          <div className="modal-heading"><div><span className="eyebrow">SEGURANÇA DA CONTA</span><h2 id="account-action-title">{accountAction === "delete_account" ? "Eliminar conta de acesso" : "Reenviar convite"}</h2></div><button className="icon-button" onClick={() => { setAccountActionMember(null); setAccountAction(null); }} aria-label="Fechar" disabled={accountActionBusy}>×</button></div>
          {accountAction === "delete_account" ? <p>Vais eliminar a conta de acesso de <strong>{accountActionMember.name}</strong> ({accountActionMember.email}). A ficha Staff, as funções e o histórico serão preservados. A pessoa deixará de conseguir iniciar sessão.</p> : <p>Será enviado um novo convite para <strong>{accountActionMember.email}</strong>. O convite anterior será invalidado. A ficha Staff e o histórico serão mantidos.</p>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => { setAccountActionMember(null); setAccountAction(null); }} disabled={accountActionBusy}>Cancelar</button><button type="button" className="primary-button" onClick={() => void manageStaffAccount()} disabled={accountActionBusy}>{accountActionBusy ? "A processar…" : accountAction === "delete_account" ? "Confirmar eliminação" : "Confirmar reenvio"}</button></div>
        </section>
      </div>}
      {showForm && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowForm(false); }}>
        <section className="staff-modal" role="dialog" aria-modal="true" aria-labelledby="staff-form-title">
          <div className="modal-heading"><div><span className="eyebrow">GESTÃO DE EQUIPA</span><h2 id="staff-form-title">{editingId === null ? "Adicionar elemento" : "Editar elemento"}</h2></div><button className="icon-button" onClick={() => setShowForm(false)} aria-label="Fechar">×</button></div>
          <form onSubmit={saveStaff}>
            <div className="form-grid">
              <label><span>Nome apresentado *</span><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
              <label><span>Nome completo</span><input value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} /></label>
              <label><span>Email de convite *</span><input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></label>
              <label><span>Data de nascimento</span><input type="date" value={form.birthDate} onChange={(event) => setForm({ ...form, birthDate: event.target.value })} /></label>
            </div>
            <fieldset className="role-picker"><legend>Funções permanentes *</legend><div>{staffRoles.map((role) => <label key={role}><input type="checkbox" checked={form.roles.includes(role)} onChange={() => toggleRole(role)} />{role}</label>)}</div></fieldset>
            {formError && <p className="form-error" role="alert">{formError}</p>}
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setShowForm(false)}>Cancelar</button><button type="submit" className="primary-button" disabled={savingStaff}>{savingStaff ? "A guardar…" : "Guardar elemento"}</button></div>
          </form>
        </section>
      </div>}
    </main>
  );
}


function AuthGate() {
  const authHashParams = new URLSearchParams(window.location.hash.slice(1));
  const authType = authHashParams.get("type");
  const authQueryParams = new URLSearchParams(window.location.search);
  const hasAuthCallback = authHashParams.has("access_token") || authQueryParams.has("code");
  const isInviteCallback = authType === "invite" && hasAuthCallback;
  const isRecoveryCallback = authType === "recovery" && hasAuthCallback;
  const [session, setSession] = useState<Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileRefresh, setProfileRefresh] = useState(0);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [email, setEmail] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [showInviteOtp, setShowInviteOtp] = useState(false);
  const [showRecoveryOtp, setShowRecoveryOtp] = useState(false);
  const [showFirstAccess, setShowFirstAccess] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [passwordSetupRequired, setPasswordSetupRequired] = useState(
    () => isInviteCallback || isRecoveryCallback,
  );
  const [isManagedInviteFlow, setIsManagedInviteFlow] = useState(
    () => isInviteCallback,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    // Evita que a leitura inicial (getSession) substitua uma sessão mais recente
    // recebida entretanto por onAuthStateChange, por exemplo após validar um OTP.
    let authStateChanged = false;

    // Remove apenas marcadores de convite/recuperação sem token de callback.
    // Um hash antigo não pode transformar um login normal num fluxo de recuperação.
    if ((authType === "invite" || authType === "recovery") && !hasAuthCallback) {
      window.history.replaceState(null, document.title, window.location.pathname + window.location.search);
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (mounted) {
        authStateChanged = true;
        if (event === "PASSWORD_RECOVERY" && isRecoveryCallback) {
          setPasswordSetupRequired(true);
          setIsManagedInviteFlow(["staff", "player"].includes(String(nextSession?.user.user_metadata?.invite_kind)));
        }
        if (isInviteCallback && nextSession) {
          // Convites antigos sem marcador continuam a seguir o fluxo Staff.
          setIsManagedInviteFlow(nextSession.user.user_metadata?.invite_kind !== "initial_admin");
        }
        setSession(nextSession);
        setCheckingSession(false);
      }
    });
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!mounted) return;
      if (authStateChanged) return;
      if (sessionError) setError("Não foi possível verificar a sessão. Tenta novamente.");
      if (isInviteCallback && data.session) {
        setIsManagedInviteFlow(data.session.user.user_metadata?.invite_kind !== "initial_admin");
      }
      if (isRecoveryCallback && data.session) {
        setIsManagedInviteFlow(["staff", "player"].includes(String(data.session.user.user_metadata?.invite_kind)));
      }
      setSession(data.session);
      setCheckingSession(false);
    }).catch(() => {
      if (mounted) {
        setError("Não foi possível contactar o serviço de autenticação.");
        setCheckingSession(false);
      }
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let mounted = true;

    if (!session?.user.id || passwordSetupRequired) {
      setProfile(null);
      setProfileLoading(false);
      setProfileError("");
      return;
    }

    setProfileLoading(true);
    setProfileError("");

    const loadProfile = async () => {
      try {
        const { data, error: queryError } = await supabase
          .from("profiles")
          .select("display_name, role, status")
          .eq("id", session.user.id)
          .single();

        if (!mounted) return;

        if (queryError || !data) {
          console.error("Não foi possível carregar o perfil:", queryError?.message);
          setProfile(null);
          setProfileError("Não foi possível carregar o perfil desta conta. Contacta o administrador.");
          return;
        }

        const allowedRoles: AppRole[] = [
          "administrador_principal",
          "treinador_principal",
          "staff",
          "jogadora",
        ];

        if (!allowedRoles.includes(data.role as AppRole)) {
          setProfile(null);
          setProfileError("A conta tem um papel inválido. Contacta o administrador.");
          return;
        }

        if (data.status !== "ativo") {
          await supabase.auth.signOut();
          setProfile(null);
          setProfileError("Esta conta não está ativa. Contacta o Administrador Principal ou o responsável pelos acessos.");
          return;
        }

        setProfile({
          id: session.user.id,
          displayName: data.display_name,
          role: data.role as AppRole,
          status: data.status,
        });
      } catch (profileQueryError: unknown) {
        console.error("Erro inesperado ao carregar o perfil:", profileQueryError);
        if (mounted) {
          setProfile(null);
          setProfileError("Ocorreu um erro ao carregar o perfil. Tenta novamente.");
        }
      } finally {
        if (mounted) setProfileLoading(false);
      }
    };

    void loadProfile();

    return () => {
      mounted = false;
    };
  }, [session?.user.id, profileRefresh, passwordSetupRequired]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const { error: loginError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (loginError) setError("Não foi possível iniciar sessão. Confirma o email e a palavra-passe.");
    } catch {
      setError("O serviço de autenticação não está disponível neste momento.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyInviteOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = inviteCode.replace(/\s/g, "");
    if (!normalizedEmail || !/^\d{8}$/.test(normalizedCode)) {
      setError("Introduz o email do convite e o código de oito algarismos.");
      return;
    }
    setBusy(true);
    try {
      let data: Awaited<ReturnType<typeof supabase.auth.verifyOtp>>["data"] | null = null;
      for (const type of ["invite", "email", "recovery"] as const) {
        const result = await supabase.auth.verifyOtp({ email: normalizedEmail, token: normalizedCode, type });
        if (!result.error && result.data.session) {
          data = result.data;
          break;
        }
      }
      if (!data?.session) {
        setError("Não foi possível validar o código de ativação. Confirma o email e o código ou pede um novo convite.");
        return;
      }
      window.history.replaceState(null, document.title, window.location.pathname + window.location.search);
      setIsManagedInviteFlow(data.session.user.user_metadata?.invite_kind !== "initial_admin");
      setSession(data.session);
      setPasswordSetupRequired(true);
      setShowInviteOtp(false);
      setInviteCode("");
      setMessage("");
    } catch {
      setError("Não foi possível contactar o serviço de autenticação.");
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    setError("");
    setMessage("");
    if (!email.trim()) {
      setError("Introduz o teu email para receberes o código de recuperação.");
      return;
    }
    setBusy(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim());
      if (resetError) {
        setError("Não foi possível enviar o código de recuperação. Confirma o email e tenta novamente.");
      } else {
        setShowInviteOtp(false);
        setShowRecoveryOtp(true);
        setInviteCode("");
        setMessage("Se existir uma conta associada a este email, receberás um código de oito algarismos para recuperar a palavra-passe.");
      }
    } catch {
      setError("Não foi possível contactar o serviço de autenticação.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyRecoveryOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = inviteCode.replace(/\s/g, "");
    if (!normalizedEmail || !/^\d{8}$/.test(normalizedCode)) {
      setError("Introduz o email da conta e o código de recuperação de oito algarismos.");
      return;
    }
    setBusy(true);
    try {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email: normalizedEmail,
        token: normalizedCode,
        type: "recovery",
      });
      if (verifyError || !data.session) {
        setError("Não foi possível validar o código de recuperação. Confirma o email e o código ou pede um novo código.");
        return;
      }
      window.history.replaceState(null, document.title, window.location.pathname + window.location.search);
      setIsManagedInviteFlow(["staff", "player"].includes(String(data.session.user.user_metadata?.invite_kind)));
      setSession(data.session);
      setPasswordSetupRequired(true);
      setShowRecoveryOtp(false);
      setInviteCode("");
      setMessage("");
    } catch {
      setError("Não foi possível contactar o serviço de autenticação.");
    } finally {
      setBusy(false);
    }
  };

  const handleSetPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      setError("A palavra-passe deve ter pelo menos 12 caracteres, incluindo maiúscula, minúscula, número e símbolo.");
      return;
    }
    if (password !== confirmPassword) {
      setError("As palavras-passe não coincidem.");
      return;
    }
    setBusy(true);
    try {
      const { data: updatedAuth, error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError || !updatedAuth.user) {
        setError("Não foi possível definir a palavra-passe. Pede uma nova ligação de convite ou recuperação.");
        return;
      }
      // O convite identifica este fluxo; a função valida o perfil com privilégios
      // de servidor, evitando uma consulta a profiles que pode ser bloqueada por RLS.
      if (isManagedInviteFlow) {
        const { error: activationError } = await supabase.functions.invoke("accept-staff-invite", { body: {} });
        if (activationError) {
          let activationMessage = "A ativação não foi concluída. A palavra-passe já ficou guardada.";
          if (activationError && typeof activationError === "object" && "context" in activationError) {
            const context = (activationError as { context?: unknown }).context;
            if (context instanceof Response) {
              try {
                const payload = await context.clone().json() as { error?: unknown; diagnostic?: unknown };
                if (typeof payload.error === "string" && payload.error.trim()) activationMessage = payload.error;
                if (typeof payload.diagnostic === "string" && payload.diagnostic.trim()) {
                  activationMessage = `${activationMessage} (diagnóstico: ${payload.diagnostic})`;
                }
              } catch {
                // Mantém a mensagem segura se a resposta não tiver JSON válido.
              }
            }
          }
          console.error("Falha ao ativar convite Staff:", activationError);
          setError(activationMessage);
          return;
        }
      }
      window.history.replaceState(null, document.title, window.location.pathname + window.location.search);
      setPasswordSetupRequired(false);
      setIsManagedInviteFlow(false);
      setPassword("");
      setConfirmPassword("");
      if (isManagedInviteFlow) setProfileRefresh((current) => current + 1);
    } catch {
      setError("Não foi possível contactar o serviço de autenticação.");
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteFirstAccess = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError("Introduz o email associado à conta.");
      return;
    }
    if (password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      setError("A palavra-passe deve ter pelo menos 12 caracteres, incluindo maiúscula, minúscula, número e símbolo.");
      return;
    }
    if (password !== confirmPassword) {
      setError("As palavras-passe não coincidem.");
      return;
    }
    setBusy(true);
    try {
      const { data, error: setupError } = await supabase.functions.invoke("complete-first-access", {
        body: { email: normalizedEmail, password, confirmPassword },
      });
      if (setupError || data?.error) throw new Error(data?.error || setupError?.message || "Não foi possível concluir o primeiro acesso.");
      setShowFirstAccess(false);
      setPassword("");
      setConfirmPassword("");
      setMessage(data?.message || "Conta ativada. Já podes iniciar sessão.");
    } catch (setupError) {
      setError(setupError instanceof Error ? setupError.message : "Não foi possível concluir o primeiro acesso.");
    } finally {
      setBusy(false);
    }
  };

  if (checkingSession) {
    return <main className="auth-loading"><span className="auth-spinner" /><p>A verificar sessão segura…</p></main>;
  }

  if (session && passwordSetupRequired) {
    return (
      <main className="auth-page">
        <section className="auth-visual" aria-label="Plataforma privada de futsal">
          <a className="brand auth-brand" href="#password"><span className="brand-mark">PF</span><span><strong>PLATAFORMA</strong><small>FUTSAL</small></span></a>
          <div className="auth-visual-copy"><span className="eyebrow">ACESSO SEGURO</span><h1>O primeiro passo para entrar em campo.</h1><p>Define uma palavra-passe pessoal para protegeres o acesso à plataforma.</p></div>
          <div className="auth-court-art" aria-hidden="true"><span /><i /><b /></div>
          <span className="auth-visual-foot">ACESSO EXCLUSIVO A UTILIZADORES AUTORIZADOS</span>
        </section>
        <section className="auth-panel" id="password">
          <div className="auth-form-wrap">
            <span className="eyebrow">CONTA CONVIDADA</span>
            <h2>Definir palavra-passe</h2>
            <p className="auth-intro">Escolhe uma palavra-passe segura para ativares o teu acesso.</p>
            <form className="auth-form" onSubmit={handleSetPassword}>
              <label htmlFor="new-password">Nova palavra-passe</label>
              <div className="auth-password-field"><input id="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo de 12 caracteres" required /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}>{showPassword ? "Ocultar" : "Mostrar"}</button></div>
              <label htmlFor="confirm-password">Confirmar palavra-passe</label>
              <input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Repete a palavra-passe" required />
              <p className="auth-password-hint">Pelo menos 12 caracteres, com maiúscula, minúscula, número e símbolo.</p>
              {error && <p className="auth-feedback auth-error" role="alert">{error}</p>}
              <button className="auth-submit" type="submit" disabled={busy}>{busy ? "A guardar…" : "Guardar palavra-passe"}</button>
            </form>
            <div className="auth-security"><span className="auth-lock" aria-hidden="true">⌑</span><span>A palavra-passe é enviada diretamente ao serviço de autenticação seguro.</span></div>
          </div>
          <footer className="auth-footer">PLATAFORMA FUTSAL <span>·</span> ACESSO SEGURO</footer>
        </section>
      </main>
    );
  }

  if (session && profileLoading) {
    return <main className="auth-loading"><span className="auth-spinner" /><p>A carregar o perfil e as permissões…</p></main>;
  }

  if (session && profileError) {
    return (
      <main className="auth-page">
        <section className="auth-panel">
          <div className="auth-form-wrap">
            <span className="eyebrow">VALIDAÇÃO DE CONTA</span>
            <h2>Não foi possível validar o acesso</h2>
            <p className="auth-feedback auth-error" role="alert">{profileError}</p>
            <button className="auth-submit" onClick={() => void supabase.auth.signOut()}>Terminar sessão</button>
          </div>
        </section>
      </main>
    );
  }

  if (session && profile && profile.status !== "ativo") {
    return (
      <main className="auth-page">
        <section className="auth-panel">
          <div className="auth-form-wrap">
            <span className="eyebrow">CONTA NÃO ATIVA</span>
            <h2>Acesso indisponível</h2>
            <p className="auth-feedback auth-error" role="alert">O estado desta conta é «{profile.status}». Contacta o administrador da plataforma.</p>
            <button className="auth-submit" onClick={() => void supabase.auth.signOut()}>Terminar sessão</button>
          </div>
        </section>
      </main>
    );
  }

  if (session && profile && !["administrador_principal", "treinador_principal", "staff", "jogadora"].includes(profile.role)) {
    return (
      <main className="auth-page">
        <section className="auth-panel">
          <div className="auth-form-wrap">
            <span className="eyebrow">ACESSO RESTRITO</span>
            <h2>Sem permissões para este painel</h2>
            <p className="auth-intro">Esta conta não tem um papel autorizado para aceder à plataforma.</p>
            <button className="auth-submit" onClick={() => void supabase.auth.signOut()}>Terminar sessão</button>
          </div>
        </section>
      </main>
    );
  }

  if (session && profile) return <Dashboard profile={profile} />;

  return (
    <main className="auth-page">
      <section className="auth-visual" aria-label="Plataforma privada de futsal">
        <a className="brand auth-brand" href="#login" aria-label="Plataforma Futsal"><span className="brand-mark">PF</span><span><strong>PLATAFORMA</strong><small>FUTSAL</small></span></a>
        <div className="auth-visual-copy"><span className="eyebrow">GESTÃO · ANÁLISE · EVOLUÇÃO</span><h1>O jogo prepara-se muito antes do apito inicial.</h1><p>Um espaço privado para organizar, acompanhar e desenvolver todas as dimensões da equipa.</p></div>
        <div className="auth-court-art" aria-hidden="true"><span /><i /><b /></div>
        <span className="auth-visual-foot">ACESSO EXCLUSIVO A UTILIZADORES AUTORIZADOS</span>
      </section>
      <section className="auth-panel" id="login">
        <div className="auth-form-wrap">
          <span className="eyebrow">BEM-VINDO DE VOLTA</span><h2>Iniciar sessão</h2><p className="auth-intro">Introduz as tuas credenciais para acederes à plataforma.</p>
          <form className="auth-form" onSubmit={handleLogin}>
            <label htmlFor="auth-email">Email</label><input id="auth-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@exemplo.pt" required />
            <div className="auth-password-label"><label htmlFor="auth-password">Palavra-passe</label><button type="button" onClick={() => void handlePasswordReset()} disabled={busy}>Esqueceste-te?</button></div>
            <div className="auth-password-field"><input id="auth-password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Introduz a tua palavra-passe" required /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}>{showPassword ? "Ocultar" : "Mostrar"}</button></div>
            {error && <p className="auth-feedback auth-error" role="alert">{error}</p>}
            {message && <p className="auth-feedback auth-success" role="status">{message}</p>}
            <button className="auth-submit" type="submit" disabled={busy}>{busy ? "A processar…" : "Entrar na plataforma"}</button>
          </form>
          <div className="auth-security"><span className="auth-lock" aria-hidden="true">⌑</span><span>Acesso privado. As contas são criadas apenas pelos responsáveis autorizados da plataforma.</span></div>
          <div className="auth-invite-entry">
            {showRecoveryOtp ? (
              <form className="auth-form auth-invite-form" onSubmit={handleVerifyRecoveryOtp}>
                <h3>Recuperar palavra-passe por código</h3>
                <p className="auth-intro">Introduz o email da conta e o código de recuperação de oito algarismos enviado por email.</p>
                <label htmlFor="recovery-email">Email da conta</label>
                <input id="recovery-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@exemplo.pt" required />
                <label htmlFor="recovery-code">Código de recuperação</label>
                <input id="recovery-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} value={inviteCode} onChange={(event) => setInviteCode(event.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="12345678" required />
                <button className="auth-submit" type="submit" disabled={busy}>{busy ? "A validar…" : "Validar código e continuar"}</button>
                <button type="button" className="auth-invite-toggle" onClick={() => { setShowRecoveryOtp(false); setInviteCode(""); setError(""); setMessage(""); }}>Voltar ao início de sessão</button>
              </form>
            ) : showFirstAccess ? (
              <form className="auth-form auth-invite-form" onSubmit={handleCompleteFirstAccess}>
                <h3>Primeiro acesso</h3>
                <p className="auth-intro">Introduz o email da conta criada pelo responsável da plataforma e define a tua palavra-passe.</p>
                <label htmlFor="first-access-email">Email da conta</label>
                <input id="first-access-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@exemplo.pt" required />
                <label htmlFor="first-access-password">Nova palavra-passe</label>
                <input id="first-access-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo de 12 caracteres" required />
                <label htmlFor="first-access-confirm">Confirmar palavra-passe</label>
                <input id="first-access-confirm" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Repete a palavra-passe" required />
                <p className="auth-password-hint">Pelo menos 12 caracteres, com maiúscula, minúscula, número e símbolo.</p>
                <button className="auth-submit" type="submit" disabled={busy}>{busy ? "A ativar conta…" : "Definir palavra-passe e ativar"}</button>
                <button type="button" className="auth-invite-toggle" onClick={() => { setShowFirstAccess(false); setPassword(""); setConfirmPassword(""); setError(""); setMessage(""); }}>Voltar ao início de sessão</button>
              </form>
            ) : (
              <button type="button" className="auth-invite-toggle" onClick={() => { setShowFirstAccess(true); setShowInviteOtp(false); setError(""); setMessage(""); }}>
                Primeiro acesso · Definir palavra-passe
              </button>
            )}
          </div>
          <p className="auth-no-account">Não tens acesso? Contacta o administrador da plataforma.</p>
        </div>
        <footer className="auth-footer">PLATAFORMA FUTSAL <span>·</span> ACESSO SEGURO</footer>
      </section>
    </main>
  );
}

export default function App() {
  return <AuthGate />;
}