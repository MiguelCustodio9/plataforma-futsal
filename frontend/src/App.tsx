import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";
import { supabase, testSupabaseConnection } from "./lib/supabase";
import { recordAccessActivity } from "./lib/accessActivity";
import { formatDatePt, formatDateTimePt } from "./lib/dateFormat";
import { downloadClubPdf } from "./lib/pdfExport";
const PlatformSettings = lazy(() => import("./PlatformSettings").then((module) => ({ default: module.PlatformSettings })));
const SecurityActivity = lazy(() => import("./SecurityActivity").then((module) => ({ default: module.SecurityActivity })));
const UsageLimits = lazy(() => import("./UsageLimits").then((module) => ({ default: module.UsageLimits })));
const PlayerRoster = lazy(() => import("./PlayerRoster").then((module) => ({ default: module.PlayerRoster })));
const TrainerAccessInsights = lazy(() => import("./TrainerAccessInsights").then((module) => ({ default: module.TrainerAccessInsights })));
const CompetitionManagement = lazy(() => import("./CompetitionManagement").then((module) => ({ default: module.CompetitionManagement })));
const MatchManagement = lazy(() => import("./MatchManagement").then((module) => ({ default: module.MatchManagement })));
const SportsStatisticsDashboard = lazy(() => import("./SportsStatisticsDashboard").then((module) => ({ default: module.SportsStatisticsDashboard })));
const TeamHomeDashboard = lazy(() => import("./TeamHomeDashboard").then((module) => ({ default: module.TeamHomeDashboard })));
const TrainingManagement = lazy(() => import("./TrainingManagement").then((module) => ({ default: module.TrainingManagement })));
const VideoLibrary = lazy(() => import("./VideoLibrary").then((module) => ({ default: module.VideoLibrary })));
const CalendarManagement = lazy(() => import("./CalendarManagement").then((module) => ({ default: module.CalendarManagement })));
const PlayerGames = lazy(() => import("./PlayerGames").then((module) => ({ default: module.PlayerGames })));
const PlayerTeamAnalysis = lazy(() => import("./PlayerTeamAnalysis").then((module) => ({ default: module.PlayerTeamAnalysis })));
const TrainerProfile = lazy(() => import("./TrainerProfile").then((module) => ({ default: module.TrainerProfile })));
import { CookieConsent } from "./CookieConsent";
import { PushNotifications } from "./PushNotifications";
import { NotificationCenter } from "./NotificationCenter";

function PlatformLogo({ className = "brand-mark" }: { className?: string }) {
  const [logoUrl, setLogoUrl] = useState("");
  useEffect(() => {
    let cancelled = false;
    const loadLogo = async () => {
      try {
        const { data, error } = await supabase.rpc("get_platform_club_emblem_path");
        if (error) throw error;
        if (!data) return;
        const { data: publicUrl } = supabase.storage.from("platform-branding").getPublicUrl(data);
        if (!cancelled) setLogoUrl(publicUrl.publicUrl);
      } catch (error) {
        console.warn("Não foi possível carregar o emblema do clube:", error);
      }
    };
    void loadLogo();
    return () => { cancelled = true; };
  }, []);
  return logoUrl
    ? <img className={`${className} platform-logo-image`} src={logoUrl} alt="Emblema do Núcleo" />
    : <span className={`${className} platform-logo-placeholder`} aria-label="Emblema do Núcleo" />;
}

const modules = [
  "Staff", "Plantel", "Competições", "Jogos", "Análise", "Treinos",
  "Biblioteca de vídeos", "Calendário",
];

const trainerModules = [
  "O meu perfil", "Staff", "Plantel", "Competições", "Jogos", "Análise", "Treinos",
  "Biblioteca de vídeos", "Controlo de atividade", "Calendário",
];

const administratorModules = [
  "Gestão de acessos", "Configurações da plataforma",
  "Segurança e atividade", "Utilização e limites",
];

const STAFF_CURRENT_SEASON_LABEL = "2026/2027";

const staffRoles = [
  "Treinador Principal", "Treinador Estagiário", "Treinador Adjunto", "Treinador de GR",
  "Delegado", "Presidente", "Diretor", "Fisioterapeuta", "Massagista", "Enfermeira", "Estagiário",
];

type StaffStatus = "Ativo" | "Por ativar" | "Suspenso" | "Arquivado";
type StaffMember = {
  id: string;
  profileId: string | null;
  name: string;
  fullName: string;
  email: string;
  birthDate: string;
  roles: string[];
  status: StaffStatus;
  photoPath: string | null;
  photoUrl: string;
  createdAt: string;
  accountDeletedAt: string | null;
};

type StaffGameHistoryRow = { match_id: string; opponent: string; competition: string; stage: string; competition_matches: { match_date: string | null; kickoff_time: string | null; match_type: string; home_score: number | null; away_score: number | null; status: string }[] | null };
type StaffDbRow = {
  id: string;
  profile_id: string | null;
  name: string;
  full_name: string;
  email: string;
  birth_date: string | null;
  photo_path: string | null;
  status: "pendente" | "convite_enviado" | "ativo" | "suspenso" | "convite_expirado" | "arquivado";
  created_at: string;
  account_deleted_at?: string | null;
  staff_member_roles: { role_name: string }[] | null;
};

const statusFromDatabase: Record<StaffDbRow["status"], StaffStatus> = {
  pendente: "Por ativar",
  convite_enviado: "Por ativar",
  ativo: "Ativo",
  suspenso: "Suspenso",
  convite_expirado: "Por ativar",
  arquivado: "Arquivado",
};


function calculateAge(birthDate: string): number | null {
  if (!birthDate) return null;
  const birth = new Date(`${birthDate}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const birthdayPending = today.getMonth() < birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
  if (birthdayPending) age -= 1;
  return age >= 0 ? age : null;
}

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
    photoPath: row.photo_path ?? null,
    photoUrl: "",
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
  const [notice, setNotice] = useAutoDismissMessage();
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("Todas");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [busy, setBusy] = useState(false);
  const [showTrainerForm, setShowTrainerForm] = useState(false);
  const [trainerAccountName, setTrainerAccountName] = useState("");
  const [trainerName, setTrainerName] = useState("");
  const [trainerEmail, setTrainerEmail] = useState("");
  const [trainerBirthDate, setTrainerBirthDate] = useState("");
  const [trainerFormError, setTrainerFormError] = useState("");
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

  const filteredAccounts = useMemo(() => accounts.filter((account) => {
    const search = [account.display_name, account.email, roleLabels[account.role]].join(" ").toLocaleLowerCase("pt-PT");
    return search.includes(query.toLocaleLowerCase("pt-PT")) &&
      (roleFilter === "Todas" || account.role === roleFilter) &&
      (statusFilter === "Todos" || account.status === statusFilter || (statusFilter === "convite_pendente" && account.status === "suspenso"));
  }), [accounts, query, roleFilter, statusFilter]);

  const counts = useMemo(() => ({
    total: accounts.length,
    active: accounts.filter((account) => account.status === "ativo").length,
    pending: accounts.filter((account) => account.status === "convite_pendente" || account.status === "suspenso").length,
    suspended: accounts.filter((account) => account.status === "suspenso").length,
  }), [accounts]);

  const createTrainerPrincipal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const accountName = trainerAccountName.trim();
    const fullName = trainerName.trim();
    const email = trainerEmail.trim().toLocaleLowerCase("pt-PT");
    if (!accountName || !fullName || !trainerBirthDate || trainerBirthDate > new Date().toISOString().slice(0, 10) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setTrainerFormError("Preenche o nome identificativo da conta, o nome completo, uma data de nascimento válida e um endereço de email válido.");
      return;
    }
    setBusy(true);
    setError("");
    setTrainerFormError("");
    setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("manage-platform-access", {
        body: { action: "create_trainer_principal", name: accountName, fullName, birthDate: trainerBirthDate, email },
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
      setNotice(typeof data?.message === "string" ? data.message : "Conta de Treinador Principal criada.");
      setTrainerAccountName("");
      setTrainerName("");
      setTrainerEmail("");
      setTrainerBirthDate("");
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

  const statusLabel = (status: PlatformAccount["status"]) => ({
    ativo: "Ativa",
    convite_pendente: "Por ativar",
    suspenso: "Por ativar",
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
          <div className="trainer-form-intro"><span className="trainer-form-icon" aria-hidden="true">＋</span><p id="create-trainer-description">Preenche os dados pessoais e de acesso da pessoa que vai assumir a gestão desportiva da plataforma. Será criada uma nova ficha Staff e uma conta de Treinador Principal.</p></div>
          <form className="trainer-create-form" onSubmit={(event) => void createTrainerPrincipal(event)} noValidate>
            <div className="trainer-form-section"><span className="trainer-form-step">01</span><div><h3>Dados pessoais</h3><p>Identificação da pessoa responsável pela equipa.</p></div></div>
            <label htmlFor="trainer-account-name"><span className="trainer-field-label">Nome <span className="required-mark">*</span></span><input id="trainer-account-name" name="name" type="text" autoComplete="nickname" value={trainerAccountName} onChange={(event) => { setTrainerAccountName(event.target.value); setTrainerFormError(""); }} placeholder="Ex.: Ana" required maxLength={80} /><small>Nome identificativo apresentado na conta e na plataforma.</small></label>
            <label htmlFor="trainer-display-name"><span className="trainer-field-label">Nome completo <span className="required-mark">*</span></span><input id="trainer-display-name" name="fullName" type="text" autoComplete="name" value={trainerName} onChange={(event) => { setTrainerName(event.target.value); setTrainerFormError(""); }} placeholder="Ex.: Ana Maria Silva" required maxLength={120} /></label>
            <label htmlFor="trainer-birth-date"><span className="trainer-field-label">Data de nascimento <span className="required-mark">*</span></span><input id="trainer-birth-date" name="birthDate" type="date" lang="pt-PT" autoComplete="bday" value={trainerBirthDate} onChange={(event) => { setTrainerBirthDate(event.target.value); setTrainerFormError(""); }} max={new Date().toISOString().slice(0, 10)} required /></label>
            <div className="trainer-form-section"><span className="trainer-form-step">02</span><div><h3>Dados de acesso</h3><p>Email utilizado para iniciar sessão.</p></div></div>
            <label htmlFor="trainer-invite-email"><span className="trainer-field-label">Email de acesso <span className="required-mark">*</span></span><input id="trainer-invite-email" name="email" type="email" inputMode="email" autoComplete="email" value={trainerEmail} onChange={(event) => { setTrainerEmail(event.target.value); setTrainerFormError(""); }} placeholder="nome@exemplo.pt" required maxLength={320} /><small>Este endereço será utilizado para iniciar sessão e definir a palavra-passe no primeiro acesso.</small></label>
            {trainerFormError && <p className="trainer-form-error" role="alert">{trainerFormError}</p>}
            <div className="trainer-invite-preview"><span className="trainer-preview-check" aria-hidden="true">✓</span><div><strong>O que acontece a seguir?</strong><p>É criada uma nova conta com o perfil Treinador Principal e uma ficha Staff com o nome identificativo, o nome completo e a data de nascimento indicados. A pessoa poderá abrir a plataforma, escolher «Primeiro acesso» e definir a sua palavra-passe.</p></div></div>
            <div className="modal-actions trainer-form-actions"><button type="button" className="secondary-button" onClick={() => { setShowTrainerForm(false); setTrainerFormError(""); }} disabled={busy}>Cancelar</button><button type="submit" className="primary-button" disabled={busy}>{busy ? "A criar conta…" : "Criar conta"}</button></div>
          </form>
        </section>
      </div>}
      <section className="staff-stats" aria-label="Resumo das contas">
        <article><span>Total de contas</span><strong>{counts.total}</strong></article>
        <article><span>Ativas</span><strong>{counts.active}</strong></article>
        <article><span>Por ativar</span><strong>{counts.pending}</strong></article>
      </section>
      <section className="staff-toolbar" aria-label="Pesquisa e filtros de contas">
        <label className="search-field"><span>Pesquisar</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou email..." /></label>
        <label><span>Perfil</span><select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="Todas">Todos os perfis</option><option value="administrador_principal">Administrador Principal</option><option value="treinador_principal">Treinador Principal</option><option value="staff">Staff</option><option value="jogadora">Jogadora</option></select></label>
        <label><span>Estado</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="Todos">Todos os estados</option><option value="ativo">Ativa</option><option value="convite_pendente">Por ativar</option></select></label>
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
                <div className="access-last-seen">{account.last_sign_in_at ? formatDateTimePt(account.last_sign_in_at) : "Ainda sem sessão"}</div>
                <div className="staff-actions access-actions">
                  {account.id !== currentProfileId && ((["treinador_principal", "staff"].includes(account.role) && account.staff_member_id) || account.role === "jogadora") && <button className="danger-button" onClick={() => setDeleteTarget(account)}>Eliminar conta</button>}
                  {!((account.id !== currentProfileId && ((["treinador_principal", "staff"].includes(account.role) && Boolean(account.staff_member_id)) || account.role === "jogadora"))) && <span className="access-no-action">—</span>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      {error && !(loading || accounts.length === 0) && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="demo-notice" role="status">{notice}</p>}
      <p className="demo-notice">O estado da conta é apenas informativo. A gestão permite criar contas e remover acessos, preservando as fichas e o histórico desportivo.</p>
      {deleteTarget && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setDeleteTarget(null); }}>
        <section className="staff-modal" role="dialog" aria-modal="true" aria-labelledby="delete-access-title">
          <div className="modal-heading"><div><span className="eyebrow">SEGURANÇA DA CONTA</span><h2 id="delete-access-title">Eliminar conta de acesso</h2></div><button className="icon-button" onClick={() => setDeleteTarget(null)} aria-label="Fechar" disabled={busy}>×</button></div>
          <p>Vais eliminar o acesso de <strong>{deleteTarget.display_name}</strong> ({deleteTarget.email}). A pessoa deixará de conseguir iniciar sessão. {deleteTarget.role === "jogadora" ? "A ficha da atleta e o histórico desportivo serão preservados." : "A ficha Staff, as funções e o histórico desportivo serão preservados."} Esta ação não pode ser anulada.</p>
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setDeleteTarget(null)} disabled={busy}>Cancelar</button><button type="button" className="danger-button" onClick={() => void deleteAccessAccount()} disabled={busy}>{busy ? "A eliminar…" : "Confirmar eliminação"}</button></div>
        </section>
      </div>}
    </div>
  );
}

function Dashboard({ profile, onProfileUpdated }: { profile: UserProfile; onProfileUpdated: (name: string) => void }) {
  const canManageStaff = profile.role === "treinador_principal";
  const visibleModules = profile.role === "administrador_principal"
    ? administratorModules
    : profile.role === "staff" || profile.role === "treinador_principal"
      ? (profile.role === "treinador_principal" ? trainerModules : ["O meu perfil", ...modules])
      : profile.role === "jogadora"
        ? ["O meu perfil", "Os meus treinos", "Os meus jogos", "Competições", "Análise coletiva", "Biblioteca de vídeos", "Calendário"]
        : modules;
  useEffect(() => {
    void testSupabaseConnection();
  }, []);

  const activeAreaStorageKey = `futsal-active-area:${profile.id}`;
  const [activeArea, setActiveArea] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedArea = params.get("notificationArea");
    try {
      const saved = sessionStorage.getItem(activeAreaStorageKey) ?? sessionStorage.getItem("futsal-active-area");
      if (requestedArea && (visibleModules.includes(requestedArea) || requestedArea === "Painel inicial")) return requestedArea;
      return profile.role === "jogadora"
        ? (saved && visibleModules.includes(saved) ? saved : "O meu perfil")
        : saved && (visibleModules.includes(saved) || saved === "Painel inicial") ? saved : "Painel inicial";
    } catch { return requestedArea || (profile.role === "jogadora" ? "O meu perfil" : "Painel inicial"); }
  });
  const [pendingCompetitionId, setPendingCompetitionId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("notificationCompetitionId"));
  const [pendingTrainingId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("notificationTrainingId"));
  const [pendingMatchId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("notificationMatchId"));
  const [pendingPlayerId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("notificationPlayerId"));
  const [pendingPlayerTab] = useState<string | null>(() => new URLSearchParams(window.location.search).get("notificationTab"));
  const [pendingCalendarId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("notificationCalendarId"));
  const [pendingVideoId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("notificationVideoId"));
  useEffect(() => {
    try { sessionStorage.setItem(activeAreaStorageKey, activeArea); } catch { /* O armazenamento da sessão pode estar indisponível. */ }
  }, [activeArea, activeAreaStorageKey]);

  // Guarda a posição de leitura por perfil e área e recupera-a depois de um F5.
  // A reposição espera que o conteúdo dinâmico da página estabilize para não saltar
  // para uma posição errada enquanto os dados ainda estão a ser carregados.
  useEffect(() => {
    const scrollStorageKey = `futsal-scroll:${profile.id}:${encodeURIComponent(activeArea)}`;
    let savedScrollY = 0;
    try {
      savedScrollY = Math.max(0, Number(sessionStorage.getItem(scrollStorageKey) ?? 0) || 0);
    } catch { /* O armazenamento da sessão pode estar indisponível. */ }

    let restored = false;
    let quietTimer: number | undefined;
    let maxRestoreTimer: number | undefined;
    let observer: MutationObserver | undefined;
    let resizeObserver: ResizeObserver | undefined;

    const savePosition = () => {
      if (restored) {
        try { sessionStorage.setItem(scrollStorageKey, String(window.scrollY)); } catch { /* O armazenamento da sessão pode estar indisponível. */ }
      }
    };
    const restorePosition = () => {
      if (restored) return;
      restored = true;
      if (quietTimer !== undefined) window.clearTimeout(quietTimer);
      if (maxRestoreTimer !== undefined) window.clearTimeout(maxRestoreTimer);
      observer?.disconnect();
      resizeObserver?.disconnect();
      window.scrollTo(0, savedScrollY);
    };
    const scheduleRestore = () => {
      if (restored || savedScrollY <= 0) return;
      if (quietTimer !== undefined) window.clearTimeout(quietTimer);
      quietTimer = window.setTimeout(() => {
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        if (maxScroll >= savedScrollY) restorePosition();
      }, 450);
    };

    window.addEventListener("scroll", savePosition, { passive: true });
    window.addEventListener("pagehide", savePosition);

    if (savedScrollY > 0) {
      const contentRoot = document.querySelector(".main-area") ?? document.body;
      observer = new MutationObserver(scheduleRestore);
      observer.observe(contentRoot, { childList: true, subtree: true, attributes: true });
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(scheduleRestore);
        resizeObserver.observe(contentRoot);
      }
      scheduleRestore();
      maxRestoreTimer = window.setTimeout(restorePosition, 8000);
    } else {
      restored = true;
    }

    return () => {
      savePosition();
      window.removeEventListener("scroll", savePosition);
      window.removeEventListener("pagehide", savePosition);
      if (quietTimer !== undefined) window.clearTimeout(quietTimer);
      if (maxRestoreTimer !== undefined) window.clearTimeout(maxRestoreTimer);
      observer?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [profile.id, activeArea]);
  const [headerPhotoUrl, setHeaderPhotoUrl] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuToggleRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadHeaderPhoto = async () => {
      setHeaderPhotoUrl("");
      if (!profile.id || profile.role === "administrador_principal") return;
      try {
        const table = profile.role === "jogadora" ? "players" : "staff_members";
        const { data, error } = await supabase.from(table).select("photo_path").eq("profile_id", profile.id).maybeSingle();
        if (error) throw error;
        if (!data?.photo_path) return;
        const { data: signed, error: signedError } = await supabase.storage.from("profile-photos").createSignedUrl(data.photo_path, 3600);
        if (signedError) throw signedError;
        if (!cancelled) setHeaderPhotoUrl(signed.signedUrl);
      } catch (photoError) {
        console.warn("Não foi possível carregar a fotografia do cabeçalho:", photoError);
      }
    };
    void loadHeaderPhoto();
    return () => { cancelled = true; };
  }, [profile.id, profile.role, profile.displayName]);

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
  const [staffWhoLeftClub, setStaffWhoLeftClub] = useState<string[]>([]);
  const [staffDepartureTarget, setStaffDepartureTarget] = useState<StaffMember | null>(null);
  const [staffDepartureBusy, setStaffDepartureBusy] = useState(false);
  const [staffDepartureError, setStaffDepartureError] = useState("");
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffError, setStaffError] = useState("");
  const [savingStaff, setSavingStaff] = useState(false);
  const [invitingStaffId, setInvitingStaffId] = useState<string | null>(null);
  const [viewingStaff, setViewingStaff] = useState<StaffMember | null>(null);
  const [staffGameHistory, setStaffGameHistory] = useState<StaffGameHistoryRow[]>([]);
  const [staffGamesLoading, setStaffGamesLoading] = useState(false);
  const [staffGamesError, setStaffGamesError] = useState("");
  const [staffPhotoUploading, setStaffPhotoUploading] = useState(false);
  const [staffPhotoError, setStaffPhotoError] = useState("");
  const [staffCropSource, setStaffCropSource] = useState("");
  const [staffCropZoom, setStaffCropZoom] = useState(1);
  const [staffCropOffset, setStaffCropOffset] = useState({ x: 0, y: 0 });
  const [staffPhotoPreview, setStaffPhotoPreview] = useState<{ file: File; url: string } | null>(null);
  const staffCropStageRef = useRef<HTMLDivElement>(null);
  const staffCropImageRef = useRef<HTMLImageElement>(null);
  const staffCropDragRef = useRef<{ pointerId: number; x: number; y: number; offsetX: number; offsetY: number } | null>(null);

  useEffect(() => {
    return () => {
      if (staffPhotoPreview?.url) URL.revokeObjectURL(staffPhotoPreview.url);
    };
  }, [staffPhotoPreview]);

  useEffect(() => {
    return () => {
      if (staffCropSource) URL.revokeObjectURL(staffCropSource);
    };
  }, [staffCropSource]);
  const [accountActionMember, setAccountActionMember] = useState<StaffMember | null>(null);
  const [accountAction, setAccountAction] = useState<"delete_account" | null>(null);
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
        .select("id, profile_id, name, full_name, email, birth_date, photo_path, status, created_at, account_deleted_at, staff_member_roles(role_name)")
        .order("created_at", { ascending: false });
      // Mantém o módulo utilizável enquanto a migration de auditoria ainda não foi aplicada.
      if (error && error.message.includes("account_deleted_at")) {
        const legacyResult = await supabase
          .from("staff_members")
          .select("id, profile_id, name, full_name, email, birth_date, photo_path, status, created_at, staff_member_roles(role_name)")
          .order("created_at", { ascending: false });
        data = legacyResult.data as unknown as typeof data;
        error = legacyResult.error;
      }
      if (error) throw error;
      const rows = (data ?? []) as StaffDbRow[];
      const photoPaths = [...new Set(rows.flatMap((row) => row.photo_path ? [row.photo_path] : []))];
      const photoUrlByPath = new Map<string, string>();
      if (photoPaths.length) {
        const { data: signedPhotos, error: photoError } = await supabase.storage.from("profile-photos").createSignedUrls(photoPaths, 3600);
        if (photoError) console.warn("Não foi possível carregar as fotografias do Staff:", photoError.message);
        for (const photo of signedPhotos ?? []) {
          if (photo.path && photo.signedUrl) photoUrlByPath.set(photo.path, photo.signedUrl);
        }
      }
      setStaff(rows.map((row) => ({
        ...mapStaffRow({ ...row, account_deleted_at: row.account_deleted_at ?? null }),
        photoUrl: row.photo_path ? photoUrlByPath.get(row.photo_path) ?? "" : "",
      })));
      const { data: clubStatus, error: clubStatusError } = await supabase.functions.invoke("manage-player-account", {
        body: { action: "get_staff_club_statuses", seasonLabel: STAFF_CURRENT_SEASON_LABEL },
      });
      if (clubStatusError || clubStatus?.error) throw new Error(clubStatus?.error || clubStatusError?.message || "Não foi possível consultar a situação no clube.");
      setStaffWhoLeftClub(Array.isArray(clubStatus?.leftStaffIds) ? clubStatus.leftStaffIds : []);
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


  useEffect(() => {
    if (!viewingStaff) { setStaffGameHistory([]); return; }
    let active = true;
    setStaffGamesLoading(true);
    setStaffGamesError("");
    setStaffGameHistory([]);
    void (async () => {
      try {
        const { data: squad, error: squadError } = await supabase.from("match_staff_squad")
          .select("match_id").eq("staff_member_id", viewingStaff.id);
        if (squadError) throw squadError;
        const ids = [...new Set((squad ?? []).map(row => row.match_id))];
        if (!ids.length) { if (active) setStaffGameHistory([]); return; }
        const { data: matches, error: matchError } = await supabase.from("competition_matches")
          .select("id,match_date,kickoff_time,match_type,home_score,away_score,status,competition_id,phase_id,group_id,round_number,home_participant_id,away_participant_id,home_is_own_team,opponent_club_id")
          .in("id", ids).order("match_date", { ascending: false, nullsFirst: false });
        if (matchError) throw matchError;
        const games = matches ?? [];
        const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))];
        const participantIds = unique(games.map(m => m.home_is_own_team ? m.away_participant_id : m.home_participant_id));
        const [participants, competitions, phases, groups] = await Promise.all([
          participantIds.length ? supabase.from("competition_participants").select("id,club_id").in("id", participantIds) : Promise.resolve({data: [], error: null}),
          unique(games.map(m => m.competition_id)).length ? supabase.from("competitions").select("id,name").in("id", unique(games.map(m => m.competition_id))) : Promise.resolve({data: [], error: null}),
          unique(games.map(m => m.phase_id)).length ? supabase.from("competition_phases").select("id,name").in("id", unique(games.map(m => m.phase_id))) : Promise.resolve({data: [], error: null}),
          unique(games.map(m => m.group_id)).length ? supabase.from("competition_groups").select("id,name").in("id", unique(games.map(m => m.group_id))) : Promise.resolve({data: [], error: null}),
        ]);
        for (const result of [participants, competitions, phases, groups]) if (result.error) throw result.error;
        const clubIds = unique([...games.map(m => m.opponent_club_id), ...(participants.data ?? []).map(p => p.club_id)]);
        const clubs = clubIds.length ? await supabase.from("clubs").select("id,name,short_name").in("id", clubIds) : {data: [], error: null};
        if (clubs.error) throw clubs.error;
        const participantMap = new Map((participants.data ?? []).map(p => [p.id, p.club_id]));
        const clubMap = new Map((clubs.data ?? []).map(c => [c.id, c.short_name || c.name]));
        const competitionMap = new Map((competitions.data ?? []).map(c => [c.id, c.name]));
        const phaseMap = new Map((phases.data ?? []).map(p => [p.id, p.name]));
        const groupMap = new Map((groups.data ?? []).map(g => [g.id, g.name]));
        if (active) setStaffGameHistory(games.map(match => {
          const participantId = match.home_is_own_team ? match.away_participant_id : match.home_participant_id;
          const clubId = match.match_type === "friendly" ? match.opponent_club_id : participantMap.get(participantId ?? "");
          return {
            match_id: match.id, competition_matches: [match],
            opponent: clubMap.get(clubId ?? "") || "Adversário por definir",
            competition: competitionMap.get(match.competition_id ?? "") || (match.match_type === "friendly" ? "Amigável" : "Competição por definir"),
            stage: [phaseMap.get(match.phase_id ?? ""), groupMap.get(match.group_id ?? ""), match.round_number && match.competition_id ? "Jornada " + match.round_number : null].filter(Boolean).join(" · ") || (match.match_type === "friendly" ? "—" : "Fase/jornada por definir"),
          };
        }));
      } catch (error) {
        console.warn("Não foi possível carregar o histórico de jogos do Staff:", error);
        if (active) { setStaffGameHistory([]); setStaffGamesError("Não foi possível carregar o registo de acompanhamento. Tenta novamente."); }
      } finally { if (active) setStaffGamesLoading(false); }
    })();
    return () => { active = false; };
  }, [viewingStaff]);

  const exportStaffDirectory = () => {
    // Ordem hierárquica do diretório; para várias funções, prevalece a de maior prioridade.
    const rolePriority = [
      "Treinador Principal", "Treinador Adjunto", "Treinador de GR",
      "Treinador Estagiário", "Presidente", "Diretor", "Delegado",
      "Fisioterapeuta", "Enfermeira", "Massagista", "Estagiário",
    ];
    const priority = (roles: string[]) => Math.min(
      rolePriority.length,
      ...roles.map(role => {
        const index = rolePriority.indexOf(role);
        return index < 0 ? rolePriority.length : index;
      }),
    );
    const people = staff.filter(member => member.status !== "Arquivado").sort((a,b)=>priority(a.roles)-priority(b.roles)||a.name.localeCompare(b.name,"pt-PT")).map(member => ({
      name: member.name,
      subtitle: member.roles.join(" · ") || "Sem função atribuída",
      age: calculateAge(member.birthDate) === null ? "Idade não indicada" : calculateAge(member.birthDate) + " anos",
      photoUrl: member.photoUrl,
      leftClub: staffWhoLeftClub.includes(member.id),
    }));
    void downloadClubPdf("Equipa técnica", "Diretório do Staff", [{title:"Elementos do Staff",people}], "staff-nucleo-scp-cb");
  };
  const exportStaffProfile = (member: StaffMember) => {
    const leftClub = staffWhoLeftClub.includes(member.id);
    void downloadClubPdf("Ficha individual do Staff", member.fullName || member.name, [
      {title:"Identificação e contactos",people:[{name:member.name,photoUrl:member.photoUrl,leftClub}],rows:[["Email",member.email||"—"],["Nome completo",member.fullName||"—"],["Idade",calculateAge(member.birthDate)===null?"—":calculateAge(member.birthDate)+" anos"],["Data de nascimento",member.birthDate?formatDatePt(member.birthDate):"—"],["Função",member.roles.join(" · ")||"Sem função atribuída"],["Situação no clube",leftClub?"Deixou o clube":"Integrado no clube"]]},
      {title:"Registo de acompanhamento",table:{headers:["Data","Adversário","Competição","Fase/Jornada","Tipo","Resultado"],rows:staffGameHistory.map(row=>{const match=row.competition_matches?.[0]??null;return [match?.match_date?formatDatePt(match.match_date) :"Por definir",row.opponent,row.competition,row.stage,match?.match_type==="friendly"?"Amigável":"Jogo oficial",!match||match.home_score===null||match.away_score===null?"Sem resultado":match.home_score+" – "+match.away_score];})}}
    ],"ficha-staff-"+member.name.toLocaleLowerCase("pt-PT").replace(/[^a-z0-9]+/g,"-"));
  };

  const saveStaffDeparture = async () => {
    if (!canManageStaff || !staffDepartureTarget || staffDepartureBusy) return;
    const member = staffDepartureTarget;
    const leftClub = !staffWhoLeftClub.includes(member.id);
    setStaffDepartureBusy(true);
    setStaffDepartureError("");
    try {
      const { data, error } = await supabase.functions.invoke("manage-player-account", {
        body: { action: "set_staff_club_status", staffId: member.id, leftClub, seasonLabel: STAFF_CURRENT_SEASON_LABEL },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Não foi possível atualizar a situação no clube.");
      setStaffWhoLeftClub(current => leftClub ? [...new Set([...current, member.id])] : current.filter(id => id !== member.id));
      setStaffDepartureTarget(null);
    } catch (error) {
      setStaffDepartureError(error instanceof Error ? error.message : "Não foi possível guardar a alteração.");
    } finally {
      setStaffDepartureBusy(false);
    }
  };

  const filteredStaff = useMemo(() => staff.filter((member) => {
    const matchesQuery = [member.name, member.fullName, member.email, ...member.roles]
      .join(" ").toLocaleLowerCase("pt-PT").includes(query.toLocaleLowerCase("pt-PT"));
    const matchesStatus = statusFilter === "Todos" || member.status === statusFilter;
    const matchesRole = roleFilter === "Todas" || member.roles.includes(roleFilter);
    return matchesQuery && matchesStatus && matchesRole;
  }), [staff, query, statusFilter, roleFilter]);

  const openNewForm = () => {
    if (!canManageStaff) return;
    setEditingId(null);
    setForm({ name: "", fullName: "", email: "", birthDate: "", roles: [] });
    setFormError("");
    setShowForm(true);
  };

  const openEditForm = (member: StaffMember) => {
    if (!canManageStaff) return;
    setEditingId(member.id);
    setForm({ name: member.name, fullName: member.fullName, email: member.email, birthDate: member.birthDate, roles: [...member.roles] });
    setFormError("");
    setShowForm(true);
  };

  const saveStaff = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManageStaff || savingStaff) return;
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

  const chooseStaffPhoto = (file: File) => {
    if (!canManageStaff || !viewingStaff || viewingStaff.profileId === profile.id) return;
    setStaffPhotoError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setStaffPhotoError("A fotografia tem de estar em formato JPG, PNG ou WEBP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setStaffPhotoError("A fotografia não pode ultrapassar 5 MB.");
      return;
    }
    if (staffCropSource) URL.revokeObjectURL(staffCropSource);
    if (staffPhotoPreview?.url) URL.revokeObjectURL(staffPhotoPreview.url);
    setStaffPhotoPreview(null);
    setStaffCropSource(URL.createObjectURL(file));
    setStaffCropZoom(1);
    setStaffCropOffset({ x: 0, y: 0 });
  };

  const closeStaffCrop = () => {
    if (staffCropSource) URL.revokeObjectURL(staffCropSource);
    setStaffCropSource("");
    staffCropDragRef.current = null;
  };

  const startStaffCropDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!staffCropStageRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    staffCropDragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      offsetX: staffCropOffset.x,
      offsetY: staffCropOffset.y,
    };
  };

  const moveStaffCropDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = staffCropDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const stage = staffCropStageRef.current;
    const image = staffCropImageRef.current;
    if (!stage || !image?.naturalWidth || !image.naturalHeight) return;
    const size = stage.clientWidth;
    const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight) * staffCropZoom;
    const renderedWidth = image.naturalWidth * scale;
    const renderedHeight = image.naturalHeight * scale;
    const maxX = Math.max(0, (renderedWidth - size) / 2);
    const maxY = Math.max(0, (renderedHeight - size) / 2);
    setStaffCropOffset({
      x: Math.max(-maxX, Math.min(maxX, drag.offsetX + event.clientX - drag.x)),
      y: Math.max(-maxY, Math.min(maxY, drag.offsetY + event.clientY - drag.y)),
    });
  };

  const finishStaffCropDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (staffCropDragRef.current?.pointerId === event.pointerId) staffCropDragRef.current = null;
  };

  const applyStaffCrop = () => {
    const image = staffCropImageRef.current;
    const stage = staffCropStageRef.current;
    if (!image || !stage || !image.naturalWidth || !image.naturalHeight) {
      setStaffPhotoError("Não foi possível preparar a fotografia. Tenta novamente.");
      return;
    }
    const size = stage.clientWidth;
    const baseScale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
    const scale = baseScale * staffCropZoom;
    const renderedWidth = image.naturalWidth * scale;
    const renderedHeight = image.naturalHeight * scale;
    const left = (size - renderedWidth) / 2 + staffCropOffset.x;
    const top = (size - renderedHeight) / 2 + staffCropOffset.y;
    const sourceX = Math.max(0, Math.min(image.naturalWidth, -left / scale));
    const sourceY = Math.max(0, Math.min(image.naturalHeight, -top / scale));
    const sourceSize = Math.min(size / scale, image.naturalWidth - sourceX, image.naturalHeight - sourceY);
    const outputSize = Math.max(1, Math.min(1024, Math.round(sourceSize)));
    const canvas = document.createElement("canvas");
    canvas.width = outputSize;
    canvas.height = outputSize;
    const context = canvas.getContext("2d");
    if (!context || sourceSize <= 0) {
      setStaffPhotoError("Não foi possível preparar a fotografia. Tenta novamente.");
      return;
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, outputSize, outputSize);
    canvas.toBlob((blob) => {
      if (!blob) {
        setStaffPhotoError("Não foi possível processar a fotografia. Tenta novamente.");
        return;
      }
      const cropped = new File([blob], "fotografia-staff.jpg", { type: "image/jpeg", lastModified: Date.now() });
      setStaffPhotoPreview({ file: cropped, url: URL.createObjectURL(blob) });
      closeStaffCrop();
      setStaffPhotoError("");
    }, "image/jpeg", 0.94);
  };

  const closeViewingStaff = () => {
    closeStaffCrop();
    setStaffPhotoPreview(null);
    setViewingStaff(null);
  };

  const saveStaffPhoto = async () => {
    if (!viewingStaff || !staffPhotoPreview || !canManageStaff || viewingStaff.profileId === profile.id) return;
    setStaffPhotoUploading(true);
    setStaffPhotoError("");
    const file = staffPhotoPreview.file;
    const photoPath = `staff/${viewingStaff.id}/${crypto.randomUUID()}.jpg`;
    try {
      const { error: uploadError } = await supabase.storage.from("profile-photos").upload(photoPath, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false,
      });
      if (uploadError) throw uploadError;

      const { error: updateError } = await supabase.from("staff_members")
        .update({ photo_path: photoPath }).eq("id", viewingStaff.id);
      if (updateError) {
        await supabase.storage.from("profile-photos").remove([photoPath]);
        throw updateError;
      }

      const { data: signed, error: signedError } = await supabase.storage
        .from("profile-photos").createSignedUrl(photoPath, 3600);
      if (signedError) throw signedError;

      const updatedMember = { ...viewingStaff, photoPath, photoUrl: signed.signedUrl };
      setViewingStaff(updatedMember);
      setStaff((current) => current.map((member) => member.id === updatedMember.id ? updatedMember : member));
      setStaffPhotoPreview(null);

      if (viewingStaff.photoPath?.startsWith(`staff/${viewingStaff.id}/`)) {
        const { error: removeError } = await supabase.storage.from("profile-photos").remove([viewingStaff.photoPath]);
        if (removeError) console.warn("Não foi possível remover a fotografia anterior:", removeError.message);
      }
    } catch (error) {
      console.error("Erro ao atualizar fotografia Staff:", error);
      setStaffPhotoError("Não foi possível guardar a fotografia. Confirma as permissões e tenta novamente.");
    } finally {
      setStaffPhotoUploading(false);
    }
  };

  const createStaffAccount = async (member: StaffMember) => {
    setInvitingStaffId(member.id);
    setStaffError("");
    try {
      const { error } = await supabase.functions.invoke("create-staff-account", {
        body: { staffMemberId: member.id },
      });
      if (error) throw error;
      await loadStaff();
    } catch (error) {
      console.error("Erro ao criar conta Staff:", error);
      let message = "Não foi possível criar a conta. Tenta novamente.";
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

  const toggleRole = (role: string) => {
    setForm((current) => ({
      ...current,
      roles: current.roles.includes(role) ? current.roles.filter((item) => item !== role) : [...current.roles, role],
    }));
  };

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    const sidebar = document.getElementById("mobile-navigation");
    document.body.style.overflow = "hidden";

    const getFocusableElements = () => sidebar
      ? Array.from(sidebar.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'))
        .filter((element) => element.getAttribute("aria-hidden") !== "true")
      : [];

    getFocusableElements()[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileMenuOpen(false);
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = getFocusableElements();
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !sidebar?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !sidebar?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    const onResize = () => {
      if (window.matchMedia("(min-width: 761px)").matches) setMobileMenuOpen(false);
    };

    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      if (window.matchMedia("(max-width: 760px)").matches && mobileMenuToggleRef.current?.isConnected) {
        mobileMenuToggleRef.current.focus();
      }
    };
  }, [mobileMenuOpen]);

  const ownStaffProfile = staff.find((member) => member.profileId === profile.id) ?? null;
  const statusCount = (status: StaffStatus) => staff.filter((member) => member.status === status).length;

  return (
    <main className={`app-shell${mobileMenuOpen ? " mobile-menu-open" : ""}`}>
      <button type="button" className="mobile-menu-backdrop" aria-label="Fechar menu" onClick={() => setMobileMenuOpen(false)} tabIndex={mobileMenuOpen ? 0 : -1} />
      <aside className="sidebar" id="mobile-navigation" aria-label="Navegação principal">
        <a className="brand" href="#inicio" aria-label="Plataforma Futsal, início" onClick={() => { setActiveArea(profile.role === "jogadora" ? "O meu perfil" : "Painel inicial"); setMobileMenuOpen(false); }}>
          <PlatformLogo />
          <span><strong>PLATAFORMA</strong><small>FUTSAL</small></span>
        </a>
        <div className="sidebar-label">{profile.role === "administrador_principal" ? "ESPAÇO DE ADMINISTRAÇÃO" : "ESPAÇO DESPORTIVO"}</div>
        <nav>
          {profile.role !== "jogadora" && (
            <button className={activeArea === "Painel inicial" ? "nav-link active" : "nav-link"} onClick={() => { setActiveArea("Painel inicial"); setMobileMenuOpen(false); }}>
              <span aria-hidden="true">◈</span> Painel inicial
            </button>
          )}
          {visibleModules.map((module) => (
            <button key={module} className={activeArea === module ? "nav-link active" : "nav-link"} onClick={() => { setActiveArea(module); setMobileMenuOpen(false); }} aria-current={activeArea === module ? "page" : undefined}>
              <span aria-hidden="true">◇</span> {module}
            </button>
          ))}
        </nav>
      </aside>

      <section className="main-area" id="inicio">
        <header className="topbar">
          <div className="topbar-title-group"><button ref={mobileMenuToggleRef} type="button" className="mobile-menu-toggle" aria-label={mobileMenuOpen ? "Fechar menu" : "Abrir menu"} aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation" onClick={() => setMobileMenuOpen(value => !value)}><span></span><span></span><span></span></button><div><span className="eyebrow">PLATAFORMA PRIVADA</span><h1>{activeArea === "Competições" ? "Competições" : activeArea === "Jogos" ? "Jogos" : activeArea === "Plantel" ? "Plantel" : activeArea === "Staff" ? "Gestão de Staff" : activeArea === "Gestão de acessos" ? "Gestão de acessos" : activeArea === "Configurações da plataforma" ? "Configurações da plataforma" : activeArea === "Segurança e atividade" ? "Segurança e atividade" : activeArea === "Utilização e limites" ? "Utilização e limites" : activeArea === "O meu perfil" ? "O meu perfil" : activeArea === "Análise" ? "Análise desportiva" : activeArea === "Biblioteca de vídeos" ? "Biblioteca de vídeos" : activeArea === "Controlo de atividade" ? "Controlo de atividade" : "Centro de controlo"}</h1></div></div>
          <div className="topbar-meta">{headerPhotoUrl ? <img className="topbar-profile-photo" src={headerPhotoUrl} alt={`Fotografia de perfil de ${profile.displayName}`} /> : <span className="topbar-profile-photo topbar-profile-placeholder" aria-hidden="true">{profile.displayName.trim().slice(0, 1).toLocaleUpperCase("pt-PT")}</span>}<div className="account-identity"><strong>{profile.displayName}</strong><span>{roleLabels[profile.role]}</span></div><span className="environment">SESSÃO AUTENTICADA</span><NotificationCenter profileId={profile.id ?? ""} /><PushNotifications profileId={profile.id ?? ""} /><button className="sign-out-button" onClick={() => void supabase.auth.signOut()}>Terminar sessão</button></div>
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
        ) : profile.role === "jogadora" && activeArea === "Painel inicial" ? (
          <PlayerTeamAnalysis />
        ) : profile.role === "jogadora" && activeArea === "O meu perfil" ? (
          <PlayerRoster canManage={false} playerProfileId={profile.id ?? ""} initialPlayerId={pendingPlayerId ?? undefined} initialDetailTab={pendingPlayerTab ?? undefined} />
        ) : profile.role === "staff" && activeArea === "O meu perfil" ? (
          <div className="content staff-content staff-own-profile-content">
            <div className="staff-heading staff-own-profile-heading">
              <div><span className="eyebrow">ÁREA PESSOAL · EQUIPA TÉCNICA</span><h2>O meu perfil</h2><p>Consulta os teus dados e o teu registo de participação nos jogos.</p></div>
              {ownStaffProfile && <button className="secondary-button pdf-export-button" onClick={() => setViewingStaff(ownStaffProfile)}>Ver ficha completa</button>}
            </div>
            {staffLoading ? <div className="empty-state"><strong>A carregar o teu perfil…</strong></div> : ownStaffProfile ? (
              <>
                <section className="staff-profile-header staff-own-profile-hero">
                  {ownStaffProfile.photoUrl ? <img className="staff-profile-photo" src={ownStaffProfile.photoUrl} alt={`Fotografia de ${ownStaffProfile.name}`} /> : <span className="staff-profile-photo staff-profile-photo-placeholder">{ownStaffProfile.name.split(" ").map((part) => part[0]).slice(0, 2).join("").toLocaleUpperCase("pt-PT")}</span>}
                  <div><strong>{ownStaffProfile.fullName || ownStaffProfile.name}</strong><span>{ownStaffProfile.roles.join(" · ") || "Sem função atribuída"}</span><span className={`status-pill status-${ownStaffProfile.status.toLocaleLowerCase("pt-PT").replaceAll(" ", "-")}`}>{ownStaffProfile.status}</span></div>
                </section>
                <section className="staff-profile-grid staff-own-profile-details">
                  <div><span>Nome apresentado</span><strong>{ownStaffProfile.name}</strong></div>
                  <div><span>Nome completo</span><strong>{ownStaffProfile.fullName || "Não indicado"}</strong></div>
                  <div><span>Email de acesso</span><strong>{ownStaffProfile.email}</strong></div>
                  <div><span>Data de nascimento</span><strong>{ownStaffProfile.birthDate ? formatDatePt(ownStaffProfile.birthDate) : "Não indicada"}</strong></div>
                  <div><span>Funções permanentes</span><div className="staff-roles">{ownStaffProfile.roles.length ? ownStaffProfile.roles.map((role) => <span key={role}>{role}</span>) : <strong>Sem função atribuída</strong>}</div></div>
                </section>
              </>
            ) : <div className="empty-state"><strong>Não foi encontrada uma ficha Staff associada a esta conta.</strong><span>Contacta o Treinador Principal para verificar a associação da conta.</span></div>}
          </div>
        ) : activeArea === "Staff" ? (
          <div className="content staff-content">
            <div className="staff-heading">
              <div><h2>Staff</h2><p>{canManageStaff ? "Gere os elementos da equipa técnica, as suas funções e o estado dos acessos." : "Consulta os elementos da equipa técnica, as suas funções e o estado dos acessos."}</p></div>
              <div className="staff-heading-actions"><button type="button" className="secondary-button staff-export-button" onClick={exportStaffDirectory}><span className="staff-export-button-icon" aria-hidden="true">↓</span><span className="staff-export-button-copy"><strong>Exportar equipa técnica</strong><small>Descarregar diretório em PDF</small></span><span className="staff-export-button-format" aria-hidden="true">PDF</span></button>{canManageStaff && <button className="primary-button" onClick={openNewForm}>＋ Adicionar elemento</button>}</div>
            </div>

            <section className="staff-stats" aria-label="Resumo do Staff">
              <article><span>Total de registos</span><strong>{staff.length}</strong></article>
              <article><span>Ativos</span><strong>{statusCount("Ativo")}</strong></article>
              <article><span>Por ativar</span><strong>{statusCount("Por ativar")}</strong></article>
              <article><span>Suspensos</span><strong>{statusCount("Suspenso")}</strong></article>
            </section>

            <section className="staff-toolbar" aria-label="Pesquisa e filtros">
              <label className="search-field"><span>Pesquisar</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, email ou função..." /></label>
              <label><span>Estado</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option>Todos</option><option>Ativo</option><option>Por ativar</option><option>Suspenso</option><option>Arquivado</option></select></label>
              <label><span>Função</span><select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="Todas">Todas</option>{staffRoles.map((role) => <option key={role}>{role}</option>)}</select></label>
            </section>

            <section className="staff-table-wrap" aria-label="Lista de Staff">
              <div className="table-title"><div><h3>Elementos registados</h3><span>{filteredStaff.length} resultado(s)</span></div></div>
              {staffLoading ? <div className="empty-state"><strong>A carregar elementos do Staff…</strong></div> : staffError ? <div className="empty-state"><strong>{staffError}</strong><button className="secondary-button" onClick={() => void loadStaff()}>Tentar novamente</button></div> : filteredStaff.length === 0 ? <div className="empty-state"><strong>Não foram encontrados elementos.</strong><span>Altera os filtros para consultar outros elementos do Staff.</span></div> : (
                <div className="staff-list staff-directory-list">
                  <div className="staff-row staff-directory-head" aria-hidden="true"><span>Elemento</span><span>Funções</span><span>Estado</span><span>Ações</span></div>
                  {filteredStaff.map((member) => (
                    <article className={`staff-row ${staffWhoLeftClub.includes(member.id) ? "staff-member-left-club" : ""}`} key={member.id}>
                      <div className="staff-person">{member.photoUrl ? <img className="staff-avatar staff-avatar-photo" src={member.photoUrl} alt={`Fotografia de ${member.name}`} /> : <span className="staff-avatar">{member.name.split(" ").map((part) => part[0]).slice(0, 2).join("").toLocaleUpperCase("pt-PT")}</span>}<div><strong>{member.name}</strong><span>{member.email}</span>{staffWhoLeftClub.includes(member.id) && <small className="staff-left-club-tag">Deixou o clube</small>}</div></div>
                      <div className="staff-roles">{member.roles.map((role) => <span key={role}>{role}</span>)}</div>
                      <div><span className={`status-pill status-${member.status.toLocaleLowerCase("pt-PT").replaceAll(" ", "-")}`}>{member.status}</span></div>
                      {canManageStaff && member.profileId === profile.id ? (
                        <div className="staff-actions"><button onClick={() => setViewingStaff(member)}>Ver ficha</button></div>
                      ) : canManageStaff ? (
                        <div className="staff-actions">
                          <button onClick={() => setViewingStaff(member)}>Ver ficha</button><button onClick={() => { setStaffDepartureError(""); setStaffDepartureTarget(member); }}>{staffWhoLeftClub.includes(member.id) ? "Registar regresso" : "Registar saída do clube"}</button><button onClick={() => openEditForm(member)}>Editar</button>
                          {member.status === "Por ativar" && !member.profileId && <button onClick={() => void createStaffAccount(member)} disabled={invitingStaffId === member.id}>{invitingStaffId === member.id ? "A criar…" : "Criar conta"}</button>}
                          {member.profileId && <button onClick={() => { setAccountActionMember(member); setAccountAction("delete_account"); }}>Eliminar conta</button>}
                          {member.accountDeletedAt && <span className="invite-sent-label"><span className="invite-sent-copy"><strong>Conta eliminada</strong><small>{formatDatePt(member.accountDeletedAt)}</small></span></span>}
                        </div>
                      ) : (
                        <div className="staff-actions"><button onClick={() => setViewingStaff(member)}>Ver ficha</button></div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
            {canManageStaff ? <p className="demo-notice">As contas Staff são criadas diretamente a partir da ficha existente. Cada pessoa define a sua palavra-passe no primeiro acesso.</p> : <p className="demo-notice">O estado da conta é apenas informativo. Apenas o Treinador Principal pode criar ou remover acessos Staff.</p>}{staffError && !staffLoading && <p className="form-error" role="alert">{staffError}</p>}
          </div>
        ) : profile.role === "treinador_principal" && activeArea === "O meu perfil" ? (
          <TrainerProfile profileId={profile.id ?? ""} displayName={profile.displayName} onProfileUpdated={onProfileUpdated} />
        ) : profile.role === "jogadora" && activeArea === "Competições" ? (
          <CompetitionManagement canManage={false} initialCompetitionId={pendingCompetitionId} onInitialCompetitionOpened={() => setPendingCompetitionId(null)} />
        ) : (profile.role === "treinador_principal" || profile.role === "staff") && activeArea === "Competições" ? (
          <CompetitionManagement canManage={profile.role === "treinador_principal"} initialCompetitionId={pendingCompetitionId} onInitialCompetitionOpened={() => setPendingCompetitionId(null)} />
        ) : profile.role === "jogadora" && activeArea === "Os meus jogos" ? (
          <PlayerGames profileId={profile.id ?? ""} initialMatchId={pendingMatchId ?? undefined} />
        ) : (profile.role === "treinador_principal" || profile.role === "staff") && activeArea === "Jogos" ? (
          <MatchManagement canManage={profile.role === "treinador_principal"} initialMatchId={pendingMatchId ?? undefined} />
        ) : profile.role === "treinador_principal" && activeArea === "Controlo de atividade" ? (
          <TrainerAccessInsights />
        ) : profile.role === "jogadora" && activeArea === "Calendário" ? (
          <CalendarManagement canManage={false} initialEventId={pendingCalendarId ?? undefined} />
         ) : (profile.role === "treinador_principal" || profile.role === "staff") && activeArea === "Calendário" ? (
          <CalendarManagement canManage={profile.role === "treinador_principal"} canExport={profile.role === "treinador_principal" || profile.role === "staff"} initialEventId={pendingCalendarId ?? undefined} />
        ) : (profile.role === "treinador_principal" || profile.role === "staff") && activeArea === "Plantel" ? (
          <PlayerRoster canManage={profile.role === "treinador_principal"} initialPlayerId={pendingPlayerId ?? undefined} initialDetailTab={pendingPlayerTab ?? undefined} />
        ) : (profile.role === "treinador_principal" || profile.role === "staff") && activeArea === "Painel inicial" ? (
          <TeamHomeDashboard onNavigate={setActiveArea} onOpenCompetition={(competitionId) => { setPendingCompetitionId(competitionId); setActiveArea("Competições"); }} />
        ) : activeArea === "Biblioteca de vídeos" ? (
          <VideoLibrary canManage={profile.role === "treinador_principal"} initialVideoId={pendingVideoId ?? undefined} />
        ) : profile.role === "jogadora" && activeArea === "Os meus treinos" ? (
          <TrainingManagement canManage={false} playerId={profile.id ?? ""} initialSessionId={pendingTrainingId ?? undefined} />
        ) : (profile.role === "treinador_principal" || profile.role === "staff") && activeArea === "Treinos" ? (
          <TrainingManagement canManage={profile.role === "treinador_principal"} initialSessionId={pendingTrainingId ?? undefined} />
        ) : profile.role === "jogadora" && activeArea === "Análise coletiva" ? (
          <PlayerTeamAnalysis />
        ) : (profile.role === "treinador_principal" || profile.role === "staff") && activeArea === "Análise" ? (
          <SportsStatisticsDashboard canManage={profile.role === "treinador_principal"} />
        ) : (
          <div className="content">
            <section className="welcome-panel"><div className="welcome-copy"><span className="eyebrow">BEM-VINDO À FUNDAÇÃO</span><h2>O próximo nível da gestão de futsal começa aqui.</h2><p>A estrutura técnica está a ser preparada. Os módulos serão ativados progressivamente, depois de implementados e testados.</p></div><div className="court-art" aria-hidden="true"><div className="court-line center-line" /><div className="court-circle" /><div className="court-box court-box-left" /><div className="court-box court-box-right" /></div></section>
            <div className="section-heading"><div><span className="eyebrow">CONSTRUÇÃO DA PLATAFORMA</span><h2>Áreas do projeto</h2></div><span className="phase-tag">FASE 01 · FUNDAÇÃO</span></div>
            <section className="module-grid" id="modulos" aria-label="Áreas previstas">{modules.map((module, index) => <article className="module-card" key={module}><span className="module-number">{String(index + 1).padStart(2, "0")}</span><h3>{module}</h3><p>Área prevista no plano funcional do projeto.</p><span className="module-state">{module === "Staff" ? "Em implementação" : "Planeado"}</span></article>)}</section>
            <footer className="page-footer"><span>Plataforma Futsal</span><span>Privacidade e segurança desde a primeira linha de código.</span></footer>
          </div>
        )}
      </section>

      {staffCropSource && (
        <div className="trainer-crop-backdrop">
          <section className="trainer-crop-dialog" role="dialog" aria-modal="true" aria-labelledby="staff-crop-title">
            <div className="trainer-crop-heading">
              <div><span className="eyebrow">FOTOGRAFIA DE STAFF</span><h3 id="staff-crop-title">Ajustar fotografia</h3></div>
              <p>Arrasta a imagem para escolher o enquadramento e ajusta a ampliação.</p>
            </div>
            <div
              ref={staffCropStageRef}
              className="trainer-crop-stage"
              onPointerDown={startStaffCropDrag}
              onPointerMove={moveStaffCropDrag}
              onPointerUp={finishStaffCropDrag}
              onPointerCancel={finishStaffCropDrag}
              onLostPointerCapture={finishStaffCropDrag}
              role="img"
              aria-label="Pré-visualização do enquadramento da fotografia; arrasta para posicionar"
            >
              <img
                ref={staffCropImageRef}
                src={staffCropSource}
                alt=""
                draggable={false}
                style={{ transform: `translate(${staffCropOffset.x}px, ${staffCropOffset.y}px) scale(${staffCropZoom})` }}
              />
              <span className="trainer-crop-guide" aria-hidden="true" />
            </div>
            <label className="trainer-crop-zoom" htmlFor="staff-crop-zoom">
              <span>Ampliação da fotografia</span>
              <strong>{staffCropZoom.toFixed(1)}×</strong>
              <input
                id="staff-crop-zoom"
                type="range"
                min="1"
                max="3"
                step="0.05"
                value={staffCropZoom}
                onChange={(event) => {
                  setStaffCropZoom(Number(event.target.value));
                  setStaffCropOffset({ x: 0, y: 0 });
                }}
              />
            </label>
            <div className="trainer-crop-actions">
              <button type="button" className="secondary-button" onClick={closeStaffCrop}>Cancelar</button>
              <button type="button" className="primary-button" onClick={applyStaffCrop}>Aplicar enquadramento</button>
            </div>
          </section>
        </div>
      )}

      {viewingStaff && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeViewingStaff(); }}>
        <section className="staff-modal staff-profile-modal" role="dialog" aria-modal="true" aria-labelledby="staff-profile-title">
          <div className="modal-heading"><div><span className="eyebrow">FICHA INDIVIDUAL · EQUIPA TÉCNICA</span><h2 id="staff-profile-title">{viewingStaff.name}</h2></div><div className="staff-profile-heading-actions"><button className="icon-button" onClick={closeViewingStaff} aria-label="Fechar">×</button></div></div>
          <div className="staff-profile-header">
            {viewingStaff.photoUrl ? <img className="staff-profile-photo" src={viewingStaff.photoUrl} alt={`Fotografia de ${viewingStaff.name}`} /> : <span className="staff-profile-photo staff-profile-photo-placeholder">{viewingStaff.name.split(" ").map((part) => part[0]).slice(0, 2).join("").toLocaleUpperCase("pt-PT")}</span>}
            <div><strong>{viewingStaff.fullName || viewingStaff.name}</strong><span>{viewingStaff.roles.join(" · ") || "Sem função atribuída"}</span><span className={`status-pill status-${viewingStaff.status.toLocaleLowerCase("pt-PT").replaceAll(" ", "-")}`}>{viewingStaff.status}</span></div>
          </div>
          {canManageStaff && viewingStaff.profileId !== profile.id && <div className="staff-photo-editor">
            <label htmlFor="staff-profile-photo-upload">{viewingStaff.photoPath ? "Substituir fotografia" : "Adicionar fotografia"}</label>
            <input id="staff-profile-photo-upload" type="file" accept="image/jpeg,image/png,image/webp" disabled={staffPhotoUploading} onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) chooseStaffPhoto(file);
              event.currentTarget.value = "";
            }} />
            <span>JPG, PNG ou WEBP · máximo 5 MB · enquadramento ajustável</span>
            {staffPhotoPreview && <div className="staff-photo-review">
              <img src={staffPhotoPreview.url} alt="Pré-visualização da fotografia Staff" />
              <div><strong>Pré-visualização</strong><span>Confirma o resultado antes de guardar.</span></div>
              <div className="staff-photo-review-actions">
                <button type="button" className="secondary-button" disabled={staffPhotoUploading} onClick={() => setStaffPhotoPreview(null)}>Cancelar</button>
                <button type="button" className="primary-button" disabled={staffPhotoUploading} onClick={() => void saveStaffPhoto()}>{staffPhotoUploading ? "A guardar…" : "Guardar fotografia"}</button>
              </div>
            </div>}
            {staffPhotoUploading && <span role="status">A guardar fotografia…</span>}
            {staffPhotoError && <p role="alert">{staffPhotoError}</p>}
          </div>}
          <div className="staff-profile-grid">
            <div className="staff-profile-full"><span>Situação no clube</span><strong>{staffWhoLeftClub.includes(viewingStaff.id) ? "Deixou o clube durante a época" : "Integrado no clube"}</strong>{canManageStaff && viewingStaff.profileId !== profile.id && <button type="button" className={staffWhoLeftClub.includes(viewingStaff.id) ? "secondary-button" : "danger-button"} onClick={() => { setStaffDepartureError(""); setStaffDepartureTarget(viewingStaff); }}>{staffWhoLeftClub.includes(viewingStaff.id) ? "Registar regresso" : "Registar saída do clube"}</button>}</div>
            <div><span>Nome apresentado</span><strong>{viewingStaff.name}</strong></div>
            <div><span>Nome completo</span><strong>{viewingStaff.fullName || "Não indicado"}</strong></div>
            <div><span>Email de acesso</span><strong>{viewingStaff.email}</strong></div>
            <div><span>Data de nascimento</span><strong>{viewingStaff.birthDate ? formatDatePt(viewingStaff.birthDate) : "Não indicada"}</strong></div>
            <div><span>Idade</span><strong>{calculateAge(viewingStaff.birthDate) === null ? "—" : `${calculateAge(viewingStaff.birthDate)} anos`}</strong></div>
            <div><span>Estado da conta</span><strong>{viewingStaff.profileId ? viewingStaff.status : "Sem conta associada"}</strong></div>
            <div className="staff-profile-full"><span>Funções permanentes</span><div className="staff-roles">{viewingStaff.roles.length ? viewingStaff.roles.map((role) => <span key={role}>{role}</span>) : <strong>Sem funções atribuídas</strong>}</div></div><div className="staff-profile-full staff-game-history">
              <span>Registo de acompanhamento</span>
              <strong>{staffGamesLoading ? "A carregar…" : staffGameHistory.length + " jogo(s) acompanhado(s)"}</strong>
              {staffGamesError && <small role="alert">{staffGamesError}</small>}
              {!staffGamesLoading && !staffGamesError && <div className="staff-game-history-list">
                {staffGameHistory.map(row => {
                  const match = row.competition_matches?.[0] ?? null;
                  return <article className="staff-game-history-entry" key={row.match_id}>
                    <div className="staff-game-history-main">
                      <strong>vs {row.opponent}</strong>
                      <small>{row.competition} · {row.stage}</small>
                    </div>
                    <div className="staff-game-history-meta">
                      <span>{match?.match_date ? formatDatePt(match.match_date) : "Data por definir"}</span>
                      <small>{match?.match_type === "friendly" ? "Amigável" : "Jogo oficial"}</small>
                      <small>{!match || match.home_score === null || match.away_score === null ? "Sem resultado" : match.home_score + " – " + match.away_score}</small>
                    </div>
                  </article>;
                })}
                {staffGameHistory.length === 0 && <small>Não existem jogos associados a este elemento do Staff.</small>}
              </div>}
            </div>
          </div>
          <div className="modal-actions"><button type="button" className="secondary-button pdf-export-button" disabled={staffGamesLoading || Boolean(staffGamesError)} onClick={() => exportStaffProfile(viewingStaff)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/></svg> Descarregar ficha PDF</button><button type="button" className="secondary-button" onClick={closeViewingStaff}>Fechar</button>{canManageStaff && viewingStaff.profileId !== profile.id && <button type="button" className="primary-button" onClick={() => { const selected = viewingStaff; closeViewingStaff(); openEditForm(selected); }}>Editar ficha</button>}</div>
        </section>
      </div>}
      {accountActionMember && accountAction && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !accountActionBusy) { setAccountActionMember(null); setAccountAction(null); } }}>
        <section className="staff-modal" role="dialog" aria-modal="true" aria-labelledby="account-action-title">
          <div className="modal-heading"><div><span className="eyebrow">SEGURANÇA DA CONTA</span><h2 id="account-action-title">Eliminar conta de acesso</h2></div><button className="icon-button" onClick={() => { setAccountActionMember(null); setAccountAction(null); }} aria-label="Fechar" disabled={accountActionBusy}>×</button></div>
          <p>Vais eliminar a conta de acesso de <strong>{accountActionMember.name}</strong> ({accountActionMember.email}). A ficha Staff, as funções e o histórico serão preservados. A pessoa deixará de conseguir iniciar sessão.</p>
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => { setAccountActionMember(null); setAccountAction(null); }} disabled={accountActionBusy}>Cancelar</button><button type="button" className="primary-button" onClick={() => void manageStaffAccount()} disabled={accountActionBusy}>{accountActionBusy ? "A processar…" : accountAction === "delete_account" ? "Confirmar eliminação" : "Confirmar reenvio"}</button></div>
        </section>
      </div>}
      {staffDepartureTarget && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !staffDepartureBusy) setStaffDepartureTarget(null); }}>
        <section className="staff-modal" role="dialog" aria-modal="true" aria-labelledby="staff-departure-title">
          <div className="modal-heading"><div><span className="eyebrow">SITUAÇÃO NO CLUBE</span><h2 id="staff-departure-title">{staffWhoLeftClub.includes(staffDepartureTarget.id) ? "Registar regresso ao clube?" : "Registar saída do clube?"}</h2></div><button type="button" className="icon-button" onClick={() => setStaffDepartureTarget(null)} disabled={staffDepartureBusy} aria-label="Fechar">×</button></div>
          <p>{staffWhoLeftClub.includes(staffDepartureTarget.id) ? `Queres registar o regresso de ${staffDepartureTarget.name} à equipa técnica?` : `Queres registar que ${staffDepartureTarget.name} deixou o clube? A ficha, as funções e o histórico serão preservados.`}</p>
          {staffDepartureError && <p className="form-error" role="alert">{staffDepartureError}</p>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setStaffDepartureTarget(null)} disabled={staffDepartureBusy}>Cancelar</button><button type="button" className="primary-button" onClick={() => void saveStaffDeparture()} disabled={staffDepartureBusy}>{staffDepartureBusy ? "A guardar…" : staffWhoLeftClub.includes(staffDepartureTarget.id) ? "Registar regresso" : "Confirmar saída"}</button></div>
        </section>
      </div>}
      {showForm && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowForm(false); }}>
        <section className="staff-modal staff-member-form-modal" role="dialog" aria-modal="true" aria-labelledby="staff-form-title">
          <div className="modal-heading"><div><span className="eyebrow">GESTÃO DE EQUIPA</span><h2 id="staff-form-title">{editingId === null ? "Adicionar elemento" : "Editar elemento"}</h2></div><button className="icon-button" onClick={() => setShowForm(false)} aria-label="Fechar">×</button></div>
          <form onSubmit={saveStaff}>
            <div className="form-grid">
              <label><span>Nome apresentado *</span><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
              <label><span>Nome completo</span><input value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} /></label>
              <label><span>Email de acesso *</span><input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></label>
              <label><span>Data de nascimento</span><input type="date" lang="pt-PT" value={form.birthDate} onChange={(event) => setForm({ ...form, birthDate: event.target.value })} /></label>
            </div>
            <fieldset className="role-picker"><legend>Funções permanentes *</legend><div>{staffRoles.filter((role) => role !== "Treinador Principal").map((role) => <label key={role}><input type="checkbox" checked={form.roles.includes(role)} onChange={() => toggleRole(role)} />{role}</label>)}</div></fieldset>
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
  useEffect(() => { if (profile?.id) void recordAccessActivity("app"); }, [profile?.id]);
  const [profileRefresh, setProfileRefresh] = useState(0);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [email, setEmail] = useState("");
  const [inviteCode, setInviteCode] = useState("");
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
          setIsManagedInviteFlow(nextSession?.user.app_metadata?.first_access_required === true || ["staff", "player"].includes(String(nextSession?.user.user_metadata?.invite_kind)));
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
        setIsManagedInviteFlow(data.session.user.app_metadata?.first_access_required === true || ["staff", "player"].includes(String(data.session.user.user_metadata?.invite_kind)));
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
  }, [session?.user.id, passwordSetupRequired, profileRefresh]);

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
      setIsManagedInviteFlow(data.session.user.app_metadata?.first_access_required === true || ["staff", "player"].includes(String(data.session.user.user_metadata?.invite_kind)));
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

  if (session && profile) return <Dashboard profile={profile} onProfileUpdated={(name) => setProfile((current) => current ? { ...current, displayName: name } : current)} />;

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
              <button type="button" className="auth-invite-toggle" onClick={() => { setShowFirstAccess(true); setError(""); setMessage(""); }}>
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


type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function InstallAppButton() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [isAppleMobile, setIsAppleMobile] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updating, setUpdating] = useState(false);
  const reloadAfterUpdate = useRef(false);

  useEffect(() => {
    const standalone = (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches) ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setInstalled(standalone);
    setIsAppleMobile(/iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setShowHelp(false);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!installed || !("serviceWorker" in navigator)) return;
    let active = true;
    let registration: ServiceWorkerRegistration | null = null;
    let refreshTimer: number | undefined;

    const syncWaitingWorker = () => {
      if (active) setWaitingWorker(registration?.waiting ?? null);
    };
    const watchInstallingWorker = () => {
      const installing = registration?.installing;
      if (!installing) return;
      installing.addEventListener("statechange", syncWaitingWorker);
    };
    const checkForUpdate = () => {
      if (document.visibilityState === "visible" && registration) {
        void registration.update().catch((error: unknown) => {
          console.warn("Não foi possível verificar atualizações da aplicação:", error);
        });
      }
    };
    const onControllerChange = () => {
      if (reloadAfterUpdate.current) window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    void navigator.serviceWorker.ready.then((readyRegistration) => {
      if (!active) return;
      registration = readyRegistration;
      syncWaitingWorker();
      registration.addEventListener("updatefound", watchInstallingWorker);
      watchInstallingWorker();
      checkForUpdate();
      window.addEventListener("focus", checkForUpdate);
      document.addEventListener("visibilitychange", checkForUpdate);
      refreshTimer = window.setInterval(checkForUpdate, 60 * 60 * 1000);
    }).catch((error: unknown) => {
      console.warn("Não foi possível verificar atualizações da aplicação:", error);
    });

    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      window.removeEventListener("focus", checkForUpdate);
      document.removeEventListener("visibilitychange", checkForUpdate);
      if (refreshTimer !== undefined) window.clearInterval(refreshTimer);
      registration?.removeEventListener("updatefound", watchInstallingWorker);
    };
  }, [installed]);

  const install = async () => {
    if (!installPrompt) {
      setShowHelp(true);
      return;
    }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    setInstallPrompt(null);
    if (choice.outcome === "accepted") setInstalled(true);
    else setShowHelp(true);
  };

  const updateApplication = () => {
    if (!waitingWorker || updating) return;
    setUpdating(true);
    reloadAfterUpdate.current = true;
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  };

  if (installed) {
    if (!waitingWorker) return null;
    return (
      <div className="pwa-install-root">
        <button className="pwa-install-button" type="button" onClick={updateApplication} disabled={updating} aria-live="polite">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M5.6 9a7 7 0 0 1 11.7-2L20 12M4 12l2.7 5a7 7 0 0 0 11.7-2" /></svg>
          <span>{updating ? "A atualizar…" : "Atualizar aplicação"}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="pwa-install-root">
      <button className="pwa-install-button" type="button" onClick={() => void install()} aria-haspopup="dialog">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 16v3h14v-3" /></svg>
        <span>Instalar aplicação</span>
      </button>
      {showHelp && (
        <div className="pwa-install-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowHelp(false);
        }}>
          <section className="pwa-install-dialog" role="dialog" aria-modal="true" aria-labelledby="pwa-install-title">
            <button className="pwa-install-close" type="button" onClick={() => setShowHelp(false)} aria-label="Fechar">×</button>
            <span className="pwa-install-kicker">NÚCLEO SPORTING CP CB</span>
            <h2 id="pwa-install-title">Instalar a plataforma</h2>
            {isAppleMobile ? (
              <ol>
                <li>Abre esta página no <strong>Safari</strong>.</li>
                <li>Carrega em <strong>Partilhar</strong> (quadrado com seta).</li>
                <li>Escolhe <strong>Adicionar ao ecrã principal</strong> e confirma.</li>
              </ol>
            ) : (
              <ol>
                <li>Abre o menu do navegador (ícone <strong>⋮</strong> ou <strong>⋯</strong>).</li>
                <li>Escolhe <strong>Instalar aplicação</strong> ou <strong>Instalar página como aplicação</strong>.</li>
                <li>Confirma a instalação. A plataforma ficará disponível no ecrã inicial ou no menu de aplicações.</li>
              </ol>
            )}
            <p>A instalação cria um atalho de aplicação. O acesso continua protegido pelas credenciais habituais.</p>
            <button className="pwa-install-confirm" type="button" onClick={() => setShowHelp(false)}>Percebi</button>
          </section>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <>
      <Suspense fallback={<div role="status" style={{ minHeight: "100dvh", display: "grid", placeItems: "center", color: "#a9c7b6", fontSize: 13 }}>A carregar módulo…</div>}>
        <AuthGate />
      </Suspense>
      <InstallAppButton />
      <CookieConsent />
    </>
  );
}