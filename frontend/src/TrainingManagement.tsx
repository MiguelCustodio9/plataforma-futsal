import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";
import { supabase } from "./lib/supabase";
import { recordAccessActivity } from "./lib/accessActivity";
import { summarizeTrainingAttendance } from "./trainingUtils";
import { downloadClubPdf } from "./lib/pdfExport";

type Session = {
  id: string;
  session_date: string;
  session_number: number | null;
  content: string | null;
  start_time: string | null;
  end_time: string | null;
  duration_minutes: number | null;
  location: string | null;
  pavilion_id: string | null;
  plan_document_path: string | null;
};
type Player = { id: string; profile_id: string | null; name: string; status: string };
type Pavilion = { id: string; name: string; city: string | null; is_active: boolean };
type PavilionAssociation = { pavilion_id: string; club_id: string };
type AttendanceStatus = "present" | "absent" | "injured" | "excused";
type Attendance = {
  player_id: string;
  status: AttendanceStatus | "";
  absence_reason: string;
  rpe: number | null;
};
type AttendanceDb = {
  player_id: string;
  status: AttendanceStatus;
  absence_reason: string | null;
  rpe: number | null;
};
const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: "Presente",
  absent: "Falta",
  injured: "Lesionada",
  excused: "Falta justificada",
};
const today = () => new Date().toLocaleDateString("sv-SE");
const emptyDraft = (nextNumber = 1) => ({
  session_number: String(nextNumber), content: "", session_date: today(),
  start_time: "20:30", end_time: "22:00", pavilion_id: "",
});
const durationBetween = (start: string, end: string) => {
  if (!start || !end) return null;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const minutes = eh * 60 + em - (sh * 60 + sm);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
};

export function TrainingManagement({ canManage, playerId, initialSessionId }: { canManage: boolean; playerId?: string; initialSessionId?: string }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [pavilions, setPavilions] = useState<Pavilion[]>([]);
  const [ownClubPavilionIds, setOwnClubPavilionIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [attendance, setAttendance] = useState<Record<string, Attendance>>({});
  const [draft, setDraft] = useState(() => emptyDraft());
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingSession, setDeletingSession] = useState(false);
  const [editingSession, setEditingSession] = useState<Session | null>(null);
  const [planFile, setPlanFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [savingAttendance, setSavingAttendance] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useAutoDismissMessage();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const playerQuery = supabase.from("players").select("id,profile_id,name,status").neq("status", "arquivada").order("name");
      if (playerId) playerQuery.eq("profile_id", playerId);
      const [sessionRes, playerRes] = await Promise.all([
        supabase.from("training_sessions").select("id,session_number,content,session_date,start_time,end_time,duration_minutes,location,pavilion_id,plan_document_path").order("session_date", { ascending: true }).order("start_time", { ascending: true }),
        playerQuery,
      ]);
      if (sessionRes.error) throw sessionRes.error;
      if (playerRes.error) throw playerRes.error;
      const sessionRows = (sessionRes.data ?? []) as Session[];
      setSessions(sessionRows);
      setPlayers((playerRes.data ?? []) as Player[]);
      if (!playerId) {
        const [pavilionRes, associationRes, settingsRes, clubRes] = await Promise.all([
          supabase.from("pavilions").select("id,name,city,is_active").eq("is_active", true).order("name"),
          supabase.from("pavilion_clubs").select("pavilion_id,club_id"),
          supabase.from("platform_settings").select("club_name").eq("singleton", true).maybeSingle(),
          supabase.from("clubs").select("id,name,short_name"),
        ]);
        if (pavilionRes.error) throw pavilionRes.error;
        if (associationRes.error) throw associationRes.error;
        if (clubRes.error) throw clubRes.error;
        const ownClubName = String(settingsRes.data?.club_name ?? "").trim().toLocaleLowerCase("pt-PT");
        const ownClub = (clubRes.data ?? []).find(club => String(club.name).trim().toLocaleLowerCase("pt-PT") === ownClubName || String((club as { short_name?: string }).short_name ?? "").trim() === "Núcleo SCP CB");
        const associatedIds = ((associationRes.data ?? []) as PavilionAssociation[]).filter(item => item.club_id === ownClub?.id).map(item => item.pavilion_id);
        setPavilions((pavilionRes.data ?? []) as Pavilion[]);
        setOwnClubPavilionIds(associatedIds);
      }
      setSelectedId(current => current && sessionRows.some(item => item.id === current) ? current : "");
    } catch (loadError) {
      console.error("Erro ao carregar treinos:", loadError);
      setError("Não foi possível carregar o módulo. Confirma se a migration de Treinos já foi aplicada.");
    } finally {
      setLoading(false);
    }
  }, [playerId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (initialSessionId && sessions.some(session => session.id === initialSessionId)) {
      setSelectedId(initialSessionId);
      setShowAllSessions(true);
    }
  }, [initialSessionId, sessions]);

  const selected = useMemo(() => sessions.find(item => item.id === selectedId) ?? null, [sessions, selectedId]);
  useEffect(() => { if (selected) void recordAccessActivity("training", selected.id, `Treino #${selected.session_number ?? "—"}`); }, [selected?.id]);
  const exportSelectedTraining = async () => {
    if (!selected || !canManage) return;
    const pavilion = pavilions.find(item => item.id === selected.pavilion_id);
    const attendancePlayers = players.filter(player => player.profile_id !== null || !!attendance[player.id]?.status);
    const attendanceRows = attendancePlayers.map(player => {
      const item = attendance[player.id];
      return [player.name, item?.status ? STATUS_LABELS[item.status] : "Por registar", item?.absence_reason || "—", item?.status === "present" && item.rpe !== null ? item.rpe + "/5" : "—"];
    });
    const rated = attendancePlayers.map(player => attendance[player.id]).filter(item => item?.status === "present" && item.rpe !== null);
    const average = rated.length ? (rated.reduce((sum, item) => sum + Number(item.rpe), 0) / rated.length).toFixed(2) : "—";
    const pavilionLabel = pavilion ? pavilion.name + (pavilion.city ? " · " + pavilion.city : "") : selected.location ?? "Por definir";
    void downloadClubPdf("Folha de treino", "Treino #" + (selected.session_number ?? "—"), [
      { title: "Informação da sessão", rows: [["Número", String(selected.session_number ?? "—")], ["Data", new Date(selected.session_date + "T12:00:00").toLocaleDateString("pt-PT")], ["Horário", (selected.start_time?.slice(0,5) ?? "—") + " – " + (selected.end_time?.slice(0,5) ?? "—")], ["Duração", selected.duration_minutes ? selected.duration_minutes + " minutos" : "—"], ["Pavilhão", pavilionLabel]] },
      { title: "Resumo de presenças e esforço", rows: [["Presentes", String(counts.present)], ["Faltas", String(counts.absent)], ["Lesionadas", String(counts.injured)], ["Faltas justificadas", String(players.filter(player => attendance[player.id]?.status === "excused").length)], ["RPE médio", average + (average === "—" ? "" : "/5")]] },
      { title: "Folha de presenças", table: { headers: ["Atleta", "Estado", "Motivo", "Esforço (RPE)"], rows: attendanceRows } }
    ], "treino-" + (selected.session_number ?? "sessao") + "-" + selected.session_date, { includeLogo: false });
  };
  const calculatedDuration = durationBetween(draft.start_time, draft.end_time);
  const nextSessionNumber = Math.max(0, ...sessions.map(item => item.session_number ?? 0)) + 1;

  const loadAttendance = useCallback(async (sessionId: string) => {
    setLoadingAttendance(true);
    setError("");
    try {
      const { data, error: queryError } = await supabase.from("training_attendance")
        .select("player_id,status,absence_reason,rpe").eq("session_id", sessionId);
      if (queryError) throw queryError;
      const saved = new Map(((data ?? []) as AttendanceDb[]).map(row => [row.player_id, row] as const));
      setAttendance(Object.fromEntries(players.map(player => {
        const row = saved.get(player.id);
        return [player.id, {
          player_id: player.id,
          status: row?.status ?? "",
          absence_reason: row?.absence_reason ?? "",
          rpe: row?.rpe ?? null,
        } satisfies Attendance] as const;
      })));
    } catch (loadError) {
      console.error("Erro ao carregar assiduidade:", loadError);
      setError("Não foi possível carregar a assiduidade deste treino.");
    } finally {
      setLoadingAttendance(false);
    }
  }, [players]);

  useEffect(() => {
    if (selectedId && players.length) void loadAttendance(selectedId);
  }, [selectedId, players, loadAttendance]);

  const updateAttendance = (playerId: string, patch: Partial<Attendance>) => {
    setAttendance(current => ({
      ...current,
      [playerId]: { ...current[playerId], ...patch },
    }));
  };

  const createSession = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    if (!draft.session_date || !draft.session_number || !draft.start_time || !draft.end_time) {
      setError("Preenche o número, o dia e as horas do treino.");
      return;
    }
    if (!Number.isInteger(Number(draft.session_number)) || Number(draft.session_number) < 1) {
      setError("O número do treino tem de ser um número inteiro positivo."); return;
    }
    const requestedNumber = Number(draft.session_number);
    if (!editingSession && sessions.some(session => session.session_number === requestedNumber)) {
      setError("Já existe um treino com o número " + requestedNumber + ". Escolhe outro número.");
      return;
    }
    if (!calculatedDuration) { setError("A hora de fim tem de ser posterior à hora de início."); return; }
    if (draft.pavilion_id && !ownClubPavilionIds.includes(draft.pavilion_id)) { setError("O pavilhão selecionado não está associado ao nosso clube."); return; }
    setCreating(true);
    setError("");
    setNotice("");
    let createdId = "";
    let uploadedPath = "";
    try {
      const sessionValues = {
        session_number: Number(draft.session_number),
        content: draft.content.trim(),
        session_date: draft.session_date,
        start_time: draft.start_time,
        end_time: draft.end_time,
        duration_minutes: calculatedDuration,
        location: pavilions.find(pavilion => pavilion.id === draft.pavilion_id)?.name ?? null,
        pavilion_id: draft.pavilion_id || null,
      };
      if (editingSession) {
        const { error: updateError } = await supabase.rpc("update_training_session_and_renumber", {
          p_session_id: editingSession.id,
          p_new_number: Number(draft.session_number),
          p_content: sessionValues.content,
          p_session_date: sessionValues.session_date,
          p_start_time: sessionValues.start_time,
          p_end_time: sessionValues.end_time,
          p_duration_minutes: sessionValues.duration_minutes,
          p_location: sessionValues.location,
          p_pavilion_id: sessionValues.pavilion_id,
        });
        if (updateError) throw updateError;
        createdId = editingSession.id;
      } else {
        const { data, error: insertError } = await supabase.from("training_sessions").insert(sessionValues).select("id").single();
        if (insertError) throw insertError;
        createdId = data.id;
      }
      if (planFile) {
        const safeName = planFile.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]/g, "-");
        uploadedPath = createdId + "/" + Date.now() + "-" + safeName;
        const { error: uploadError } = await supabase.storage.from("training-plans").upload(uploadedPath, planFile, { upsert: false });
        if (uploadError) throw uploadError;
        const { error: pathError } = await supabase.from("training_sessions").update({ plan_document_path: uploadedPath }).eq("id", createdId);
        if (pathError) throw pathError;
        if (editingSession?.plan_document_path) await supabase.storage.from("training-plans").remove([editingSession.plan_document_path]);
      }
      setDraft(emptyDraft(nextSessionNumber + 1));
      setPlanFile(null);
      setShowCreateForm(false);
      setEditingSession(null);
      setSelectedId(createdId);
      setNotice(editingSession ? "Treino atualizado." : "Sessão de treino criada.");
      await load();
      setSelectedId(createdId);
    } catch (saveError) {
      console.error("Erro ao criar sessão:", saveError);
      if (uploadedPath) await supabase.storage.from("training-plans").remove([uploadedPath]);
      if (createdId && !editingSession) await supabase.from("training_sessions").delete().eq("id", createdId);
      const errorMessage = saveError && typeof saveError === "object" && "message" in saveError
        ? String((saveError as { message?: unknown }).message ?? "")
        : "";
      const errorCode = saveError && typeof saveError === "object" && "code" in saveError
        ? String((saveError as { code?: unknown }).code ?? "")
        : "";
      setError(errorCode === "23505"
        ? "Já existe um treino com esse número. Escolhe um número diferente."
        : errorMessage || "Não foi possível guardar o treino.");
    } finally {
      setCreating(false);
    }
  };

  const saveAttendance = async () => {
    if (!canManage || !selected) return;
    setSavingAttendance(true);
    setError("");
    setNotice("");
    try {
      const rows = players.flatMap(player => {
        const item = attendance[player.id];
        if (!item || !item.status) return [];
        const present = item.status === "present";
        return [{
          session_id: selected.id,
          player_id: player.id,
          status: item.status,
          absence_reason: present ? null : item.absence_reason.trim() || null,
          rpe: present ? item.rpe : null,
        }];
      });
      if (rows.length) {
        const { error: saveError } = await supabase.from("training_attendance").upsert(rows, { onConflict: "session_id,player_id" });
        if (saveError) throw saveError;
      }
      const unrecordedIds = players.filter(player => !attendance[player.id]?.status).map(player => player.id);
      if (unrecordedIds.length) {
        const { error: deleteError } = await supabase.from("training_attendance").delete().eq("session_id", selected.id).in("player_id", unrecordedIds);
        if (deleteError) throw deleteError;
      }
      setNotice("Assiduidade e RPE guardados.");
    } catch (saveError) {
      console.error("Erro ao guardar assiduidade:", saveError);
      setError(saveError instanceof Error ? saveError.message : "Não foi possível guardar a assiduidade.");
    } finally {
      setSavingAttendance(false);
    }
  };

  const deleteSelectedSession = async () => {
    if (!canManage || !selected || deletingSession) return;
    setDeletingSession(true);
    setError("");
    setNotice("");
    try {
      const { error: deleteError } = await supabase.rpc("delete_training_session_and_renumber", { p_session_id: selected.id });
      if (deleteError) throw deleteError;
      if (selected.plan_document_path) {
        const { error: storageError } = await supabase.storage.from("training-plans").remove([selected.plan_document_path]);
        if (storageError) console.error("Não foi possível remover o documento do treino:", storageError);
      }
      setShowDeleteConfirm(false);
      setSelectedId("");
      setAttendance({});
      await load();
      setNotice("Treino eliminado. A numeração dos treinos seguintes foi atualizada.");
    } catch (deleteError) {
      console.error("Erro ao eliminar treino:", deleteError);
      setError(deleteError instanceof Error ? deleteError.message : "Não foi possível eliminar o treino. Confirma se a migration de eliminação de treinos já foi aplicada.");
    } finally {
      setDeletingSession(false);
    }
  };

  const openPlan = async (session: Session) => {
    if (!session.plan_document_path) return;
    const planWindow = window.open("about:blank", "_blank");
    if (!planWindow) {
      setError("Permite a abertura de separadores para abrir o plano de treino.");
      return;
    }
    planWindow.opener = null;
    planWindow.document.title = "A abrir plano de treino…";
    planWindow.document.body.innerHTML = "<p style='font:16px sans-serif;padding:24px'>A preparar o plano de treino…</p>";
    const { data, error: urlError } = await supabase.storage.from("training-plans").createSignedUrl(session.plan_document_path, 300);
    if (urlError || !data?.signedUrl) {
      planWindow.close();
      setError("Não foi possível abrir o plano de treino.");
      return;
    }
    planWindow.location.replace(data.signedUrl);
  };

  const counts = summarizeTrainingAttendance(Object.values(attendance));
  const upcomingSessions = sessions.filter(session => session.session_date >= today());
  const visibleSessions = showAllSessions ? sessions : upcomingSessions.slice(0, 3);
  const shouldShowSessionToggle = sessions.length > 3 || sessions.length > visibleSessions.length;
  const openEditSession = (session: Session) => {
    setEditingSession(session);
    setDraft({ session_number: String(session.session_number ?? nextSessionNumber), content: session.content ?? "", session_date: session.session_date, start_time: session.start_time?.slice(0,5) ?? "20:30", end_time: session.end_time?.slice(0,5) ?? "22:00", pavilion_id: session.pavilion_id ?? "" });
    setPlanFile(null);
    setShowCreateForm(true);
  };

  if (loading) return <div className="content training-content"><div className="empty-state">A carregar os treinos…</div></div>;

  return <div className="content training-content">
    <header className="training-heading">
      <div><h2>Treinos</h2><p>Planeamento das sessões, assiduidade e perceção subjetiva de esforço.</p></div>
      <span className="training-phase-tag">GESTÃO DA EQUIPA</span>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="training-notice" role="status">{notice}</p>}
    <section className="training-layout">
      <aside className="training-sessions-panel">
        <div className="training-panel-heading training-list-heading">
          <div><span className="eyebrow">AGENDA</span><h3>Treinos</h3></div>
          <div className="training-list-actions">
            <strong>{sessions.length}</strong>
            {shouldShowSessionToggle && <button className={showAllSessions ? "training-list-toggle expanded" : "training-list-toggle"} type="button" aria-expanded={showAllSessions} aria-controls="training-session-list" onClick={() => setShowAllSessions(value => !value)}><span>{showAllSessions ? "Mostrar menos" : "Ver todos os treinos"}</span><span className="training-list-toggle-arrow" aria-hidden="true"></span></button>}
            {canManage && <button className="primary-button training-open-create" type="button" onClick={() => { setEditingSession(null); setDraft(emptyDraft(nextSessionNumber)); setPlanFile(null); setShowCreateForm(true); }}>＋ Criar treino</button>}
          </div>
        </div>
        <div id="training-session-list" className={showAllSessions ? "training-session-list expanded" : "training-session-list"}>
          {sessions.length === 0 ? <p className="training-empty">Ainda não existem sessões registadas.</p> : visibleSessions.length === 0 ? <p className="training-empty">Não existem próximos treinos agendados. Abre a lista completa para consultar o histórico.</p> : visibleSessions.map(session => <button type="button" key={session.id} className={selectedId === session.id ? "training-session-item active" : "training-session-item"} onClick={() => setSelectedId(session.id)}>
            <span className="training-session-date-block"><strong>{new Date(session.session_date + "T12:00:00").toLocaleDateString("pt-PT", { day: "2-digit" })}</strong><small>{new Date(session.session_date + "T12:00:00").toLocaleDateString("pt-PT", { month: "short", year: "numeric" })}</small></span>
            <span className="training-session-main"><strong>Treino #{session.session_number ?? "—"}</strong><small className="training-session-weekday">{new Date(session.session_date + "T12:00:00").toLocaleDateString("pt-PT", { weekday: "long" })}</small>
              <span className="training-session-meta"><span><i className="training-mini-icon training-clock-icon" aria-hidden="true"/> {session.start_time ? session.start_time.slice(0, 5) : "—"} – {session.end_time ? session.end_time.slice(0, 5) : "—"}</span>{session.location && <span>{session.location}</span>}</span>
              <small className="training-session-content">{session.content?.trim() || "Conteúdo por definir"}</small>
              {session.plan_document_path && <em>Plano de treino disponível</em>}
            </span>
            <span className="training-session-chevron" aria-hidden="true">›</span>
          </button>)}
        </div>
        {canManage && showCreateForm && <div className="training-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !creating) setShowCreateForm(false); }}>
          <section className="training-create-modal" role="dialog" aria-modal="true" aria-labelledby="training-create-modal-title">
            <header className="training-create-modal-heading">
              <div><span className="eyebrow">{editingSession ? "AGENDA · EDITAR SESSÃO" : "AGENDA · NOVA SESSÃO"}</span><h3 id="training-create-modal-title">{editingSession ? "Editar treino" : "Criar treino"}</h3><p>Preenche os dados do treino e guarda a sessão.</p></div>
              <button type="button" className="training-modal-close" aria-label="Fechar" disabled={creating} onClick={() => setShowCreateForm(false)}>×</button>
            </header>
            <form className="training-create-form" onSubmit={createSession}>
              <label><span>Número do treino</span><input type="number" min="1" step="1" value={draft.session_number} onChange={event => setDraft(current => ({ ...current, session_number: event.target.value }))} required /><small className="training-footnote">Podes definir qualquer número livre. A criação mantém esse número e não altera os restantes treinos.</small></label>
              <label><span>Descrição do conteúdo do treino</span><textarea rows={4} value={draft.content} onChange={event => setDraft(current => ({ ...current, content: event.target.value }))} placeholder="Descreve os exercícios, objetivos e conteúdos a trabalhar… (opcional)" /></label>
              <label><span>Dia</span><input type="date" value={draft.session_date} onChange={event => setDraft(current => ({ ...current, session_date: event.target.value }))} required /></label>
              <div className="training-form-pair">
                <label><span>Hora de início</span><input type="time" value={draft.start_time} onChange={event => setDraft(current => ({ ...current, start_time: event.target.value }))} required /></label>
                <label><span>Hora de fim</span><input type="time" value={draft.end_time} onChange={event => setDraft(current => ({ ...current, end_time: event.target.value }))} required /></label>
              </div>
              <div className="training-duration-preview"><span>Duração calculada</span><strong>{calculatedDuration ? `${Math.floor(calculatedDuration / 60)}h${String(calculatedDuration % 60).padStart(2, "0")}` : "Verifica as horas"}</strong></div>
              <label><span>Pavilhão</span><select value={draft.pavilion_id} onChange={event => setDraft(current => ({ ...current, pavilion_id: event.target.value }))}><option value="">Pavilhão por definir</option>{pavilions.filter(pavilion => ownClubPavilionIds.includes(pavilion.id)).map(pavilion => <option key={pavilion.id} value={pavilion.id}>{pavilion.name}{pavilion.city ? " · " + pavilion.city : ""}</option>)}</select>{ownClubPavilionIds.length === 0 && <small className="training-footnote">Ainda não existem pavilhões associados ao nosso clube.</small>}</label>
              <label className="training-document-field"><span>Plano de treino</span><small>PDF, Word ou imagem · opcional</small><input type="file" accept=".pdf,.doc,.docx,.odt,.jpg,.jpeg,.png" onChange={event => setPlanFile(event.target.files?.[0] ?? null)} />{planFile && <small className="training-selected-file">Documento selecionado: {planFile.name}</small>}</label>
              <footer className="training-create-modal-actions">
                <button className="secondary-button" type="button" disabled={creating} onClick={() => setShowCreateForm(false)}>Cancelar</button>
                <button className="primary-button" type="submit" disabled={creating}>{creating ? "A guardar…" : "Guardar alterações"}</button>
              </footer>
            </form>
          </section>
        </div>}
      </aside>
      {showDeleteConfirm && selected && <div className="training-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !deletingSession) setShowDeleteConfirm(false); }}>
        <section className="training-create-modal training-delete-modal" role="dialog" aria-modal="true" aria-labelledby="training-delete-title">
          <header className="training-create-modal-heading"><div><span className="eyebrow">AGENDA · ELIMINAR</span><h3 id="training-delete-title">Eliminar treino #{selected.session_number ?? "—"}?</h3><p>Esta ação elimina também os registos de assiduidade e esforço desta sessão. Os números de todos os treinos seguintes serão reduzidos em uma unidade.</p></div><button type="button" className="training-modal-close" aria-label="Fechar" disabled={deletingSession} onClick={() => setShowDeleteConfirm(false)}>×</button></header>
          <footer className="training-create-modal-actions"><button className="secondary-button" type="button" disabled={deletingSession} onClick={() => setShowDeleteConfirm(false)}>Cancelar</button><button className="training-delete-confirm-button" type="button" disabled={deletingSession} onClick={() => void deleteSelectedSession()}>{deletingSession ? "A eliminar…" : "Eliminar treino"}</button></footer>
        </section>
      </div>}
      {selected && <section className="training-detail-panel">
          <div className="training-detail-heading">
            <div><span className="eyebrow">TREINO #{selected.session_number ?? "—"}</span><h3>{new Date(selected.session_date + "T12:00:00").toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h3><p>{selected.start_time ? selected.start_time.slice(0, 5) : "—"} – {selected.end_time ? selected.end_time.slice(0, 5) : "—"} · {selected.duration_minutes ? selected.duration_minutes + " min" : "Duração não disponível"}{selected.location ? " · " + selected.location : ""}</p></div>
            <div className="training-detail-actions">{selected.plan_document_path && <button className="secondary-button" type="button" onClick={() => void openPlan(selected)}>Abrir plano de treino ↗</button>}{canManage && <><button type="button" className="secondary-button" onClick={() => exportSelectedTraining()}>↓ Exportar treino</button><button className="training-edit-button" type="button" aria-label="Editar informações do treino" title="Editar treino" onClick={() => openEditSession(selected)}>✎</button><button className="training-delete-button" type="button" aria-label="Eliminar treino" title="Eliminar treino" onClick={() => setShowDeleteConfirm(true)}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg></button></>}</div>
          </div>
          {selected.content && <p className="training-session-notes">{selected.content}</p>}
          <div className="training-attendance-kpis">
            <article><span>Presenças</span><strong>{counts.present}</strong></article>
            <article><span>Faltas</span><strong>{counts.absent}</strong></article>
            <article><span>Lesionadas</span><strong>{counts.injured}</strong></article><article><span>Por registar</span><strong>{counts.unrecorded}</strong></article>
          </div>
          <div className="training-attendance-heading"><div><h4>{playerId ? "A tua presença e esforço" : "Assiduidade das atletas"}</h4><p>{playerId ? "Consulta o teu estado de presença e a perceção de esforço registada neste treino." : "Regista o estado de cada atleta e o RPE de 1 a 5 para quem participou."}</p></div>{canManage && <button className="primary-button" type="button" onClick={() => void saveAttendance()} disabled={savingAttendance || loadingAttendance}>{savingAttendance ? "A guardar…" : "Guardar registos"}</button>}</div>
          {loadingAttendance ? <div className="empty-state">A carregar assiduidade…</div> : <div className="training-attendance-list">
            <div className={playerId ? "training-attendance-row training-attendance-header training-attendance-player-header" : "training-attendance-row training-attendance-header"}><span>Atleta</span><span>Estado</span>{!playerId && <span>Motivo da ausência</span>}<span>RPE</span></div>
            {players.filter(player => player.profile_id !== null || !!attendance[player.id]?.status).map(player => {
              const item = attendance[player.id];
              if (!item) return null;
              return <div className={playerId ? "training-attendance-row training-attendance-player-row" : "training-attendance-row"} key={player.id}>
                <strong>{player.name}</strong>
                {playerId ? <>
                  <span className={`training-player-status training-player-status-${item.status || "pending"}`}><i aria-hidden="true">{item.status === "present" ? "✓" : item.status === "absent" ? "×" : item.status === "excused" ? "−" : item.status === "injured" ? "+" : "·"}</i>{item.status ? STATUS_LABELS[item.status] : "Por registar"}</span>
                  
                  {item.status === "present" && item.rpe !== null ? <span className="training-player-rpe"><span className="training-player-rpe-bars" aria-label={`RPE ${item.rpe} em 5`}>{[1,2,3,4,5].map(level => <i key={level} className={level <= item.rpe! ? "filled" : ""}/>)}</span><b>{item.rpe}/5</b><small>{["Muito leve","Leve","Moderado","Intenso","Máximo"][item.rpe-1]}</small></span> : <span className="training-player-rpe-empty">{item.status === "present" ? "RPE não registado" : "Sem RPE"}</span>}
                </> : <>
                  <select aria-label={"Estado de " + player.name} value={item.status} disabled={!canManage} onChange={event => updateAttendance(player.id, { status: event.target.value as AttendanceStatus, rpe: event.target.value === "present" ? item.rpe : null })}>
                    <option value="">Por registar</option>
                    {(Object.keys(STATUS_LABELS) as AttendanceStatus[]).map(status => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
                  </select>
                  <input aria-label={"Motivo da ausência de " + player.name} value={item.absence_reason} disabled={!canManage || !item.status || item.status === "present"} onChange={event => updateAttendance(player.id, { absence_reason: event.target.value })} placeholder={item.status === "present" ? "—" : "Indicar motivo"} />
                  <select aria-label={"RPE de " + player.name} value={item.rpe ?? ""} disabled={!canManage || item.status !== "present"} onChange={event => updateAttendance(player.id, { rpe: event.target.value ? Number(event.target.value) : null })}>
                    <option value="">—</option>{[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value}</option>)}
                  </select>
                </>}
              </div>;
            })}
            {players.length === 0 && <p className="training-empty">Não existem atletas no plantel.</p>}
          </div>}
      </section>}
    </section>
    <p className="training-footnote">O RPE é registado numa escala de 1 (muito leve) a 5 (máximo). Não é calculada carga interna/TRIMP.</p>
  </div>;
}
