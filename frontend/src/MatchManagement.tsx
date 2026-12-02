import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";
import { removeWhiteBackgroundFromImageUrl } from "./lib/imageProcessing";
import { MatchLiveCenter } from "./MatchLiveCenter";

type Club = { id: string; name: string; short_name: string | null; city: string | null; logo_path: string | null };
type Participant = { id: string; club_id: string; age_group: string | null };
type Competition = { id: string; name: string; season_label: string };
type Pavilion = { id: string; name: string; city: string | null; is_active: boolean };
type Match = {
  id: string; competition_id: string | null; match_date: string | null; kickoff_time: string | null;
  pavilion_id: string | null; home_participant_id: string | null; away_participant_id: string | null;
  home_is_own_team: boolean; away_is_own_team: boolean; home_score: number | null; away_score: number | null;
  status: string; notes: string | null; match_type: "official" | "friendly"; friendly_type: string | null;
  opponent_club_id: string | null; opponent_age_group: string | null; administrative_loss_side: "home" | "away" | null;
};
type Player = { id: string; name: string; full_name: string; status: string; photo_path: string | null };
type GameStaffMember = { id: string; name: string; full_name: string; status: string; staff_member_roles: { role_name: string }[] | null };
type PlayerEvaluation = { id: string; match_id: string; player_id: string; criterion: string; score: number };
type SquadRow = { player_id: string; shirt_number: number | null; leadership_role: "captain" | "vice_captain" | null; status: "called_up" | "not_called" | "injured" };
type LineupRow = { player_id: string; period: number; position: string; is_starting: boolean };
type Draft = {
  opponent_club_id: string; opponent_age_group: string; friendly_type: string; own_team_location: "home" | "away";
  match_date: string; kickoff_time: string; pavilion_id: string; own_score: string; opponent_score: string; notes: string; administrative_loser: "" | "own" | "opponent";
};
const EVALUATION_CRITERIA = ["Posicionamento","Inteligência tática","Comunicação","Atitude e compromisso","Cumprimento das indicações","Contributo coletivo"] as const;
const AGE_GROUPS = ["Seniores", "Juniores", "Juvenis", "Iniciados", "Infantis", "Benjamins", "Traquinas", "Petizes"];
const FRIENDLY_TYPES = [["preparation","Preparação"],["presentation","Apresentação"],["tournament","Torneio"],["commemorative","Comemorativo"],["other","Outro"]] as const;
const STATUS_LABELS: Record<string,string> = { scheduled:"Por disputar", live:"Em curso", completed:"Concluído", postponed:"Adiado", interrupted:"Interrompido", cancelled:"Cancelado" };
const emptyDraft = (): Draft => ({ opponent_club_id:"", opponent_age_group:"Seniores", friendly_type:"preparation", own_team_location:"home", match_date:"", kickoff_time:"", pavilion_id:"", own_score:"", opponent_score:"", notes:"", administrative_loser:"" });

type MatchSummaryEditOption={value:string;label:string};
function MatchSummaryEditableField({label,value,displayValue,canEdit,type="text",options=[],onSave}:{label:string;value:string;displayValue?:string;canEdit:boolean;type?:"date"|"time"|"number"|"select"|"score"|"text";options?:MatchSummaryEditOption[];onSave:(value:string)=>Promise<void>}){
  const [editing,setEditing]=useState(false);
  const [draft,setDraft]=useState(value);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{if(!editing)setDraft(value);},[value,editing]);
  const commit=async()=>{
    setBusy(true);setError("");
    try{await onSave(draft);setEditing(false);}
    catch(e){setError(e instanceof Error?e.message:"Não foi possível guardar.");}
    finally{setBusy(false);}
  };
  return <article className="match-summary-field"><span className="match-summary-field-label">{label}</span>{editing?<div className="match-summary-field-editor">
    <div className="match-summary-editor-heading"><span className="match-summary-editor-icon">✎</span><div><strong>Editar {label.toLocaleLowerCase("pt-PT")}</strong><small>Altera apenas este campo do jogo.</small></div></div>
    <div className="match-summary-editor-control">
      {type==="select"?<select autoFocus value={draft} onChange={e=>setDraft(e.target.value)}>{options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select>
        :type==="score"?<div className="match-summary-score-inputs"><label><span>Equipa da casa</span><input autoFocus aria-label="Resultado da equipa da casa" type="number" min="0" step="1" value={draft.split(":")[0]??""} onChange={e=>setDraft(e.target.value+":"+((draft.split(":")[1])??""))} placeholder="0"/></label><b>–</b><label><span>Equipa visitante</span><input aria-label="Resultado da equipa visitante" type="number" min="0" step="1" value={draft.split(":")[1]??""} onChange={e=>setDraft((draft.split(":")[0]??"")+":"+e.target.value)} placeholder="0"/></label></div>
        :<input autoFocus type={type} value={draft} onChange={e=>setDraft(e.target.value)} />}
    </div>
    <div className="match-summary-field-actions"><button type="button" className="match-summary-save" onClick={()=>void commit()} disabled={busy}>{busy?"A guardar…":"Guardar alterações"}</button><button type="button" className="match-summary-cancel" onClick={()=>{setEditing(false);setError("");}} disabled={busy}>Cancelar</button></div>
    {error&&<small className="roster-field-error">{error}</small>}
  </div>:<div className="match-summary-field-value"><strong>{displayValue??(value||"Por definir")}</strong>{canEdit&&<button type="button" className="roster-field-pencil match-summary-pencil" aria-label={`Editar ${label}`} title={`Editar ${label}`} onClick={()=>{setDraft(value);setEditing(true);}}>✎</button>}</div>}</article>;
}

export function MatchManagement({ canManage }: { canManage: boolean }) {
  const [matches,setMatches] = useState<Match[]>([]);
  const [clubs,setClubs] = useState<Club[]>([]);
  const [clubLogoUrls,setClubLogoUrls] = useState<Record<string,string>>({});
  const [ownClubLogoUrl,setOwnClubLogoUrl] = useState("");
  const [participants,setParticipants] = useState<Participant[]>([]);
  const [competitions,setCompetitions] = useState<Competition[]>([]);
  const [pavilions,setPavilions] = useState<Pavilion[]>([]);
  const [players,setPlayers] = useState<Player[]>([]);
  const [playerPhotoUrls,setPlayerPhotoUrls] = useState<Record<string,string>>({});
  const [staffMembers,setStaffMembers] = useState<GameStaffMember[]>([]);
  const [squadStaffIds,setSquadStaffIds] = useState<string[]>([]);
  const [evaluationRows,setEvaluationRows] = useState<PlayerEvaluation[]>([]);
  const [evaluationEligiblePlayerIds,setEvaluationEligiblePlayerIds] = useState<string[]>([]);
  const [evaluationMatch,setEvaluationMatch] = useState<Match|null>(null);
  const [squadMatch,setSquadMatch] = useState<Match|null>(null);
  const [squadIds,setSquadIds] = useState<string[]>([]);
  const [squadStatuses,setSquadStatuses] = useState<Record<string,"called_up"|"not_called"|"injured">>({});
  const [squadStatusExplicit,setSquadStatusExplicit] = useState<Record<string,boolean>>({});
  const [keeperReplacementId,setKeeperReplacementId] = useState("");
  const [squadNumbers,setSquadNumbers] = useState<Record<string,string>>({});
  const [squadLeadership,setSquadLeadership] = useState<Record<string,"captain"|"vice_captain"|"">>({});
  const [startingByPeriod,setStartingByPeriod] = useState<Record<1|2,string[]>>({1:[],2:[]});
  const [positionsByPeriod,setPositionsByPeriod] = useState<Record<string,string>>({});
  const [squadLoading,setSquadLoading] = useState(false);
  const [squadSaving,setSquadSaving] = useState(false);
  const [squadError,setSquadError] = useState("");
  const [squadNotice,setSquadNotice] = useState("");
  const [evaluationPlayerId,setEvaluationPlayerId] = useState("");
  const [evaluationDraft,setEvaluationDraft] = useState<Record<string,string>>({});
  const [evaluationSaving,setEvaluationSaving] = useState<string|null>(null);
  const [evaluationError,setEvaluationError] = useState("");
  const [evaluationNotice,setEvaluationNotice] = useState("");
  const [ownClubId,setOwnClubId] = useState("");
  const [ownTeamName,setOwnTeamName] = useState("Núcleo Sporting CP Castelo Branco");
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [filter,setFilter] = useState<"all"|"official"|"friendly">("all");
  const [formOpen,setFormOpen] = useState(false);
  const [draft,setDraft] = useState<Draft>(emptyDraft());
  const [selectedMatch,setSelectedMatch] = useState<Match|null>(null);
  const [detailTab,setDetailTab] = useState<"summary"|"squad"|"live"|"stats"|"evaluation">("summary");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [matchRes,clubRes,participantRes,competitionRes,pavilionRes,settingsRes,playerRes,staffRes] = await Promise.all([
        supabase.from("competition_matches").select("*").or("home_is_own_team.eq.true,away_is_own_team.eq.true").order("match_date",{ascending:false,nullsFirst:false}).order("kickoff_time",{ascending:false,nullsFirst:false}),
        supabase.from("clubs").select("id,name,short_name,city,logo_path").order("name"),
        supabase.from("competition_participants").select("id,club_id,age_group"),
        supabase.from("competitions").select("id,name,season_label").order("season_label",{ascending:false}),
        supabase.from("pavilions").select("id,name,city,is_active").eq("is_active",true).order("name"),
        supabase.from("platform_settings").select("club_name,team_name").eq("singleton",true).maybeSingle(),
        supabase.from("players").select("id,name,full_name,status,photo_path").order("name"),
        supabase.from("staff_members").select("id,name,full_name,status,staff_member_roles(role_name)").order("name")
      ]);
      for (const result of [matchRes,clubRes,participantRes,competitionRes,pavilionRes,playerRes,staffRes]) if (result.error) throw result.error;
      const clubRows = (clubRes.data ?? []) as Club[];
      setMatches((matchRes.data ?? []) as Match[]); setClubs(clubRows);
      const logoEntries = await Promise.all(clubRows.filter((club) => club.logo_path).map(async (club) => {
        const { data: signed, error: signedError } = await supabase.storage.from("profile-photos").createSignedUrl(club.logo_path as string, 3600);
        return signedError || !signed?.signedUrl ? null : [club.id, signed.signedUrl] as const;
      }));
      setClubLogoUrls(Object.fromEntries(logoEntries.filter((entry): entry is readonly [string,string] => entry !== null)));
      setParticipants((participantRes.data ?? []) as Participant[]);
      setCompetitions((competitionRes.data ?? []) as Competition[]);
      setPavilions((pavilionRes.data ?? []) as Pavilion[]);
      const playerRows = (playerRes.data ?? []) as Player[];
      setPlayers(playerRows);
      setPlayerPhotoUrls({});
      const photoPaths = [...new Set(playerRows.flatMap(player => player.photo_path ? [player.photo_path] : []))];
      if (photoPaths.length) {
        const signedEntries = await Promise.all(photoPaths.map(async path => {
          const { data, error: photoError } = await supabase.storage.from("profile-photos").createSignedUrl(path, 3600);
          if (photoError || !data?.signedUrl) {
            console.warn("Não foi possível carregar uma fotografia da convocatória:", photoError?.message ?? path);
            return null;
          }
          return [path, data.signedUrl] as const;
        }));
        const urlByPath = new Map(signedEntries.filter((entry): entry is readonly [string,string] => entry !== null));
        setPlayerPhotoUrls(Object.fromEntries(playerRows.flatMap(player => player.photo_path && urlByPath.has(player.photo_path) ? [[player.id, urlByPath.get(player.photo_path)!]] : [])));
      }
      setStaffMembers((staffRes.data ?? []) as GameStaffMember[]);
      const configured = String(settingsRes.data?.club_name ?? "Núcleo Sporting CP Castelo Branco").trim();
      const own = clubRows.find((club) => club.name.trim().toLocaleLowerCase("pt-PT") === configured.toLocaleLowerCase("pt-PT"));
      setOwnClubId(own?.id ?? "");
      setOwnTeamName(own?.short_name || own?.name || String(settingsRes.data?.team_name || "Núcleo Sporting CP Castelo Branco"));
      const { data: ownEmblemPath, error: ownEmblemError } = await supabase.rpc("get_platform_club_emblem_path");
      if (!ownEmblemError && ownEmblemPath) {
        const { data: ownEmblem } = supabase.storage.from("platform-branding").getPublicUrl(ownEmblemPath);
        setOwnClubLogoUrl(await removeWhiteBackgroundFromImageUrl(ownEmblem.publicUrl));
      } else {
        setOwnClubLogoUrl("");
      }
    } catch (loadError) {
      console.error("Erro ao carregar jogos:",loadError);
      setError("Não foi possível carregar os jogos. Confirma se a migration do módulo Jogos foi aplicada.");
    } finally { setLoading(false); }
  },[]);
  useEffect(() => { void load(); },[load]);
  useEffect(() => {
    if (!selectedMatch || detailTab !== "squad") return;
    const previousTitle = document.title;
    document.title = "Convocatória";
    return () => { document.title = previousTitle; };
  },[selectedMatch,detailTab]);

  const clubById = useMemo(() => new Map(clubs.map((club) => [club.id,club])),[clubs]);
  const participantById = useMemo(() => new Map(participants.map((participant) => [participant.id,participant])),[participants]);
  const competitionById = useMemo(() => new Map(competitions.map((competition) => [competition.id,competition])),[competitions]);
  const visibleMatches = useMemo(() => matches.filter((match) => filter === "all" || match.match_type === filter),[matches,filter]);
  const friendlyCount = matches.filter((match) => match.match_type === "friendly").length;
  const officialCount = matches.filter((match) => match.match_type === "official").length;

  const sideClubId = (match: Match, side: "home"|"away") => {
    const own = side === "home" ? match.home_is_own_team : match.away_is_own_team;
    if (own) return ownClubId;
    if (match.match_type === "friendly") return match.opponent_club_id ?? "";
    const participantId = side === "home" ? match.home_participant_id : match.away_participant_id;
    return participantById.get(participantId ?? "")?.club_id ?? "";
  };
  const sideLabel = (match: Match, side: "home"|"away") => {
    const own = side === "home" ? match.home_is_own_team : match.away_is_own_team;
    if (own) return ownTeamName;
    if (match.match_type === "friendly") {
      const opponent = clubById.get(match.opponent_club_id ?? "");
      return opponent?.short_name || opponent?.name || "Adversário";
    }
    const participantId = side === "home" ? match.home_participant_id : match.away_participant_id;
    const participant = participantById.get(participantId ?? "");
    const club = participant ? clubById.get(participant.club_id) : undefined;
    return club?.short_name || club?.name || "Adversário";
  };
  // O calendário central disponibiliza todos os pavilhões ativos para registo manual de jogos.
  const availablePavilions = pavilions;

  const createFriendly = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    if (!draft.opponent_club_id || !draft.opponent_age_group || draft.opponent_club_id === ownClubId) {
      setError("Seleciona um clube adversário e o respetivo escalão."); return;
    }
    if ((draft.own_score === "") !== (draft.opponent_score === "")) {
      setError("Preenche os dois valores do resultado ou deixa ambos em branco."); return;
    }
    setSaving(true); setError(""); setNotice("");
    const ownHome = draft.own_team_location === "home";
    const payload = {
      competition_id:null, phase_id:null, group_id:null, round_number:1,
      match_type:"friendly", friendly_type:draft.friendly_type,
      opponent_club_id:draft.opponent_club_id, opponent_age_group:draft.opponent_age_group,
      home_participant_id:null, away_participant_id:null,
      home_is_own_team:ownHome, away_is_own_team:!ownHome,
      match_date:draft.match_date || null, kickoff_time:draft.kickoff_time || null,
      pavilion_id:draft.pavilion_id || null,
      home_score:draft.administrative_loser ? (draft.administrative_loser === "own" ? (ownHome ? 0 : 3) : (ownHome ? 3 : 0)) : draft.own_score === "" ? null : ownHome ? Number(draft.own_score) : Number(draft.opponent_score),
      away_score:draft.administrative_loser ? (draft.administrative_loser === "own" ? (ownHome ? 3 : 0) : (ownHome ? 0 : 3)) : draft.own_score === "" ? null : ownHome ? Number(draft.opponent_score) : Number(draft.own_score),
      administrative_loss_side:draft.administrative_loser ? (draft.administrative_loser === "own" ? (ownHome ? "home" : "away") : (ownHome ? "away" : "home")) : null,
      status:draft.administrative_loser || draft.own_score !== "" ? "completed" : "scheduled", notes:draft.notes.trim() || null
    };
    try {
      const {error:insertError} = await supabase.from("competition_matches").insert(payload);
      if (insertError) throw insertError;
      setFormOpen(false); setDraft(emptyDraft()); setNotice("Jogo amigável registado.");
      await load();
    } catch (saveError) {
      console.error("Erro ao registar amigável:",saveError);
      setError(saveError instanceof Error ? saveError.message : "Não foi possível registar o jogo amigável.");
    } finally { setSaving(false); }
  };

  const openSquad = async (match: Match) => {
    if (!canManage) return;
    setSquadMatch(match); setSquadLoading(true); setSquadError(""); setSquadNotice("");
    setSquadIds([]); setSquadStatuses(Object.fromEntries(players.filter(player=>player.status!=="arquivada").map(player=>[player.id,"not_called"]))); setSquadStatusExplicit({}); setKeeperReplacementId(""); setSquadNumbers({}); setSquadLeadership({}); setStartingByPeriod({1:[],2:[]}); setPositionsByPeriod({}); setSquadStaffIds([]);
    const [squadRes,lineupRes,settingsRes,staffSquadRes] = await Promise.all([
      supabase.from("match_squad").select("player_id,shirt_number,leadership_role,status").eq("match_id",match.id),
      supabase.from("match_lineups").select("player_id,period,position,is_starting").eq("match_id",match.id),
      supabase.from("match_squad_settings").select("emergency_goalkeeper_replacement_id").eq("match_id",match.id).maybeSingle(),
      supabase.from("match_staff_squad").select("staff_member_id").eq("match_id",match.id)
    ]);
    if (squadRes.error || lineupRes.error || settingsRes.error || staffSquadRes.error) {
      setSquadError("Não foi possível carregar a convocatória. Confirma se a migration das estatísticas ao vivo foi aplicada.");
      setSquadLoading(false); return;
    }
    const squad = (squadRes.data ?? []) as SquadRow[];
    const lineups = (lineupRes.data ?? []) as LineupRow[];
    const rosterIds = players.filter(player=>player.status!=="arquivada").map(player=>player.id);
    const statusMap: Record<string, "called_up" | "not_called" | "injured"> = Object.fromEntries(rosterIds.map(id=>[id,"not_called"]));
    for (const row of squad) if (rosterIds.includes(row.player_id)) statusMap[row.player_id] = row.status ?? "called_up";
    setSquadStatuses(statusMap);
    setSquadStatusExplicit(Object.fromEntries(squad.map(row=>[row.player_id,true])));
    setSquadIds(squad.filter(row=>row.status==="called_up" || !row.status).map(row=>row.player_id));
    setSquadNumbers(Object.fromEntries(squad.map((row) => [row.player_id,row.shirt_number == null ? "" : String(row.shirt_number)])));
    setSquadLeadership(Object.fromEntries(squad.map((row) => [row.player_id,row.leadership_role ?? ""])));
    setKeeperReplacementId(settingsRes.data?.emergency_goalkeeper_replacement_id ?? "");
    setSquadStaffIds((staffSquadRes.data ?? []).map(row => row.staff_member_id));
    setStartingByPeriod({
      1:lineups.filter((row) => row.period === 1 && row.is_starting).map((row) => row.player_id),
      2:lineups.filter((row) => row.period === 2 && row.is_starting).map((row) => row.player_id)
    });
    setPositionsByPeriod(Object.fromEntries(lineups.map((row) => [row.period + ":" + row.player_id,row.position])));
    setSquadLoading(false);
  };
  const saveSquad = async () => {
    if (!squadMatch || !canManage) return;
    const calledUpIds = players.filter(player=>player.status!=="arquivada" && squadStatuses[player.id]==="called_up").map(player=>player.id);
    if (calledUpIds.length < 5) { setSquadError("A convocatória tem de incluir pelo menos cinco jogadoras."); return; }
    const captainCount = calledUpIds.filter((id) => squadLeadership[id] === "captain").length;
    const viceCount = calledUpIds.filter((id) => squadLeadership[id] === "vice_captain").length;
    if (captainCount !== 1 || viceCount !== 1) { setSquadError("Define uma capitã e uma vice-capitã para o jogo."); return; }
    if (keeperReplacementId && !calledUpIds.includes(keeperReplacementId)) { setSquadError("A substituta da guarda-redes tem de estar convocada."); return; }
    setSquadSaving(true); setSquadError(""); setSquadNotice("");
    try {
      const rosterPlayers = players.filter(player=>player.status!=="arquivada");
      const squadPayload = rosterPlayers.filter(player=>squadStatusExplicit[player.id]).map((player) => ({
        match_id:squadMatch.id,player_id:player.id,
        status:squadStatuses[player.id] ?? "not_called",
        shirt_number:squadStatuses[player.id] === "called_up" && squadNumbers[player.id] !== "" ? Number(squadNumbers[player.id]) : null,
        leadership_role:squadStatuses[player.id] === "called_up" ? squadLeadership[player.id] || null : null
      }));
      const {error:clearSquadError} = await supabase.from("match_squad").delete().eq("match_id",squadMatch.id);
      if (clearSquadError) throw clearSquadError;
      const {error:upsertSquadError} = await supabase.from("match_squad").upsert(squadPayload,{onConflict:"match_id,player_id"});
      if (upsertSquadError) throw upsertSquadError;
      const calledUpFilter = "(" + calledUpIds.map((id) => '"' + id + '"').join(",") + ")";
      const {error:removeStaffError} = await supabase.from("match_staff_squad").delete().eq("match_id",squadMatch.id);
      if (removeStaffError) throw removeStaffError;
      if (squadStaffIds.length) {
        const {error:saveStaffError} = await supabase.from("match_staff_squad").insert(squadStaffIds.map(staff_member_id => ({match_id:squadMatch.id,staff_member_id})));
        if (saveStaffError) throw saveStaffError;
      }
      const {error:settingsError} = await supabase.from("match_squad_settings").upsert({match_id:squadMatch.id,emergency_goalkeeper_replacement_id:keeperReplacementId || null},{onConflict:"match_id"});
      if (settingsError) throw settingsError;
      for (const period of [1,2] as const) {
        const {error:removeLineupError} = await supabase.from("match_lineups").delete().eq("match_id",squadMatch.id).eq("period",period).not("player_id","in",calledUpFilter);
        if (removeLineupError) throw removeLineupError;
      }
      setSquadNotice("Convocatória guardada com sucesso.");
    } catch (saveError) {
      setSquadError(saveError instanceof Error ? saveError.message : "Não foi possível guardar a convocatória.");
    } finally { setSquadSaving(false); }
  };



  const openEvaluation = async (match: Match) => {
    if (!canManage || match.status !== "completed") return;
    setEvaluationMatch(match); setEvaluationPlayerId(""); setEvaluationDraft({}); setEvaluationError(""); setEvaluationNotice("");
    const [evaluationRes, lineupRes, substitutionRes, squadRes] = await Promise.all([
      supabase.from("match_player_evaluations").select("id,match_id,player_id,criterion,score").eq("match_id",match.id),
      supabase.from("match_lineups").select("player_id,is_starting").eq("match_id",match.id),
      supabase.from("match_substitutions").select("player_in_id").eq("match_id",match.id),
      supabase.from("match_squad").select("player_id,status").eq("match_id",match.id)
    ]);
    if (evaluationRes.error) { setEvaluationError("Não foi possível carregar as avaliações. Confirma se a migration das avaliações individuais foi aplicada."); return; }
    if (lineupRes.error || substitutionRes.error || squadRes.error) {
      setEvaluationError("Não foi possível identificar as jogadoras que participaram no jogo. Confirma se a migration das estatísticas ao vivo foi aplicada e se o alinhamento e as substituições estão registados.");
      return;
    }
    const calledUp = new Set((squadRes.data ?? []).filter((entry) => entry.status === "called_up").map((entry) => entry.player_id));
    const appeared = new Set<string>();
    for (const entry of lineupRes.data ?? []) if (entry.is_starting) appeared.add(entry.player_id);
    for (const entry of substitutionRes.data ?? []) appeared.add(entry.player_in_id);
    const eligible = [...appeared].filter((playerId) => calledUp.has(playerId));
    setEvaluationRows((evaluationRes.data ?? []) as PlayerEvaluation[]);
    setEvaluationEligiblePlayerIds(eligible);
  };
  const chooseEvaluationPlayer = (playerId: string) => {
    setEvaluationPlayerId(playerId);
    const values = Object.fromEntries(evaluationRows.filter((row) => row.player_id === playerId).map((row) => [row.criterion,String(row.score)]));
    setEvaluationDraft(values); setEvaluationError(""); setEvaluationNotice("");
  };
  const savePlayerEvaluation = async () => {
    if (!evaluationMatch || !evaluationPlayerId || evaluationMatch.status !== "completed" || !canManage) return;
    const incomplete = EVALUATION_CRITERIA.filter((criterion) => evaluationDraft[criterion] === undefined || evaluationDraft[criterion] === "" || !Number.isInteger(Number(evaluationDraft[criterion])) || Number(evaluationDraft[criterion]) < 0 || Number(evaluationDraft[criterion]) > 10);
    if (incomplete.length) { setEvaluationError("Classifica os seis critérios antes de guardar a avaliação."); return; }
    setEvaluationSaving("all"); setEvaluationError(""); setEvaluationNotice("");
    const { data: authData } = await supabase.auth.getUser();
    const payload = EVALUATION_CRITERIA.map((criterion) => ({
      match_id:evaluationMatch.id, player_id:evaluationPlayerId, criterion,
      score:Number(evaluationDraft[criterion]), created_by:authData.user?.id
    }));
    const { data, error: saveError } = await supabase.from("match_player_evaluations").upsert(payload,{onConflict:"match_id,player_id,criterion"}).select("id,match_id,player_id,criterion,score");
    if (saveError) setEvaluationError(saveError.message);
    else {
      setEvaluationRows((current) => [...current.filter((row) => row.player_id !== evaluationPlayerId), ...((data ?? []) as PlayerEvaluation[])]);
      setEvaluationNotice("Avaliação guardada com sucesso.");
    }
    setEvaluationSaving(null);
  };

  const formatDate = (date:string|null) => date ? new Date(date+"T12:00:00").toLocaleDateString("pt-PT",{weekday:"short",day:"2-digit",month:"long",year:"numeric"}) : "Data por definir";

  const changeDetailTab = async (tab:typeof detailTab) => {
    setDetailTab(tab);
    if (!selectedMatch) return;
    if (tab === "squad" || tab === "live") await openSquad(selectedMatch);
    if (tab === "evaluation" && selectedMatch.status === "completed") await openEvaluation(selectedMatch);
  };
  const saveMatchSummaryField = async (field:"match_date"|"kickoff_time"|"pavilion_id"|"status"|"score",value:string) => {
    if(!selectedMatch||!canManage)return;
    let payload:Record<string,string|number|null>={};
    if(field==="score"){
      const [home,away]=value.split(":");
      if((home==="")!==(away===""))throw new Error("Preenche os dois valores do resultado ou deixa ambos em branco.");
      if([home,away].some(v=>v!==""&&(!/^\\d+$/.test(v)||Number(v)<0)))throw new Error("O resultado só pode conter números inteiros iguais ou superiores a zero.");
      payload={home_score:home===""?null:Number(home),away_score:away===""?null:Number(away)};
    }else payload={[field]:value||null};
    const {error:updateError}=await supabase.from("competition_matches").update(payload).eq("id",selectedMatch.id);
    if(updateError)throw updateError;
    const updated={...selectedMatch,...payload} as Match;
    setSelectedMatch(updated);
    setMatches(current=>current.map(item=>item.id===updated.id?updated:item));
  };
  if (selectedMatch && detailTab === "live") {
    return <MatchLiveCenter
      match={selectedMatch}
      homeName={sideLabel(selectedMatch,"home")}
      awayName={sideLabel(selectedMatch,"away")}
      players={players.filter(player=>player.status!=="arquivada").map(player=>({id:player.id,name:player.name}))}
      calledUpIds={squadIds}
      canManage={canManage}
      onBack={()=>setDetailTab("summary")}
      onMatchReset={()=>{setSelectedMatch(current=>current?{...current,home_score:null,away_score:null,status:"scheduled",administrative_loss_side:null}:current);setMatches(current=>current.map(item=>item.id===selectedMatch.id?{...item,home_score:null,away_score:null,status:"scheduled",administrative_loss_side:null}:item));setSquadIds([]);setSquadStaffIds([]);setSquadStatuses(Object.fromEntries(players.filter(player=>player.status!=="arquivada").map(player=>[player.id,"not_called"])));setSquadStatusExplicit({});setSquadNumbers({});setSquadLeadership({});setKeeperReplacementId("");setStartingByPeriod({1:[],2:[]});setPositionsByPeriod({});}}
    />;
  }
  if (selectedMatch) {
    const home = sideLabel(selectedMatch,"home");
    const away = sideLabel(selectedMatch,"away");
    const pavilion = pavilions.find((item) => item.id === selectedMatch.pavilion_id);
    const competition = selectedMatch.competition_id ? competitionById.get(selectedMatch.competition_id) : null;
    return <div className="content match-management match-detail-page">
      <button type="button" className="secondary-button match-detail-back" onClick={() => {setSelectedMatch(null);setSquadMatch(null);setEvaluationMatch(null);}}>← Voltar à lista de jogos</button>
      <header className="match-detail-header"><div><span className="eyebrow">FICHA INDIVIDUAL DO JOGO · {selectedMatch.match_type === "friendly" ? "AMIGÁVEL" : "OFICIAL"}</span><h2>{home} – {away}</h2><p>{formatDate(selectedMatch.match_date)}{selectedMatch.kickoff_time ? " · " + selectedMatch.kickoff_time.slice(0,5) : ""} · {pavilion?.name ?? "Pavilhão por definir"}</p>{competition && <p>{competition.name} · {competition.season_label}</p>}</div><div className="match-detail-score"><strong>{selectedMatch.home_score === null || selectedMatch.away_score === null ? "VS" : selectedMatch.home_score + " – " + selectedMatch.away_score}</strong><span>{STATUS_LABELS[selectedMatch.status] ?? selectedMatch.status}</span></div></header>
      <nav className="match-detail-tabs" aria-label="Secções da ficha do jogo">{([["summary","Resumo"],["squad","Convocatória"],["live","Jogo ao vivo"],["stats","Estatísticas"],["evaluation","Avaliação pós-jogo"]] as const).map(([tab,label]) => <button key={tab} type="button" className={detailTab===tab?"is-active":""} onClick={() => void changeDetailTab(tab)}>{label}</button>)}</nav>
      {detailTab === "summary" && <section className="match-detail-panel"><h3>Resumo do encontro</h3><div className="match-detail-facts match-summary-facts"><MatchSummaryEditableField label="Tipo" value={selectedMatch.match_type} displayValue={selectedMatch.match_type==="friendly"?"Amigável":"Oficial"} canEdit={false} onSave={async()=>{}}/><MatchSummaryEditableField label="Data" value={selectedMatch.match_date??""} displayValue={formatDate(selectedMatch.match_date)} canEdit={canManage} type="date" onSave={value=>saveMatchSummaryField("match_date",value)}/><MatchSummaryEditableField label="Hora" value={selectedMatch.kickoff_time?.slice(0,5)??""} displayValue={selectedMatch.kickoff_time?.slice(0,5)??"Por definir"} canEdit={canManage} type="time" onSave={value=>saveMatchSummaryField("kickoff_time",value)}/><MatchSummaryEditableField label="Pavilhão" value={selectedMatch.pavilion_id??""} displayValue={pavilion?.name??"Por definir"} canEdit={canManage} type="select" options={[{value:"",label:"Por definir"},...pavilions.map(item=>({value:item.id,label:item.name+(item.city?" · "+item.city:"")}))]} onSave={value=>saveMatchSummaryField("pavilion_id",value)}/><MatchSummaryEditableField label="Estado" value={selectedMatch.status} displayValue={STATUS_LABELS[selectedMatch.status]??selectedMatch.status} canEdit={canManage} type="select" options={Object.entries(STATUS_LABELS).map(([value,label])=>({value,label}))} onSave={value=>saveMatchSummaryField("status",value)}/><MatchSummaryEditableField label="Resultado" value={`${selectedMatch.home_score??""}:${selectedMatch.away_score??""}`} displayValue={selectedMatch.home_score===null||selectedMatch.away_score===null?"Por registar":selectedMatch.home_score+" – "+selectedMatch.away_score} canEdit={canManage} type="score" onSave={value=>saveMatchSummaryField("score",value)}/></div>{selectedMatch.notes && <div className="match-detail-notes"><h4>Notas</h4><p>{selectedMatch.notes}</p></div>}<div className="match-detail-shortcuts"><button className="primary-button" onClick={() => void changeDetailTab("squad")}>Preparar convocatória</button><button className="secondary-button" onClick={() => void changeDetailTab("live")}>Abrir jogo ao vivo</button></div></section>}
      {detailTab === "squad" && <section className="match-detail-panel match-squad-workspace">
        <div className="match-squad-hero">
          <div><span className="eyebrow">PREPARAÇÃO DO ENCONTRO</span><h3>Convocatória</h3><p>Adiciona as atletas chamadas para este jogo. Os cinco iniciais serão definidos no ecrã Jogo ao vivo.</p></div>
          <div className="match-squad-total"><strong>{players.filter(player=>player.status!=="arquivada"&&squadStatuses[player.id]==="called_up").length}</strong><span>convocadas</span></div>
        </div>
        <div className="match-squad-progress"><div><span>Convocatória</span><strong>{players.filter(player=>player.status!=="arquivada"&&squadStatuses[player.id]==="called_up").length} convocadas</strong></div><div className="match-squad-progress-track"><i style={{width:Math.min(100,squadIds.length/5*100)+"%"}}/></div></div>
        {squadLoading ? <p className="empty-state">A carregar convocatória…</p> : <>
          <section className="match-squad-section">
            <div className="match-squad-section-heading"><div><h4>Plantel</h4><p>Marca uma única situação para cada atleta.</p></div><span>{players.filter(player=>player.status!=="arquivada").length} atletas</span></div>
            <div className="match-squad-table" role="table" aria-label="Estado das atletas para o jogo">
              <div className="match-squad-table-head" role="row"><span role="columnheader">Atleta</span><span role="columnheader">Convocação para este jogo</span></div>
              {players.filter(player=>player.status!=="arquivada").map(player=><div className="match-squad-table-row" role="row" key={player.id}>
                <div className="match-squad-status-player" role="cell">{playerPhotoUrls[player.id] ? <img className="match-squad-pick-avatar match-squad-pick-photo" src={playerPhotoUrls[player.id]} alt={`Fotografia de ${player.name}`} /> : <span className="match-squad-pick-avatar match-squad-pick-placeholder" aria-label="Sem fotografia"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.7-3.5 3.2-5.3 7-5.3s6.3 1.8 7 5.3"/></svg></span>}<strong>{player.name}</strong></div>
                <div className="match-squad-status-options" role="radiogroup" aria-label={"Situação de "+player.name}>
                  {([{value:"called_up",label:"Convocada",symbol:"✓"},{value:"not_called",label:"Não convocada",symbol:"–"},{value:"injured",label:"Lesionada",symbol:"+"}] as const).map(option=><label className={"match-squad-status-option status-"+option.value+(squadStatusExplicit[player.id]&&squadStatuses[player.id]===option.value?" is-active":"")} key={option.value}><input type="radio" name={"squad-status-"+player.id} value={option.value} checked={(squadStatuses[player.id]??"not_called")===option.value} disabled={!canManage} onChange={()=>{
                    setSquadStatuses(current=>({...current,[player.id]:option.value}));
                    setSquadStatusExplicit(current=>({...current,[player.id]:true}));
                    setSquadIds(current=>option.value==="called_up"?(current.includes(player.id)?current:[...current,player.id]):current.filter(id=>id!==player.id));
                    if(option.value!=="called_up"){
                      setSquadLeadership(current=>({...current,[player.id]:""}));
                      setKeeperReplacementId(current=>current===player.id?"":current);
                      setStartingByPeriod(current=>({1:current[1].filter(id=>id!==player.id),2:current[2].filter(id=>id!==player.id)}));
                    }
                  }}/><span className="match-squad-status-symbol" aria-hidden="true">{option.symbol}</span><span>{option.label}</span></label>)}
                </div>
              </div>)}
              {players.filter(player=>player.status!=="arquivada").length===0&&<p className="match-squad-empty">Ainda não existem atletas no plantel.</p>}
            </div>
          </section>
          <section className="match-squad-section">
            <div className="match-squad-section-heading"><div><h4>Responsabilidades do jogo</h4><p>Escolhe as responsáveis entre as jogadoras convocadas.</p></div></div>
            <div className="match-squad-roles">
              <label className="match-squad-role-card match-squad-role-captain">
                <span className="match-squad-role-icon" aria-hidden="true">C</span>
                <span className="match-squad-role-copy"><strong>Capitã</strong><small>Lidera a equipa em campo</small></span>
                <select aria-label="Selecionar capitã" disabled={!canManage} value={Object.keys(squadLeadership).find(id=>squadLeadership[id]==="captain")??""} onChange={event=>setSquadLeadership(current=>{const next={...current};for(const id of Object.keys(next))if(next[id]==="captain")next[id]="";if(event.target.value)next[event.target.value]="captain";return next;})}><option value="">Escolher atleta</option>{players.filter(player=>squadStatuses[player.id]==="called_up").map(player=><option key={player.id} value={player.id}>{player.name}</option>)}</select>
              </label>
              <label className="match-squad-role-card match-squad-role-vice">
                <span className="match-squad-role-icon" aria-hidden="true">VC</span>
                <span className="match-squad-role-copy"><strong>Vice-capitã</strong><small>Substitui a capitã quando necessário</small></span>
                <select aria-label="Selecionar vice-capitã" disabled={!canManage} value={Object.keys(squadLeadership).find(id=>squadLeadership[id]==="vice_captain")??""} onChange={event=>setSquadLeadership(current=>{const next={...current};for(const id of Object.keys(next))if(next[id]==="vice_captain")next[id]="";if(event.target.value)next[event.target.value]="vice_captain";return next;})}><option value="">Escolher atleta</option>{players.filter(player=>squadStatuses[player.id]==="called_up"&&squadLeadership[player.id]!=="captain").map(player=><option key={player.id} value={player.id}>{player.name}</option>)}</select>
              </label>
              <label className="match-squad-role-card match-squad-role-keeper">
                <span className="match-squad-role-icon" aria-hidden="true">GR</span>
                <span className="match-squad-role-copy"><strong>Substituta da GR</strong><small>Jogadora de campo que pode assumir a baliza</small></span>
                <select aria-label="Selecionar substituta da guarda-redes" disabled={!canManage} value={keeperReplacementId} onChange={event=>setKeeperReplacementId(event.target.value)}><option value="">Escolher atleta</option>{players.filter(player=>squadStatuses[player.id]==="called_up").map(player=><option key={player.id} value={player.id}>{player.name}</option>)}</select>
              </label>
            </div>
          </section>
          <section className="match-squad-section match-squad-staff-section">
            <div className="match-squad-section-heading"><div><h4>Staff que acompanha a equipa</h4><p>Seleciona os elementos do Staff presentes neste encontro.</p></div><span>{squadStaffIds.length} selecionados</span></div>
            {staffMembers.length===0 ? <p className="match-squad-empty">Não existem elementos do Staff com estado Ativo.</p> : <div className="match-squad-staff-list">
              {staffMembers.map(member=><label className={"match-squad-staff-option"+(squadStaffIds.includes(member.id)?" is-selected":"")} key={member.id}>
                <input type="checkbox" checked={squadStaffIds.includes(member.id)} disabled={!canManage} onChange={event=>setSquadStaffIds(current=>event.target.checked?[...current,member.id]:current.filter(id=>id!==member.id))}/>
                <span className="match-squad-staff-check" aria-hidden="true">{squadStaffIds.includes(member.id)?"✓":""}</span>
                <span className="match-squad-staff-person"><strong>{member.name}</strong><small>{(member.staff_member_roles??[]).map(role=>role.role_name).join(" · ")||"Elemento do Staff"}</small></span>
              </label>)}
            </div>}
          </section>
        </>}
        {squadError&&<p className="form-error" role="alert">{squadError}</p>}{squadNotice&&<p className="club-notice" role="status">{squadNotice}</p>}
        <div className="match-squad-footer"><div><strong>{players.filter(player=>player.status!=="arquivada"&&squadStatuses[player.id]==="called_up").length} convocadas</strong><span>Os cinco iniciais são escolhidos no Jogo ao vivo.</span></div>{canManage&&<button className="primary-button" onClick={()=>void saveSquad()} disabled={squadSaving||squadLoading}>{squadSaving?"A guardar…":"Guardar convocatória"}</button>}</div>
      </section>}
      {detailTab === "live" && <section className="match-detail-panel"><h3>Jogo ao vivo</h3><p>Abre o ecrã dedicado ao jogo ao vivo.</p></section>}
      {detailTab === "stats" && <section className="match-detail-panel"><h3>Estatísticas do encontro</h3><p>Estatísticas coletivas e individuais da nossa equipa. Não serão recolhidas estatísticas detalhadas do adversário.</p><div className="match-detail-coming">As estatísticas serão alimentadas pelos acontecimentos registados no centro de jogo.</div></section>}
      {detailTab === "evaluation" && <section className="match-detail-panel"><h3>Avaliação individual pós-jogo</h3>{selectedMatch.status!=="completed"?<p>A avaliação fica disponível depois de o jogo passar ao estado Concluído.</p>:<><label className="match-evaluation-player"><span>Jogadora convocada que entrou em campo</span><select value={evaluationPlayerId} onChange={event=>chooseEvaluationPlayer(event.target.value)}><option value="">Selecionar jogadora</option>{players.filter(player=>evaluationEligiblePlayerIds.includes(player.id)&&player.status!=="arquivada").map(player=><option key={player.id} value={player.id}>{player.name}</option>)}</select></label>{!evaluationPlayerId&&evaluationEligiblePlayerIds.length===0&&!evaluationError&&<p className="empty-state">Ainda não há jogadoras convocadas que tenham entrado em campo neste jogo.</p>}{evaluationPlayerId&&<><div className="match-evaluation-criteria">{EVALUATION_CRITERIA.map((criterion,index)=>{const value=evaluationDraft[criterion]??"";return <section className="match-evaluation-criterion" key={criterion}><div className="match-evaluation-criterion-heading"><span>{String(index+1).padStart(2,"0")}</span><div><strong>{criterion}</strong></div></div><div className="match-evaluation-score-options">{Array.from({length:11},(_,score)=><button key={score} type="button" className={value===String(score)?"is-selected":""} onClick={()=>setEvaluationDraft(current=>({...current,[criterion]:String(score)}))} disabled={!canManage||!!evaluationSaving}>{score}</button>)}</div></section>})}</div><button className="primary-button" onClick={()=>void savePlayerEvaluation()} disabled={!canManage||!!evaluationSaving||EVALUATION_CRITERIA.some(criterion=>evaluationDraft[criterion]===undefined||evaluationDraft[criterion]==="")}>{evaluationSaving?"A guardar…":"Guardar avaliação completa"}</button></>}</>}{evaluationError&&<p className="form-error" role="alert">{evaluationError}</p>}{evaluationNotice&&<p className="club-notice" role="status">{evaluationNotice}</p>}</section>}
    </div>;
  }

  return <div className="content match-management">
    <div className="staff-heading">
      <div><span className="eyebrow">MÓDULO 5 · JOGOS</span><h2>Jogos</h2><p>Todos os encontros da equipa, com separação clara entre jogos oficiais e amigáveis.</p></div>
      <div className="staff-heading-actions">
        {canManage && <button type="button" className="primary-button" onClick={() => {setDraft(emptyDraft());setError("");setFormOpen(true);}}>+ Registar amigável</button>}
        <button type="button" className="secondary-button" onClick={() => void load()} disabled={loading}>↻ Atualizar</button>
      </div>
    </div>
    <section className="staff-stats match-management-stats" aria-label="Resumo de jogos">
      <article><span>Total de jogos</span><strong>{matches.length}</strong></article>
      <article><span>Oficiais</span><strong>{officialCount}</strong></article>
      <article><span>Amigáveis</span><strong>{friendlyCount}</strong></article>
    </section>
    <section className="match-management-toolbar" aria-label="Filtros de jogos">
      <div className="match-management-filters">
        {([["all","Todos"],["official","Oficiais"],["friendly","Amigáveis"]] as const).map(([value,label]) => <button key={value} type="button" className={filter === value ? "is-active" : ""} onClick={() => setFilter(value)}>{label}</button>)}
      </div>
      <span>{visibleMatches.length} jogo(s)</span>
    </section>
    {notice && <p className="club-notice" role="status">{notice}</p>}
    {error && !formOpen && <p className="form-error" role="alert">{error}</p>}
    {loading ? <div className="empty-state"><strong>A carregar jogos…</strong></div>
      : error && matches.length === 0 ? <div className="empty-state"><strong>{error}</strong><button type="button" className="secondary-button" onClick={() => void load()}>Tentar novamente</button></div>
      : visibleMatches.length === 0 ? <div className="empty-state"><strong>{filter === "friendly" ? "Ainda não existem jogos amigáveis." : filter === "official" ? "Ainda não existem jogos oficiais." : "Ainda não existem jogos registados."}</strong><span>{filter === "friendly" && canManage ? "Regista um amigável para o incluir nesta lista." : "Os jogos oficiais aparecem aqui quando forem adicionados ao calendário das competições."}</span></div>
      : <div className="match-management-list">
        {visibleMatches.map((match) => {
          const home = sideLabel(match,"home"); const away = sideLabel(match,"away");
          const homeClub = clubById.get(sideClubId(match,"home"));
          const awayClub = clubById.get(sideClubId(match,"away"));
          const competition = match.competition_id ? competitionById.get(match.competition_id) : null;
          const opponent = match.match_type === "friendly" ? clubById.get(match.opponent_club_id ?? "") : null;
          const pavilion = pavilions.find((item) => item.id === match.pavilion_id);
          const friendlyLabel = FRIENDLY_TYPES.find(([value]) => value === match.friendly_type)?.[1];
          const homeLogo = match.home_is_own_team && ownClubLogoUrl ? ownClubLogoUrl : homeClub?.id ? clubLogoUrls[homeClub.id] : "";
          const awayLogo = match.away_is_own_team && ownClubLogoUrl ? ownClubLogoUrl : awayClub?.id ? clubLogoUrls[awayClub.id] : "";
          const scoreAvailable = match.home_score !== null && match.away_score !== null;
          return <article className="match-management-card" key={match.id}>
            <div className="match-management-card-meta">
              <span className={match.match_type === "friendly" ? "match-kind match-kind-friendly" : "match-kind"}>{match.match_type === "friendly" ? "Amigável" : "Oficial"}</span>
              {friendlyLabel && <span className="match-management-card-type">{friendlyLabel}</span>}
              {match.administrative_loss_side && <span className="competition-administrative-loss-badge">Derrota administrativa</span>}
              {competition && <span className="match-management-card-competition">{competition.name} · {competition.season_label}</span>}
              <span className={"match-card-status status-" + match.status}><i aria-hidden="true"/>{STATUS_LABELS[match.status] ?? match.status}</span>

            </div>
            <div className="match-management-card-score">
              <div className="match-management-team">
                <span className="match-management-team-crest">{homeLogo ? <img src={homeLogo} alt={home + " — logótipo"} loading="lazy"/> : <b>{home.slice(0,2).toLocaleUpperCase("pt-PT")}</b>}</span>
                <strong>{home}</strong>
                {match.match_type === "friendly" && !match.home_is_own_team && <small>{opponent?.city || ""} · {match.opponent_age_group}</small>}
              </div>
              <div className="match-management-score-block">
                <b>{scoreAvailable ? match.home_score + " – " + match.away_score : "VS"}</b>
                <small>{scoreAvailable ? "RESULTADO" : "PRÓXIMO JOGO"}</small>
              </div>
              <div className="match-management-team">
                <span className="match-management-team-crest">{awayLogo ? <img src={awayLogo} alt={away + " — logótipo"} loading="lazy"/> : <b>{away.slice(0,2).toLocaleUpperCase("pt-PT")}</b>}</span>
                <strong>{away}</strong>
                {match.match_type === "friendly" && !match.away_is_own_team && <small>{opponent?.city || ""} · {match.opponent_age_group}</small>}
              </div>
            </div>
            <div className="match-management-card-footer">
              <span><i aria-hidden="true">◷</i>{formatDate(match.match_date)}{match.kickoff_time ? " · " + match.kickoff_time.slice(0,5) : ""}</span>
              <span><i aria-hidden="true">⌖</i>{pavilion ? pavilion.name + (pavilion.city ? " · " + pavilion.city : "") : "Pavilhão por definir"}</span>
              <button type="button" className="primary-button match-open-detail" onClick={() => {setSelectedMatch(match);setDetailTab("summary");}}>Abrir ficha do jogo <span aria-hidden="true">→</span></button>
            </div>
          </article>;
        })}
      </div>}
    {squadMatch && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {if(event.target===event.currentTarget&&!squadSaving)setSquadMatch(null);}}>
      <section className="staff-modal roster-modal match-squad-modal" role="dialog" aria-modal="true" aria-labelledby="match-squad-title">
        <div className="modal-heading"><div><span className="eyebrow">JOGOS · PREPARAÇÃO</span><h2 id="match-squad-title">Convocatória</h2><p>{formatDate(squadMatch.match_date)} · {sideLabel(squadMatch,"home")} – {sideLabel(squadMatch,"away")}</p></div><button type="button" className="icon-button" onClick={() => setSquadMatch(null)} disabled={squadSaving} aria-label="Fechar">×</button></div>
        <div className="match-squad-content">
          {squadLoading ? <p className="empty-state">A carregar convocatória…</p> : <>
            <section className="match-squad-section"><div className="match-squad-section-heading"><h3>Jogadoras convocadas</h3><span>{squadIds.length} selecionadas</span></div>
              <div className="match-squad-player-list">{players.filter((player) => player.status !== "arquivada").map((player) => {
                const selected=squadIds.includes(player.id);
                return <div className={"match-squad-player-row" + (selected ? " is-selected" : "")} key={player.id}>
                  <label><input type="checkbox" checked={selected} onChange={(event) => setSquadIds((current) => event.target.checked ? [...current,player.id] : current.filter((id) => id !== player.id))}/><span>{player.name}</span></label>
                  {selected && <><label className="match-squad-number"><span>N.º</span><input type="number" min="1" max="99" value={squadNumbers[player.id] ?? ""} onChange={(event) => setSquadNumbers((current) => ({...current,[player.id]:event.target.value}))} aria-label={"Número de camisola de " + player.name}/></label><label className="match-squad-leadership"><span>Função</span><select value={squadLeadership[player.id] ?? ""} onChange={(event) => setSquadLeadership((current) => ({...current,[player.id]:event.target.value as "captain"|"vice_captain"|""}))}><option value="">—</option><option value="captain">Capitã</option><option value="vice_captain">Vice-capitã</option></select></label></>}
                </div>;
              })}</div>
            </section>
            {([1,2] as const).map((period) => <section className="match-squad-section" key={period}>
              <div className="match-squad-section-heading"><h3>{period === 1 ? "Cinco inicial · 1.ª parte" : "Cinco inicial · 2.ª parte"}</h3><span>{startingByPeriod[period].length}/5</span></div>
              <div className="match-squad-starters">{squadIds.map((id) => {
                const player=players.find((item) => item.id === id); if(!player) return null;
                const selected=startingByPeriod[period].includes(id);
                return <div className="match-squad-starter-row" key={id}><label><input type="checkbox" checked={selected} onChange={(event) => setStartingByPeriod((current) => ({...current,[period]:event.target.checked ? current[period].length < 5 ? [...current[period],id] : current[period] : current[period].filter((value) => value !== id)}))}/><span>{player.name}</span></label>{selected && <select value={positionsByPeriod[period + ":" + id] ?? ""} onChange={(event) => setPositionsByPeriod((current) => ({...current,[period + ":" + id]:event.target.value}))} aria-label={"Posição de " + player.name}><option value="">Posição</option>{["GR","Fixo","Ala","Pivot","Universal"].map((position) => <option key={position} value={position}>{position === "GR" ? "Guarda-Redes" : position}</option>)}</select>}</div>;
              })}</div>
            </section>)}
          </>}
          {squadError && <p className="form-error" role="alert">{squadError}</p>}
          {squadNotice && <p className="club-notice" role="status">{squadNotice}</p>}
        </div>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setSquadMatch(null)} disabled={squadSaving}>Fechar</button><button type="button" className="primary-button" onClick={() => void saveSquad()} disabled={squadSaving || squadLoading}>{squadSaving ? "A guardar…" : "Guardar convocatória"}</button></div>
      </section>
    </div>}
    {evaluationMatch && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {if(event.target===event.currentTarget&&!evaluationSaving)setEvaluationMatch(null);}}>
      <section className="staff-modal roster-modal match-evaluation-modal" role="dialog" aria-modal="true" aria-labelledby="match-evaluation-title">
        <div className="modal-heading"><div><span className="eyebrow">JOGOS · AVALIAÇÃO PÓS-JOGO</span><h2 id="match-evaluation-title">Avaliação individual</h2><p>{formatDate(evaluationMatch.match_date)} · {sideLabel(evaluationMatch,"home")} – {sideLabel(evaluationMatch,"away")}</p></div><button type="button" className="icon-button" onClick={() => setEvaluationMatch(null)} disabled={!!evaluationSaving} aria-label="Fechar">×</button></div>
        <div className="match-evaluation-content">
          <label className="match-evaluation-player"><span>Jogadora</span><select value={evaluationPlayerId} onChange={(event) => chooseEvaluationPlayer(event.target.value)}><option value="">Selecionar jogadora</option>{players.filter((player) => evaluationEligiblePlayerIds.includes(player.id) && player.status !== "arquivada").map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label>
          {!evaluationPlayerId && evaluationEligiblePlayerIds.length === 0 && !evaluationError && <p className="empty-state">Ainda não há jogadoras convocadas que tenham entrado em campo neste jogo.</p>}
          {evaluationPlayerId && <>
            <div className="match-evaluation-intro"><div><strong>Classificação da prestação</strong><span>Seleciona uma nota de 0 a 10 em cada critério. Podes rever qualquer valor antes de guardar.</span></div><div className="match-evaluation-progress">{EVALUATION_CRITERIA.filter((criterion) => evaluationDraft[criterion] !== undefined && evaluationDraft[criterion] !== "").length}<small>/ 6</small></div></div>
            <div className="match-evaluation-criteria">{EVALUATION_CRITERIA.map((criterion,index) => { const saved = evaluationRows.find((row) => row.player_id === evaluationPlayerId && row.criterion === criterion); const value = evaluationDraft[criterion] ?? ""; return <section className="match-evaluation-criterion" key={criterion}><div className="match-evaluation-criterion-heading"><span>{String(index+1).padStart(2,"0")}</span><div><strong>{criterion}</strong><small>{saved ? "Já avaliado neste jogo" : "Ainda por avaliar"}</small></div>{value !== "" && <b className="match-evaluation-selected-score">{value}<small>/10</small></b>}</div><div className="match-evaluation-score-options" role="group" aria-label={criterion}>{Array.from({length:11},(_,score) => <button key={score} type="button" aria-pressed={value === String(score)} className={value === String(score) ? "is-selected" : ""} onClick={() => setEvaluationDraft((current) => ({...current,[criterion]:String(score)}))} disabled={!!evaluationSaving}>{score}</button>)}</div></section>; })}</div>
            <div className="match-evaluation-summary"><span>Média provisória</span><strong>{EVALUATION_CRITERIA.filter((criterion) => evaluationDraft[criterion] !== undefined && evaluationDraft[criterion] !== "").length ? (EVALUATION_CRITERIA.reduce((sum,criterion) => sum + (evaluationDraft[criterion] === undefined || evaluationDraft[criterion] === "" ? 0 : Number(evaluationDraft[criterion])),0) / EVALUATION_CRITERIA.filter((criterion) => evaluationDraft[criterion] !== undefined && evaluationDraft[criterion] !== "").length).toFixed(1).replace(".",",") + " / 10" : "—"}</strong><span>Critérios preenchidos</span><strong>{EVALUATION_CRITERIA.filter((criterion) => evaluationDraft[criterion] !== undefined && evaluationDraft[criterion] !== "").length} / 6</strong></div>
            <button type="button" className="primary-button match-evaluation-save-all" onClick={() => void savePlayerEvaluation()} disabled={!!evaluationSaving || EVALUATION_CRITERIA.some((criterion) => evaluationDraft[criterion] === undefined || evaluationDraft[criterion] === "")}>{evaluationSaving ? "A guardar avaliação…" : "Guardar avaliação completa"}</button>
          </>}
          {evaluationNotice && <p className="club-notice" role="status">{evaluationNotice}</p>}
          {evaluationError && <p className="form-error" role="alert">{evaluationError}</p>}
        </div>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setEvaluationMatch(null)} disabled={!!evaluationSaving}>Fechar</button></div>
      </section>
    </div>}
    {formOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {if(event.target===event.currentTarget&&!saving)setFormOpen(false);}}>
      <section className="staff-modal roster-modal match-friendly-modal" role="dialog" aria-modal="true" aria-labelledby="friendly-match-title">
        <div className="modal-heading"><div><span className="eyebrow">JOGOS · NOVO REGISTO</span><h2 id="friendly-match-title">Registar jogo amigável</h2><p>O amigável fica integrado na lista de Jogos e identificado como tal.</p></div><button type="button" className="icon-button" onClick={() => setFormOpen(false)} disabled={saving} aria-label="Fechar">×</button></div>
        <form className="match-friendly-form" onSubmit={(event) => void createFriendly(event)}>
          <section className="competition-match-form-section">
            <div className="competition-match-form-section-heading"><span>01</span><div><h3>Identificação</h3><p>Indica o tipo de amigável e a equipa adversária.</p></div></div>
            <div className="competition-form-grid">
              <label><span>Tipo de amigável</span><select value={draft.friendly_type} onChange={(event) => setDraft((current) => ({...current,friendly_type:event.target.value}))}>{FRIENDLY_TYPES.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label><span>Clube adversário</span><select required value={draft.opponent_club_id} onChange={(event) => setDraft((current) => ({...current,opponent_club_id:event.target.value,pavilion_id:""}))}><option value="">Selecionar clube</option>{clubs.filter((club) => club.id !== ownClubId).map((club) => <option key={club.id} value={club.id}>{club.short_name || club.name}{club.city ? " · " + club.city : ""}</option>)}</select></label>
              <label><span>Escalão adversário</span><select required value={draft.opponent_age_group} onChange={(event) => setDraft((current) => ({...current,opponent_age_group:event.target.value}))}>{AGE_GROUPS.map((age) => <option key={age} value={age}>{age}</option>)}</select></label>
            </div>
          </section>
          <section className="competition-match-form-section">
            <div className="competition-match-form-section-heading"><span>02</span><div><h3>Casa ou fora</h3><p>Define a orientação do encontro.</p></div></div>
            <div className="match-friendly-location-options">
              <label className={draft.own_team_location === "home" ? "is-selected" : ""}><input type="radio" name="own-team-location" value="home" checked={draft.own_team_location === "home"} onChange={() => setDraft((current) => ({...current,own_team_location:"home"}))}/><strong>Em casa</strong><span>A nossa equipa joga como visitada.</span></label>
              <label className={draft.own_team_location === "away" ? "is-selected" : ""}><input type="radio" name="own-team-location" value="away" checked={draft.own_team_location === "away"} onChange={() => setDraft((current) => ({...current,own_team_location:"away"}))}/><strong>Fora</strong><span>A nossa equipa joga como visitante.</span></label>
            </div>
          </section>
          <section className="competition-match-form-section">
            <div className="competition-match-form-section-heading"><span>03</span><div><h3>Data e pavilhão</h3><p>O pavilhão é limitado aos recintos associados aos clubes em confronto.</p></div></div>
            <div className="competition-form-grid match-friendly-datetime-grid">
              <label><span>Data</span><input type="date" value={draft.match_date} onChange={(event) => setDraft((current) => ({...current,match_date:event.target.value}))}/></label>
              <label><span>Hora</span><input type="time" value={draft.kickoff_time} onChange={(event) => setDraft((current) => ({...current,kickoff_time:event.target.value}))}/></label>
              <label className="competition-match-venue-field"><span>Pavilhão</span><select value={draft.pavilion_id} onChange={(event) => setDraft((current) => ({...current,pavilion_id:event.target.value}))}><option value="">Por definir</option>{availablePavilions.map((pavilion) => <option key={pavilion.id} value={pavilion.id}>{pavilion.name}{pavilion.city ? " · " + pavilion.city : ""}</option>)}</select></label>
            </div>
          </section>
          <section className="competition-match-form-section">
            <div className="competition-match-form-section-heading"><span>04</span><div><h3>Resultado</h3><p>Opcional. Preenche os dois valores apenas quando o jogo terminar.</p></div></div>
            <label className="competition-administrative-loss-field"><span>Decisão administrativa</span><select value={draft.administrative_loser} onChange={(event) => { const loser = event.target.value as "" | "own" | "opponent"; setDraft((current) => ({...current,administrative_loser:loser,own_score:loser ? (loser === "own" ? "0" : "3") : "",opponent_score:loser ? (loser === "opponent" ? "0" : "3") : ""})); }}><option value="">Resultado normal</option><option value="own">Derrota administrativa da nossa equipa</option><option value="opponent">Derrota administrativa do adversário</option></select>{draft.administrative_loser && <small>Resultado fixado automaticamente em 0–3 para a equipa penalizada.</small>}</label>
            <div className="competition-result-fields match-friendly-result-grid">
              <label><span>Golos da nossa equipa</span><input type="number" min="0" inputMode="numeric" value={draft.own_score} disabled={!!draft.administrative_loser} onChange={(event) => setDraft((current) => ({...current,own_score:event.target.value}))} placeholder="—"/></label>
              <span className="competition-result-separator">–</span>
              <label><span>Golos do adversário</span><input type="number" min="0" inputMode="numeric" value={draft.opponent_score} disabled={!!draft.administrative_loser} onChange={(event) => setDraft((current) => ({...current,opponent_score:event.target.value}))} placeholder="—"/></label>
            </div>
          </section>
          <label className="competition-match-notes"><span>Notas <small>Opcional</small></span><textarea rows={4} maxLength={1000} value={draft.notes} onChange={(event) => setDraft((current) => ({...current,notes:event.target.value}))} placeholder="Informação adicional sobre o encontro…"/></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="modal-actions competition-match-form-actions"><button type="button" className="secondary-button" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : "Registar amigável"}</button></div>
        </form>
      </section>
    </div>}
  </div>;
}
