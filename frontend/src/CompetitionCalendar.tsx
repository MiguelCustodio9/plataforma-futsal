import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";
import { recalculateMatchRatings } from "./recalculateMatchRatings";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";

type Competition = { id: string; name: string; season_label: string; age_group: string | null; competition_format: "championship" | "cup" | "groups_final" | "tournament" | "custom" };
type Phase = { id: string; name: string; phase_type: "league" | "groups" | "knockout"; legs_per_tie: 1 | 2; order_index: number };
type Group = { id: string; phase_id: string; name: string; order_index: number };
type Participant = { id: string; club_id: string; age_group: string | null };
type Club = { id: string; name: string; short_name: string | null; logo_path: string | null };
type Pavilion = { id: string; name: string; city: string | null; is_active: boolean };
type PavilionAssociation = { pavilion_id: string; club_id: string };
type Match = {
  id: string; competition_id: string; phase_id: string; group_id: string | null; round_number: number;
  match_date: string | null; kickoff_time: string | null; pavilion_id: string | null;
  home_participant_id: string | null; away_participant_id: string | null;
  home_is_own_team: boolean; away_is_own_team: boolean; home_score: number | null; away_score: number | null;
  status: string; notes: string | null; administrative_loss_side: "home" | "away" | null; created_at: string; updated_at: string;
};
type Draft = {
  phase_id: string; group_id: string; round_number: string; match_date: string; kickoff_time: string;
  pavilion_id: string; home_team: string; away_team: string; home_score: string; away_score: string;
  status: string; notes: string; administrative_loss_side: "" | "home" | "away";
};
const emptyDraft = (phaseId = ""): Draft => ({ phase_id: phaseId, group_id: "", round_number: "1", match_date: "", kickoff_time: "", pavilion_id: "", home_team: "", away_team: "", home_score: "", away_score: "", status: "scheduled", notes: "", administrative_loss_side: "" });
const STATUS_LABELS: Record<string, string> = { scheduled: "Por disputar", live: "Em curso", completed: "Concluído", postponed: "Adiado", interrupted: "Interrompido", cancelled: "Cancelado" };
const STATUS_OPTIONS = Object.entries(STATUS_LABELS);

export function CompetitionCalendar({ competition, canManage }: { competition: Competition; canManage: boolean }) {
  const [phases, setPhases] = useState<Phase[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubLogoUrls, setClubLogoUrls] = useState<Record<string, string>>({});
  const [pavilions, setPavilions] = useState<Pavilion[]>([]);
  const [pavilionAssociations, setPavilionAssociations] = useState<PavilionAssociation[]>([]);
  const [ownClubId, setOwnClubId] = useState<string | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [ownTeamName, setOwnTeamName] = useState("Núcleo Sporting CP Castelo Branco");
  const [ownTeamLogoUrl, setOwnTeamLogoUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useAutoDismissMessage();
  const [view, setView] = useState<"list" | "week" | "month">("list");
  const [cursor, setCursor] = useState(() => new Date());
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [phaseRes, groupRes, participantRes, clubRes, pavilionRes, pavilionClubRes, matchRes, settingsRes] = await Promise.all([
        supabase.from("competition_phases").select("id,name,phase_type,legs_per_tie,order_index").eq("competition_id", competition.id).order("order_index"),
        supabase.from("competition_groups").select("id,phase_id,name,order_index").order("order_index"),
        supabase.from("competition_participants").select("id,club_id,age_group").eq("competition_id", competition.id),
        supabase.from("clubs").select("id,name,short_name,logo_path").order("name"),
        supabase.from("pavilions").select("id,name,city,is_active").eq("is_active", true).order("name"),
        supabase.from("pavilion_clubs").select("pavilion_id,club_id"),
        supabase.from("competition_matches").select("id,competition_id,phase_id,group_id,round_number,match_date,kickoff_time,pavilion_id,home_participant_id,away_participant_id,home_is_own_team,away_is_own_team,home_score,away_score,status,created_by,created_at,updated_at,match_type,friendly_type,opponent_club_id,opponent_age_group,administrative_loss_side,statistics_recorded,video_url").eq("competition_id", competition.id).order("match_date", { ascending: true, nullsFirst: false }).order("kickoff_time", { ascending: true, nullsFirst: false }).order("round_number"),
        supabase.from("platform_settings").select("club_name,team_name").eq("singleton", true).maybeSingle()
      ]);
      for (const result of [phaseRes,groupRes,participantRes,clubRes,pavilionRes,pavilionClubRes,matchRes]) if (result.error) throw result.error;
      setPhases((phaseRes.data ?? []) as Phase[]); setGroups((groupRes.data ?? []) as Group[]);
      setParticipants((participantRes.data ?? []) as Participant[]); setClubs((clubRes.data ?? []) as Club[]);
      const logoEntries = await Promise.all(((clubRes.data ?? []) as Club[]).filter((club) => club.logo_path).map(async (club) => {
        const { data: signed, error: signedError } = await supabase.storage.from("profile-photos").createSignedUrl(club.logo_path as string, 3600);
        return signedError || !signed?.signedUrl ? null : [club.id, signed.signedUrl] as const;
      }));
      const clubLogoUrlMap = Object.fromEntries(logoEntries.filter((entry): entry is readonly [string, string] => entry !== null));
      setClubLogoUrls(clubLogoUrlMap);
      setPavilions((pavilionRes.data ?? []) as Pavilion[]);
      setPavilionAssociations((pavilionClubRes.data ?? []) as PavilionAssociation[]);
      setMatches(((matchRes.data ?? []) as Omit<Match,"notes">[]).map(match => ({...match,notes:null})));
      const configuredClubName = String(settingsRes.data?.club_name || "").trim().toLocaleLowerCase("pt-PT");
      const ownClub = ((clubRes.data ?? []) as Club[]).find((club) =>
        (configuredClubName !== "" && String(club.name).trim().toLocaleLowerCase("pt-PT") === configuredClubName) ||
        String(club.short_name ?? "").trim().toLocaleLowerCase("pt-PT") === "núcleo scp cb"
      );
      setOwnTeamName(ownClub?.short_name || ownClub?.name || "Núcleo Sporting CP Castelo Branco");
      setOwnTeamLogoUrl(ownClub?.logo_path ? clubLogoUrlMap[ownClub.id] ?? "" : "");
      setOwnClubId(ownClub?.id ?? null);
    } catch (e) {
      console.error("Erro ao carregar calendário:", e);
      setError("Não foi possível carregar o calendário. Confirma se a migration do calendário foi aplicada.");
    } finally { setLoading(false); }
  }, [competition.id]);
  useEffect(() => { void load(); }, [load]);

  const participantClub = useCallback((id: string | null, own: boolean) => {
    if (own) return clubs.find((entry) => entry.id === ownClubId) ?? null;
    const participant = participants.find((entry) => entry.id === id);
    return clubs.find((entry) => entry.id === participant?.club_id) ?? null;
  }, [participants, clubs, ownClubId]);
  const participantLabel = useCallback((id: string) => {
    const participant = participants.find((entry) => entry.id === id);
    if (!participant) return "Equipa não encontrada";
    const club = clubs.find((entry) => entry.id === participant.club_id);
    return club?.short_name || club?.name || "Clube";
  }, [participants, clubs]);
  const pavilionsForClubIds = (clubIds: string[]) => pavilions.filter(pavilion =>
    pavilionAssociations.some(association => association.pavilion_id === pavilion.id && clubIds.includes(association.club_id))
  );
  const draftHomeClubId = draft.home_team === "own" ? ownClubId ?? "" : participants.find(participant => participant.id === draft.home_team)?.club_id ?? "";
  const draftAwayClubId = draft.away_team === "own" ? ownClubId ?? "" : participants.find(participant => participant.id === draft.away_team)?.club_id ?? "";
  const availablePavilions = pavilionsForClubIds([draftHomeClubId, draftAwayClubId].filter(Boolean));
  const teamOptions = useMemo(() => [
    { id: "own", label: ownTeamName + " (equipa própria)" },
    ...participants.map((participant) => ({ id: participant.id, label: participantLabel(participant.id) }))
  ], [ownTeamName, participantLabel]);

  const openNew = () => {
    setEditing(null); setDraft(emptyDraft(phases[0]?.id ?? "")); setError(""); setFormOpen(true);
  };
  const openEdit = async (match: Match) => {
    const isOwnTeamMatch = match.home_is_own_team || match.away_is_own_team;
    let internalNotes: { notes?: string | null } | null = null;
    if (isOwnTeamMatch) {
      const {data,error:notesError}=await supabase.functions.invoke("get-match-notes",{body:{match_id:match.id}});
      if(notesError){setError("Não foi possível carregar as notas internas deste jogo.");return;}
      internalNotes = data;
    }
    setEditing(match.id);
    setDraft({
      phase_id: match.phase_id, group_id: match.group_id ?? "", round_number: String(match.round_number),
      match_date: match.match_date ?? "", kickoff_time: match.kickoff_time?.slice(0,5) ?? "",
      pavilion_id: match.pavilion_id ?? "", home_team: match.home_is_own_team ? "own" : match.home_participant_id ?? "",
      away_team: match.away_is_own_team ? "own" : match.away_participant_id ?? "",
      home_score: match.home_score === null ? "" : String(match.home_score),
      away_score: match.away_score === null ? "" : String(match.away_score), status: match.status, notes: typeof internalNotes?.notes==="string"?internalNotes.notes:"",
      administrative_loss_side: match.administrative_loss_side ?? ""
    });
    setError(""); setFormOpen(true);
  };
  const saveMatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    if (!draft.phase_id || !draft.home_team || !draft.away_team || draft.home_team === draft.away_team) { setError("Seleciona a fase e duas equipas diferentes."); return; }
    if (draft.pavilion_id && !availablePavilions.some(pavilion => pavilion.id === draft.pavilion_id)) { setError("O pavilhão selecionado não está associado a nenhum dos clubes deste jogo."); return; }
    const selectedPhase = phases.find((phase) => phase.id === draft.phase_id);
    const isCupKnockout = competition.competition_format === "cup";
    const maxNumber = isCupKnockout ? selectedPhase?.legs_per_tie ?? 1 : Number.MAX_SAFE_INTEGER;
    if (Number(draft.round_number) < 1 || Number(draft.round_number) > maxNumber) { setError(isCupKnockout ? "A mão indicada não existe nesta fase." : "Indica um número válido."); return; }
    setSaving(true); setError(""); setNotice("");
    const payload = {
      competition_id: competition.id, phase_id: draft.phase_id, group_id: draft.group_id || null,
      round_number: Math.max(1, Number(draft.round_number) || 1), match_date: draft.match_date || null,
      kickoff_time: draft.kickoff_time || null, pavilion_id: draft.pavilion_id || null,
      home_participant_id: draft.home_team === "own" ? null : draft.home_team,
      away_participant_id: draft.away_team === "own" ? null : draft.away_team,
      home_is_own_team: draft.home_team === "own", away_is_own_team: draft.away_team === "own",
      home_score: draft.administrative_loss_side ? (draft.administrative_loss_side === "home" ? 0 : 3) : draft.home_score === "" ? null : Number(draft.home_score),
      away_score: draft.administrative_loss_side ? (draft.administrative_loss_side === "away" ? 0 : 3) : draft.away_score === "" ? null : Number(draft.away_score),
      administrative_loss_side: draft.administrative_loss_side || null,
      status: draft.administrative_loss_side ? "completed" : draft.status,
      ...((draft.home_team === "own" || draft.away_team === "own") ? { notes: draft.notes.trim() || null } : {})
    };
    try {
      const result = editing
        ? await supabase.from("competition_matches").update(payload).eq("id", editing).select("id").single()
        : await supabase.from("competition_matches").insert(payload).select("id").single();
      if (result.error) throw result.error;
      if (payload.home_is_own_team || payload.away_is_own_team) {
        if (payload.status === "completed") await recalculateMatchRatings(result.data.id);
        else {
          const [playerDelete, teamDelete] = await Promise.all([
            supabase.from("match_player_ratings").delete().eq("match_id", result.data.id),
            supabase.from("match_team_ratings").delete().eq("match_id", result.data.id)
          ]);
          if (playerDelete.error || teamDelete.error) throw playerDelete.error ?? teamDelete.error;
        }
      }
      setFormOpen(false); setNotice(editing ? "Jogo atualizado." : "Jogo adicionado ao calendário.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível guardar o jogo."); }
    finally { setSaving(false); }
  };

  const formatDate = (date: string | null) => date ? new Date(date + "T12:00:00").toLocaleDateString("pt-PT", { weekday: "short", day: "2-digit", month: "long", year: "numeric" }) : "Data por definir";
  const formatMonth = (date: Date) => date.toLocaleDateString("pt-PT", { month: "long", year: "numeric" });
  const visibleMatches = useMemo(() => {
    if (view === "list") return matches;
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), view === "month" ? 1 : cursor.getDate() - cursor.getDay() + 1);
    const end = view === "month" ? new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1) : new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
    return matches.filter((match) => {
      if (!match.match_date) return false;
      const date = new Date(match.match_date + "T12:00:00");
      return date >= start && date < end;
    });
  }, [matches, view, cursor]);
  const monthMatches = useMemo(() => {
    const grouped = new Map<string, Match[]>();
    visibleMatches.forEach((match) => { const key = match.match_date ?? "sem-data"; grouped.set(key, [...(grouped.get(key) ?? []), match]); });
    return [...grouped.entries()].sort(([a],[b]) => a.localeCompare(b));
  }, [visibleMatches]);
  const moveCursor = (delta: number) => setCursor((date) => new Date(date.getFullYear(), date.getMonth() + (view === "week" ? 0 : delta), date.getDate() + (view === "week" ? delta * 7 : 0)));

  return <div className="competition-calendar">
    <div className="competition-calendar-heading"><div><span className="eyebrow">CALENDÁRIO OFICIAL · {competition.season_label}</span><h2>{competition.name}</h2><p>Registo manual de jogos, {competition.competition_format === "cup" ? "mãos" : "jornadas"}, pavilhões e resultados desta competição.</p></div></div>
    {notice && <div className="competition-calendar-notice" role="status"><span className="competition-calendar-notice-icon">✓</span><div><strong>{notice}</strong><span>{notice === "Jogo atualizado." ? "As informações do encontro foram atualizadas." : "O encontro ficou registado no calendário da competição."}</span></div><button type="button" aria-label="Fechar aviso" onClick={() => setNotice("")}>×</button></div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="competition-calendar-toolbar">
      <div className="competition-calendar-views">
        {(["month","week","list"] as const).map((item) => <button key={item} type="button" className={view === item ? "is-active" : ""} onClick={() => setView(item)}>{item === "month" ? "Mensal" : item === "week" ? "Semanal" : "Lista"}</button>)}
      </div>
      <div className="competition-calendar-actions">
        {canManage && <button type="button" className="primary-button" onClick={openNew} disabled={phases.length === 0}>+ Adicionar jogo</button>}
      </div>
    </div>
    {view !== "list" && <div className="competition-calendar-period"><button type="button" onClick={() => moveCursor(-1)} aria-label="Período anterior">‹</button><strong>{view === "month" ? formatMonth(cursor) : `Semana de ${formatDate(new Date(cursor.getFullYear(),cursor.getMonth(),cursor.getDate()-cursor.getDay()+1).toISOString().slice(0,10))}`}</strong><button type="button" onClick={() => moveCursor(1)} aria-label="Período seguinte">›</button></div>}
    {loading ? <div className="empty-state"><strong>A carregar calendário…</strong></div> : visibleMatches.length === 0 ? <div className="empty-state"><strong>{matches.length ? "Não há jogos neste período." : "O calendário ainda não tem jogos."}</strong><span>Adiciona manualmente os jogos e respetivas {competition.competition_format === "cup" ? "mãos" : "jornadas"} desta competição.</span></div> : <div className="competition-calendar-match-list match-management">{monthMatches.map(([day, dayMatches]) => <section className="competition-calendar-day" key={day}><h3>{day === "sem-data" ? "Data por definir" : formatDate(day)}</h3><div className="match-management-list">{dayMatches.map((match) => {
      const phase = phases.find((entry) => entry.id === match.phase_id);
      const group = groups.find((entry) => entry.id === match.group_id);
      const pavilion = pavilions.find((entry) => entry.id === match.pavilion_id);
      const home = match.home_is_own_team ? ownTeamName : participantLabel(match.home_participant_id ?? "");
      const away = match.away_is_own_team ? ownTeamName : participantLabel(match.away_participant_id ?? "");
      const homeClub = participantClub(match.home_participant_id, match.home_is_own_team);
      const awayClub = participantClub(match.away_participant_id, match.away_is_own_team);
      const homeLogo = match.home_is_own_team && ownTeamLogoUrl ? ownTeamLogoUrl : homeClub?.logo_path ? clubLogoUrls[homeClub.id] ?? "" : "";
      const awayLogo = match.away_is_own_team && ownTeamLogoUrl ? ownTeamLogoUrl : awayClub?.logo_path ? clubLogoUrls[awayClub.id] ?? "" : "";
      const scoreAvailable = match.home_score !== null && match.away_score !== null;
      return <div key={match.id}>
        <article className="match-management-card">
          <div className="match-management-card-meta">
            <span className="match-kind">Oficial</span>
            <span className="match-management-card-type">{competition.competition_format === "cup" ? `${match.round_number}.ª mão` : `Jornada ${match.round_number}`}</span>
            <span className="match-management-card-type">{phase?.name ?? "Fase"}</span>
            {group && <span className="match-management-card-type">{group.name}</span>}
            {match.administrative_loss_side && <span className="competition-administrative-loss-badge">Derrota administrativa</span>}
            <span className="match-management-card-competition">{competition.name} · {competition.season_label}</span>
            <span className={"match-card-status status-" + match.status}><i aria-hidden="true"/>{STATUS_LABELS[match.status] ?? match.status}</span>
          </div>
          <div className="match-management-card-score">
            <div className="match-management-team">
              <span className={"match-management-team-crest" + (match.home_is_own_team ? " match-management-team-crest-own" : "") + (homeClub?.name?.toLocaleLowerCase("pt-PT").includes("avisenses") ? " match-management-team-crest-avisenses" : "")}>{homeLogo ? <img src={homeLogo} alt={home + " — logótipo"} loading="lazy"/> : <b>{(homeClub?.short_name || homeClub?.name || home).slice(0,2).toLocaleUpperCase("pt-PT")}</b>}</span>
              <strong>{home}</strong>
            </div>
            <div className="match-management-score-block">
              <b>{scoreAvailable ? match.home_score + " – " + match.away_score : "VS"}</b>
              <small>{scoreAvailable ? "RESULTADO" : "PRÓXIMO JOGO"}</small>
            </div>
            <div className="match-management-team">
              <span className={"match-management-team-crest" + (match.away_is_own_team ? " match-management-team-crest-own" : "") + (awayClub?.name?.toLocaleLowerCase("pt-PT").includes("avisenses") ? " match-management-team-crest-avisenses" : "")}>{awayLogo ? <img src={awayLogo} alt={away + " — logótipo"} loading="lazy"/> : <b>{(awayClub?.short_name || awayClub?.name || away).slice(0,2).toLocaleUpperCase("pt-PT")}</b>}</span>
              <strong>{away}</strong>
            </div>
          </div>
          <div className="match-management-card-footer">
            <span><i aria-hidden="true">◷</i>{formatDate(match.match_date)}{match.kickoff_time ? " · " + match.kickoff_time.slice(0,5) : ""}</span>
            <span><i aria-hidden="true">⌖</i>{pavilion ? pavilion.name + (pavilion.city ? " · " + pavilion.city : "") : "Pavilhão por definir"}</span>
          </div>
        </article>
        {canManage && <div className="competition-calendar-match-actions"><button type="button" className="secondary-button" onClick={() => void openEdit(match)}>Editar jogo / resultado</button></div>}
      </div>;
    })}</div></section>)}</div>}
    {formOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setFormOpen(false); }}><section className="staff-modal roster-modal competition-editor-modal" role="dialog" aria-modal="true" aria-labelledby="calendar-match-title">
      <div className="modal-heading"><div><span className="eyebrow">CALENDÁRIO · {competition.competition_format === "cup" ? "MÃO" : "JORNADA"}</span><h2 id="calendar-match-title">{editing ? "Editar jogo" : "Adicionar jogo"}</h2></div><button type="button" className="icon-button" onClick={() => setFormOpen(false)} disabled={saving} aria-label="Fechar">×</button></div>
      <form className="competition-match-form" onSubmit={(event) => void saveMatch(event)}>
        <section className="competition-match-form-section">
          <div className="competition-match-form-section-heading"><span>01</span><div><h3>Identificação do jogo</h3><p>Define a fase, a série e a {competition.competition_format === "cup" ? "mão" : "jornada"} a que pertence.</p></div></div>
          <div className="competition-form-grid competition-match-identification">
            <label><span>Fase</span><select required value={draft.phase_id} onChange={(event) => setDraft((d) => ({...d,phase_id:event.target.value,group_id:"",round_number:"1"}))}><option value="">Selecionar fase</option>{phases.map((phase) => <option key={phase.id} value={phase.id}>{phase.name}</option>)}</select></label>
            <label><span>Grupo / série <small>Opcional</small></span><select value={draft.group_id} onChange={(event) => setDraft((d) => ({...d,group_id:event.target.value}))}><option value="">Sem grupo</option>{groups.filter((group) => group.phase_id === draft.phase_id).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
            <label><span>{competition.competition_format === "cup" ? "Mão" : "Jornada"}</span><input required type="number" min="1" max={competition.competition_format === "cup" ? phases.find((phase) => phase.id === draft.phase_id)?.legs_per_tie ?? 1 : undefined} value={draft.round_number} onChange={(event) => setDraft((d) => ({...d,round_number:event.target.value}))}/></label>
            <label><span>Estado do jogo</span><select value={draft.status} onChange={(event) => setDraft((d) => ({...d,status:event.target.value}))}>{STATUS_OPTIONS.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
        </section>
        <section className="competition-match-form-section">
          <div className="competition-match-form-section-heading"><span>02</span><div><h3>Equipas em confronto</h3><p>Escolhe a equipa da casa e a equipa visitante.</p></div></div>
          <div className="competition-match-teams">
            <label className="competition-match-team-field"><span><small>CASA</small> Equipa da casa</span><select required value={draft.home_team} onChange={(event) => setDraft((d) => ({...d,home_team:event.target.value,pavilion_id:""}))}><option value="">Selecionar equipa da casa</option>{teamOptions.filter((team) => team.id !== draft.away_team || team.id === draft.home_team).map((team) => <option key={team.id} value={team.id}>{team.label}</option>)}</select></label>
            <div className="competition-match-vs" aria-hidden="true">VS</div>
            <label className="competition-match-team-field"><span><small>FORA</small> Equipa visitante</span><select required value={draft.away_team} onChange={(event) => setDraft((d) => ({...d,away_team:event.target.value,pavilion_id:""}))}><option value="">Selecionar equipa visitante</option>{teamOptions.filter((team) => team.id !== draft.home_team || team.id === draft.away_team).map((team) => <option key={team.id} value={team.id}>{team.label}</option>)}</select></label>
          </div>
        </section>
        <section className="competition-match-form-section">
          <div className="competition-match-form-section-heading"><span>03</span><div><h3>Data e local</h3><p>Informação logística do encontro. Podes completar estes dados mais tarde.</p></div></div>
          <div className="competition-form-grid">
            <label><span>Data</span><input type="date" value={draft.match_date} onChange={(event) => setDraft((d) => ({...d,match_date:event.target.value}))}/></label>
            <label><span>Hora de início</span><input type="time" value={draft.kickoff_time} onChange={(event) => setDraft((d) => ({...d,kickoff_time:event.target.value}))}/></label>
            <label className="competition-match-venue-field"><span>Pavilhão</span><select value={draft.pavilion_id} onChange={(event) => setDraft((d) => ({...d,pavilion_id:event.target.value}))}><option value="">Pavilhão por definir</option>{availablePavilions.map((pavilion) => <option key={pavilion.id} value={pavilion.id}>{pavilion.name}{pavilion.city ? " · "+pavilion.city : ""}</option>)}</select></label>
          </div>
        </section>
        <section className="competition-match-form-section competition-match-result-section">
          <div className="competition-match-form-section-heading"><span>04</span><div><h3>Resultado</h3><p>Deixa em branco enquanto o jogo ainda não tiver começado.</p></div></div>
          <label className="competition-administrative-loss-field"><span>Decisão administrativa</span><select value={draft.administrative_loss_side} onChange={(event) => { const side = event.target.value as "" | "home" | "away"; setDraft((d) => ({...d, administrative_loss_side: side, home_score: side ? (side === "home" ? "0" : "3") : "", away_score: side ? (side === "away" ? "0" : "3") : "", status: side ? "completed" : "scheduled"})); }}><option value="">Resultado normal</option><option value="home">Derrota administrativa da equipa da casa</option><option value="away">Derrota administrativa da equipa visitante</option></select>{draft.administrative_loss_side && <small>Resultado fixado automaticamente em {draft.administrative_loss_side === "home" ? "0–3" : "3–0"}.</small>}</label>
          <div className="competition-result-fields">
            <label><span>Golos da equipa da casa</span><input type="number" min="0" inputMode="numeric" value={draft.home_score} disabled={!!draft.administrative_loss_side} onChange={(event) => setDraft((d) => ({...d,home_score:event.target.value}))} placeholder="—"/></label>
            <span className="competition-result-separator">–</span>
            <label><span>Golos da equipa visitante</span><input type="number" min="0" inputMode="numeric" value={draft.away_score} disabled={!!draft.administrative_loss_side} onChange={(event) => setDraft((d) => ({...d,away_score:event.target.value}))} placeholder="—"/></label>
          </div>
        </section>
        {(draft.home_team === "own" || draft.away_team === "own") && <label className="competition-match-notes"><span>Notas adicionais <small>Opcional</small></span><textarea rows={2} value={draft.notes} onChange={(event) => setDraft((d) => ({...d,notes:event.target.value}))} placeholder="Informações relevantes sobre o encontro…"/></label>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions competition-match-form-actions"><button type="button" className="secondary-button" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : editing ? "Guardar alterações" : "Adicionar jogo"}</button></div>
      </form>
    </section></div>}
  </div>;
}
