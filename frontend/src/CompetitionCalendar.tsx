import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";
import { ConfirmDialog } from "./ConfirmDialog";

type Competition = { id: string; name: string; season_label: string; age_group: string | null };
type Phase = { id: string; name: string; phase_type: "league" | "groups" | "knockout"; order_index: number };
type Group = { id: string; phase_id: string; name: string; order_index: number };
type Participant = { id: string; club_id: string; age_group: string | null };
type Club = { id: string; name: string };
type Pavilion = { id: string; name: string; city: string | null; address: string | null; is_active: boolean };
type Match = {
  id: string; competition_id: string; phase_id: string; group_id: string | null; round_number: number;
  match_date: string | null; kickoff_time: string | null; pavilion_id: string | null;
  home_participant_id: string | null; away_participant_id: string | null;
  home_is_own_team: boolean; away_is_own_team: boolean; home_score: number | null; away_score: number | null;
  status: string; notes: string | null; created_at: string; updated_at: string;
};
type MatchHistory = { id: number; changed_at: string; changed_fields: string[]; old_values: Record<string, unknown>; new_values: Record<string, unknown> };
type Draft = {
  phase_id: string; group_id: string; round_number: string; match_date: string; kickoff_time: string;
  pavilion_id: string; home_team: string; away_team: string; home_score: string; away_score: string;
  status: string; notes: string;
};
const emptyDraft = (phaseId = ""): Draft => ({ phase_id: phaseId, group_id: "", round_number: "1", match_date: "", kickoff_time: "", pavilion_id: "", home_team: "", away_team: "", home_score: "", away_score: "", status: "scheduled", notes: "" });
const STATUS_LABELS: Record<string, string> = { scheduled: "Por disputar", live: "Em curso", completed: "Concluído", postponed: "Adiado", interrupted: "Interrompido", cancelled: "Cancelado" };
const STATUS_OPTIONS = Object.entries(STATUS_LABELS);

export function CompetitionCalendar({ competition, canManage, onClose }: { competition: Competition; canManage: boolean; onClose: () => void }) {
  const [phases, setPhases] = useState<Phase[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [pavilions, setPavilions] = useState<Pavilion[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [ownClubName, setOwnClubName] = useState("Núcleo Sporting CP Castelo Branco");
  const [ownTeamName, setOwnTeamName] = useState("Equipa principal");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"list" | "week" | "month">("list");
  const [cursor, setCursor] = useState(() => new Date());
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [formOpen, setFormOpen] = useState(false);
  const [pavilionName, setPavilionName] = useState("");
  const [pavilionCity, setPavilionCity] = useState("");
  const [pavilionOpen, setPavilionOpen] = useState(false);
  const [historyMatch, setHistoryMatch] = useState<string | null>(null);
  const [history, setHistory] = useState<MatchHistory[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [generatePhase, setGeneratePhase] = useState("");
  const [generateRounds, setGenerateRounds] = useState("1");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [phaseRes, groupRes, participantRes, clubRes, pavilionRes, matchRes, settingsRes] = await Promise.all([
        supabase.from("competition_phases").select("id,name,phase_type,order_index").eq("competition_id", competition.id).order("order_index"),
        supabase.from("competition_groups").select("id,phase_id,name,order_index").order("order_index"),
        supabase.from("competition_participants").select("id,club_id,age_group").eq("competition_id", competition.id),
        supabase.from("clubs").select("id,name").order("name"),
        supabase.from("pavilions").select("id,name,city,address,is_active").eq("is_active", true).order("name"),
        supabase.from("competition_matches").select("*").eq("competition_id", competition.id).order("match_date", { ascending: true, nullsFirst: false }).order("kickoff_time", { ascending: true, nullsFirst: false }).order("round_number"),
        supabase.from("platform_settings").select("club_name,team_name").eq("singleton", true).maybeSingle()
      ]);
      for (const result of [phaseRes,groupRes,participantRes,clubRes,pavilionRes,matchRes]) if (result.error) throw result.error;
      setPhases((phaseRes.data ?? []) as Phase[]); setGroups((groupRes.data ?? []) as Group[]);
      setParticipants((participantRes.data ?? []) as Participant[]); setClubs((clubRes.data ?? []) as Club[]);
      setPavilions((pavilionRes.data ?? []) as Pavilion[]); setMatches((matchRes.data ?? []) as Match[]);
      setOwnClubName(String(settingsRes.data?.club_name || "Núcleo Sporting CP Castelo Branco"));
      setOwnTeamName(String(settingsRes.data?.team_name || "Equipa principal"));
    } catch (e) {
      console.error("Erro ao carregar calendário:", e);
      setError("Não foi possível carregar o calendário. Confirma se a migration do calendário foi aplicada.");
    } finally { setLoading(false); }
  }, [competition.id]);
  useEffect(() => { void load(); }, [load]);

  const teamLabel = (id: string | null, own: boolean) => own ? ownTeamName : clubs.find((club) => participants.find((p) => p.id === id)?.club_id === club.id)?.name ?? "Equipa por identificar";
  const participantLabel = useCallback((id: string) => {
    const participant = participants.find((entry) => entry.id === id);
    if (!participant) return "Equipa não encontrada";
    const club = clubs.find((entry) => entry.id === participant.club_id)?.name ?? "Clube";
    return participant.age_group ? `${club} · ${participant.age_group}` : club;
  }, [participants, clubs]);
  const teamOptions = useMemo(() => [
    { id: "own", label: ownTeamName + " (equipa própria)" },
    ...participants.map((participant) => ({ id: participant.id, label: participantLabel(participant.id) }))
  ], [participants, clubs, ownTeamName, participantLabel]);

  const openNew = () => {
    setEditing(null); setDraft(emptyDraft(phases[0]?.id ?? "")); setError(""); setFormOpen(true);
  };
  const openEdit = (match: Match) => {
    setEditing(match.id);
    setDraft({
      phase_id: match.phase_id, group_id: match.group_id ?? "", round_number: String(match.round_number),
      match_date: match.match_date ?? "", kickoff_time: match.kickoff_time?.slice(0,5) ?? "",
      pavilion_id: match.pavilion_id ?? "", home_team: match.home_is_own_team ? "own" : match.home_participant_id ?? "",
      away_team: match.away_is_own_team ? "own" : match.away_participant_id ?? "",
      home_score: match.home_score === null ? "" : String(match.home_score),
      away_score: match.away_score === null ? "" : String(match.away_score), status: match.status, notes: match.notes ?? ""
    });
    setError(""); setFormOpen(true);
  };
  const saveMatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    if (!draft.phase_id || !draft.home_team || !draft.away_team || draft.home_team === draft.away_team) { setError("Seleciona a fase e duas equipas diferentes."); return; }
    setSaving(true); setError(""); setNotice("");
    const payload = {
      competition_id: competition.id, phase_id: draft.phase_id, group_id: draft.group_id || null,
      round_number: Math.max(1, Number(draft.round_number) || 1), match_date: draft.match_date || null,
      kickoff_time: draft.kickoff_time || null, pavilion_id: draft.pavilion_id || null,
      home_participant_id: draft.home_team === "own" ? null : draft.home_team,
      away_participant_id: draft.away_team === "own" ? null : draft.away_team,
      home_is_own_team: draft.home_team === "own", away_is_own_team: draft.away_team === "own",
      home_score: draft.home_score === "" ? null : Number(draft.home_score),
      away_score: draft.away_score === "" ? null : Number(draft.away_score),
      status: draft.status, notes: draft.notes.trim() || null
    };
    try {
      const result = editing ? await supabase.from("competition_matches").update(payload).eq("id", editing) : await supabase.from("competition_matches").insert(payload);
      if (result.error) throw result.error;
      setFormOpen(false); setNotice(editing ? "Jogo atualizado. A alteração ficou registada no histórico." : "Jogo adicionado ao calendário.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível guardar o jogo."); }
    finally { setSaving(false); }
  };

  const addPavilion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!canManage || pavilionName.trim().length < 2) return;
    setSaving(true); setError("");
    try {
      const { error: insertError } = await supabase.from("pavilions").insert({ name: pavilionName.trim(), city: pavilionCity.trim() || null });
      if (insertError) throw insertError;
      setPavilionName(""); setPavilionCity(""); setPavilionOpen(false); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível adicionar o pavilhão."); }
    finally { setSaving(false); }
  };

  const generateLeague = async () => {
    const phase = phases.find((entry) => entry.id === generatePhase);
    if (!canManage || !phase || phase.phase_type !== "league") return;
    if (matches.some((match) => match.phase_id === phase.id)) { setError("Esta fase já tem jogos. A geração automática não irá substituir nem duplicar o calendário existente."); return; }
    const teams = ["own", ...participants.map((participant) => participant.id)];
    if (teams.length < 2) { setError("São necessárias pelo menos duas equipas inscritas."); return; }
    const rounds = Number(generateRounds) === 2 ? 2 : 1;
    const rotating: (string | null)[] = [...teams];
    if (rotating.length % 2) rotating.push(null);
    const totalRounds = rotating.length - 1;
    const half = rotating.length / 2;
    const fixtures: { home: string; away: string; round: number }[] = [];
    for (let round = 0; round < totalRounds; round++) {
      for (let i = 0; i < half; i++) {
        const first = rotating[i], second = rotating[rotating.length - 1 - i];
        if (first && second) fixtures.push({ home: round % 2 === 0 ? first : second, away: round % 2 === 0 ? second : first, round: round + 1 });
      }
      const fixed = rotating[0]; const rest = rotating.slice(1);
      rest.unshift(rest.pop()!); rotating.splice(0, rotating.length, fixed, ...rest);
    }
    const allFixtures = rounds === 2 ? [...fixtures, ...fixtures.map((item) => ({ home: item.away, away: item.home, round: item.round + totalRounds }))] : fixtures;
    setSaving(true); setError("");
    try {
      const rows = allFixtures.map((item) => ({
        competition_id: competition.id, phase_id: phase.id, round_number: item.round,
        home_participant_id: item.home === "own" ? null : item.home, away_participant_id: item.away === "own" ? null : item.away,
        home_is_own_team: item.home === "own", away_is_own_team: item.away === "own", status: "scheduled"
      }));
      const { error: insertError } = await supabase.from("competition_matches").insert(rows);
      if (insertError) throw insertError;
      setNotice(`Calendário gerado: ${allFixtures.length} jogos em ${totalRounds * rounds} jornadas. As datas, horas e pavilhões podem ser preenchidos e ajustados manualmente.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível gerar o calendário."); }
    finally { setSaving(false); }
  };

  const showHistory = async (match: Match) => {
    setHistoryMatch(match.id); setHistory([]);
    const { data, error: historyError } = await supabase.from("competition_match_history").select("id,changed_at,changed_fields,old_values,new_values").eq("match_id", match.id).order("changed_at", { ascending: false }).limit(20);
    if (historyError) { setError("Não foi possível consultar o histórico deste jogo."); return; }
    setHistory((data ?? []) as MatchHistory[]);
  };
  const formatDate = (date: string | null) => date ? new Date(date + "T12:00:00").toLocaleDateString("pt-PT", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }) : "Data por definir";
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
  const selectedHistoryMatch = matches.find((match) => match.id === historyMatch);

  return <div className="competition-calendar">
    <div className="competition-calendar-heading"><div><span className="eyebrow">CALENDÁRIO OFICIAL · {competition.season_label}</span><h2>{competition.name}</h2><p>Jogos, jornadas, pavilhões e resultados desta competição.</p></div><button type="button" className="secondary-button" onClick={onClose}>Voltar às competições</button></div>
    {notice && <p className="club-notice" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="competition-calendar-toolbar">
      <div className="competition-calendar-views">
        {(["month","week","list"] as const).map((item) => <button key={item} type="button" className={view === item ? "is-active" : ""} onClick={() => setView(item)}>{item === "month" ? "Mensal" : item === "week" ? "Semanal" : "Lista"}</button>)}
      </div>
      <div className="competition-calendar-actions">
        {canManage && <button type="button" className="secondary-button" onClick={() => setPavilionOpen((value) => !value)}>Gerir pavilhões</button>}
        {canManage && <button type="button" className="primary-button" onClick={openNew} disabled={phases.length === 0}>+ Adicionar jogo</button>}
      </div>
    </div>
    {view !== "list" && <div className="competition-calendar-period"><button type="button" onClick={() => moveCursor(-1)} aria-label="Período anterior">‹</button><strong>{view === "month" ? formatMonth(cursor) : `Semana de ${formatDate(new Date(cursor.getFullYear(),cursor.getMonth(),cursor.getDate()-cursor.getDay()+1).toISOString().slice(0,10))}`}</strong><button type="button" onClick={() => moveCursor(1)} aria-label="Período seguinte">›</button></div>}
    {canManage && phases.some((phase) => phase.phase_type === "league") && matches.length === 0 && <section className="competition-calendar-generator">
      <div><span className="eyebrow">GERAÇÃO AUTOMÁTICA</span><h3>Gerar calendário de fase regular</h3><p>Cria emparelhamentos de todas as equipas inscritas, incluindo a equipa própria. Depois podes preencher e ajustar datas, horas e pavilhões.</p></div>
      <label><span>Fase</span><select value={generatePhase} onChange={(event) => setGeneratePhase(event.target.value)}><option value="">Selecionar fase regular</option>{phases.filter((phase) => phase.phase_type === "league").map((phase) => <option key={phase.id} value={phase.id}>{phase.name}</option>)}</select></label>
      <label><span>Voltas</span><select value={generateRounds} onChange={(event) => setGenerateRounds(event.target.value)}><option value="1">Uma volta</option><option value="2">Duas voltas</option></select></label>
      <button type="button" className="secondary-button" onClick={() => void generateLeague()} disabled={saving || !generatePhase}>{saving ? "A gerar…" : "Gerar jogos"}</button>
    </section>}
    {pavilionOpen && <form className="competition-pavilion-form" onSubmit={(event) => void addPavilion(event)}><strong>Adicionar pavilhão à base central</strong><label><span>Nome do pavilhão</span><input required minLength={2} value={pavilionName} onChange={(event) => setPavilionName(event.target.value)} placeholder="Nome do recinto" /></label><label><span>Localidade (opcional)</span><input value={pavilionCity} onChange={(event) => setPavilionCity(event.target.value)} placeholder="Localidade" /></label><button className="primary-button" type="submit" disabled={saving}>{saving ? "A guardar…" : "Guardar pavilhão"}</button></form>}
    {loading ? <div className="empty-state"><strong>A carregar calendário…</strong></div> : visibleMatches.length === 0 ? <div className="empty-state"><strong>{matches.length ? "Não há jogos neste período." : "O calendário ainda não tem jogos."}</strong><span>Adiciona jogos manualmente ou gera os emparelhamentos de uma fase regular.</span></div> : <div className="competition-calendar-match-list">{monthMatches.map(([day, dayMatches]) => <section className="competition-calendar-day" key={day}><h3>{day === "sem-data" ? "Data por definir" : formatDate(day)}</h3>{dayMatches.map((match) => {
      const phase = phases.find((entry) => entry.id === match.phase_id);
      const group = groups.find((entry) => entry.id === match.group_id);
      const pavilion = pavilions.find((entry) => entry.id === match.pavilion_id);
      const home = match.home_is_own_team ? ownTeamName : participantLabel(match.home_participant_id ?? "");
      const away = match.away_is_own_team ? ownTeamName : participantLabel(match.away_participant_id ?? "");
      return <article className="competition-calendar-match" key={match.id}>
        <div className="competition-calendar-match-meta"><span>JORNADA {match.round_number}</span><span>{phase?.name ?? "Fase"}</span>{group && <span>{group.name}</span>}<span className={`competition-match-status status-${match.status}`}>{STATUS_LABELS[match.status] ?? match.status}</span></div>
        <div className="competition-calendar-score"><strong>{home}</strong><span>{match.home_score !== null && match.away_score !== null ? `${match.home_score} – ${match.away_score}` : "vs"}</span><strong>{away}</strong></div>
        <div className="competition-calendar-match-details"><span>{match.kickoff_time ? match.kickoff_time.slice(0,5) : "Hora por definir"}</span><span>{pavilion ? `${pavilion.name}${pavilion.city ? " · " + pavilion.city : ""}` : "Pavilhão por definir"}</span>{match.notes && <span>{match.notes}</span>}</div>
        <div className="competition-calendar-match-actions">{canManage && <button type="button" className="secondary-button" onClick={() => openEdit(match)}>Editar jogo / resultado</button>}<button type="button" className="text-button" onClick={() => void showHistory(match)}>Histórico de alterações</button></div>
      </article>;
    })}</section>)}</div>}
    {formOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setFormOpen(false); }}><section className="staff-modal roster-modal competition-editor-modal" role="dialog" aria-modal="true" aria-labelledby="calendar-match-title">
      <div className="modal-heading"><div><span className="eyebrow">CALENDÁRIO · JORNADA</span><h2 id="calendar-match-title">{editing ? "Editar jogo" : "Adicionar jogo"}</h2></div><button type="button" className="icon-button" onClick={() => setFormOpen(false)} disabled={saving} aria-label="Fechar">×</button></div>
      <form className="competition-match-form" onSubmit={(event) => void saveMatch(event)}>
        <div className="competition-form-grid"><label><span>Fase</span><select required value={draft.phase_id} onChange={(event) => setDraft((d) => ({...d,phase_id:event.target.value,group_id:""}))}><option value="">Selecionar fase</option>{phases.map((phase) => <option key={phase.id} value={phase.id}>{phase.name}</option>)}</select></label><label><span>Grupo / série (opcional)</span><select value={draft.group_id} onChange={(event) => setDraft((d) => ({...d,group_id:event.target.value}))}><option value="">Sem grupo</option>{groups.filter((group) => group.phase_id === draft.phase_id).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label><label><span>Jornada</span><input required type="number" min="1" value={draft.round_number} onChange={(event) => setDraft((d) => ({...d,round_number:event.target.value}))}/></label><label><span>Estado</span><select value={draft.status} onChange={(event) => setDraft((d) => ({...d,status:event.target.value}))}>{STATUS_OPTIONS.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
        <div className="competition-form-grid"><label><span>Equipa da casa</span><select required value={draft.home_team} onChange={(event) => setDraft((d) => ({...d,home_team:event.target.value}))}><option value="">Selecionar equipa</option>{teamOptions.map((team) => <option key={team.id} value={team.id}>{team.label}</option>)}</select></label><label><span>Equipa visitante</span><select required value={draft.away_team} onChange={(event) => setDraft((d) => ({...d,away_team:event.target.value}))}><option value="">Selecionar equipa</option>{teamOptions.map((team) => <option key={team.id} value={team.id}>{team.label}</option>)}</select></label><label><span>Data</span><input type="date" value={draft.match_date} onChange={(event) => setDraft((d) => ({...d,match_date:event.target.value}))}/></label><label><span>Hora</span><input type="time" value={draft.kickoff_time} onChange={(event) => setDraft((d) => ({...d,kickoff_time:event.target.value}))}/></label><label><span>Pavilhão</span><select value={draft.pavilion_id} onChange={(event) => setDraft((d) => ({...d,pavilion_id:event.target.value}))}><option value="">Por definir</option>{pavilions.map((pavilion) => <option key={pavilion.id} value={pavilion.id}>{pavilion.name}{pavilion.city ? " · "+pavilion.city : ""}</option>)}</select></label></div>
        <div className="competition-result-fields"><label><span>Resultado da casa</span><input type="number" min="0" value={draft.home_score} onChange={(event) => setDraft((d) => ({...d,home_score:event.target.value}))} placeholder="—"/></label><span>–</span><label><span>Resultado visitante</span><input type="number" min="0" value={draft.away_score} onChange={(event) => setDraft((d) => ({...d,away_score:event.target.value}))} placeholder="—"/></label></div>
        <label><span>Observações (opcional)</span><textarea rows={2} value={draft.notes} onChange={(event) => setDraft((d) => ({...d,notes:event.target.value}))}/></label>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : "Guardar jogo"}</button></div>
      </form>
    </section></div>}
    {historyMatch && selectedHistoryMatch && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setHistoryMatch(null); }}><section className="staff-modal roster-modal" role="dialog" aria-modal="true" aria-labelledby="match-history-title"><div className="modal-heading"><div><span className="eyebrow">AUDITORIA DO JOGO</span><h2 id="match-history-title">Histórico de alterações</h2><p>{teamLabel(selectedHistoryMatch.home_participant_id,selectedHistoryMatch.home_is_own_team)} vs {teamLabel(selectedHistoryMatch.away_participant_id,selectedHistoryMatch.away_is_own_team)}</p></div><button type="button" className="icon-button" onClick={() => setHistoryMatch(null)} aria-label="Fechar">×</button></div>{history.length === 0 ? <div className="empty-state"><strong>Sem alterações registadas.</strong></div> : <div className="competition-history-list">{history.map((item) => <article key={item.id}><strong>{new Date(item.changed_at).toLocaleString("pt-PT")}</strong><span>Campos alterados: {item.changed_fields.join(", ")}</span></article>)}</div>}</section></div>}
  </div>;
}
