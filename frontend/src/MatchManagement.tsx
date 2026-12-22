import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";
import { supabase } from "./lib/supabase";
import { recordAccessActivity } from "./lib/accessActivity";
import { MatchLiveCenter } from "./MatchLiveCenter";
import { MatchStatisticsPanel } from "./MatchStatisticsPanel";
import { recalculateMatchRatings } from "./recalculateMatchRatings";
import { downloadConvocationPdf, downloadClubPdf, type PdfSection } from "./lib/pdfExport";

type Club = { id: string; name: string; short_name: string | null; city: string | null; logo_path: string | null };
type Participant = { id: string; club_id: string; age_group: string | null };
type Competition = { id: string; name: string; season_label: string };
type Pavilion = { id: string; name: string; city: string | null; is_active: boolean };
type PavilionAssociation = { pavilion_id: string; club_id: string };
type Match = {
  id: string; competition_id: string | null; phase_id?: string | null; group_id?: string | null; round_number?: number | null; match_date: string | null; kickoff_time: string | null;
  pavilion_id: string | null; home_participant_id: string | null; away_participant_id: string | null;
  home_is_own_team: boolean; away_is_own_team: boolean; home_score: number | null; away_score: number | null;
  status: string; statistics_recorded: boolean; notes: string | null; match_type: "official" | "friendly"; friendly_type: string | null;
  opponent_club_id: string | null; opponent_age_group: string | null; administrative_loss_side: "home" | "away" | null; video_url?: string | null;
};
type Player = { id: string; profile_id: string | null; name: string; full_name: string; status: string; photo_path: string | null; positions: string[] | null; preferred_number: number | null };
type GameStaffMember = { id: string; profile_id: string | null; name: string; full_name: string; status: string; staff_member_roles: { role_name: string }[] | null };
type SquadRow = { player_id: string; shirt_number: number | null; leadership_role: "captain" | "vice_captain" | null; status: "called_up" | "not_called" | "injured" };
type LineupRow = { player_id: string; period: number; position: string; is_starting: boolean };
type Draft = {
  opponent_club_id: string; opponent_age_group: string; friendly_type: string; own_team_location: "home" | "away";
  match_date: string; kickoff_time: string; pavilion_id: string; own_score: string; opponent_score: string; administrative_loser: "" | "own" | "opponent";
};
const AGE_GROUPS = ["Seniores", "Juniores", "Juvenis", "Iniciados", "Infantis", "Benjamins", "Traquinas", "Petizes"];
const FRIENDLY_TYPES = [["preparation","Preparação"],["presentation","Apresentação"],["tournament","Torneio"],["commemorative","Comemorativo"],["other","Outro"]] as const;
const staffRoleRank=(member:GameStaffMember)=>{const roles=(member.staff_member_roles??[]).map(item=>item.role_name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-PT"));const rank=[["treinador principal"],["treinador adjunto"],["treinador de gr","treinador de guarda-redes"],["estagiario"],["presidente"],["diretor"]];const found=rank.findIndex(group=>roles.some(role=>group.some(label=>role.includes(label))));return found<0?rank.length:found;};
const STATUS_LABELS: Record<string,string> = { scheduled:"Por disputar", live:"Em curso", completed:"Concluído", postponed:"Adiado", interrupted:"Interrompido", cancelled:"Cancelado" };
const emptyDraft = (): Draft => ({ opponent_club_id:"", opponent_age_group:"Seniores", friendly_type:"preparation", own_team_location:"home", match_date:"", kickoff_time:"", pavilion_id:"", own_score:"", opponent_score:"", administrative_loser:"" });

type MatchSummaryEditOption={value:string;label:string};
function MatchSummaryEditableField({label,value,displayValue,canEdit,type="text",options=[],onSave}:{label:string;value:string;displayValue?:string;canEdit:boolean;type?:"date"|"time"|"number"|"select"|"score"|"text"|"url";options?:MatchSummaryEditOption[];onSave:(value:string)=>Promise<void>}){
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
  </div>:<div className="match-summary-field-value">{type==="url"&&value.trim()?<a className="match-summary-url-link" href={value} target="_blank" rel="noreferrer">{displayValue??"Abrir link associado"} ↗</a>:<strong>{displayValue??(value||"Por definir")}</strong>}{canEdit&&<button type="button" className="roster-field-pencil match-summary-pencil" aria-label={`Editar ${label}`} title={`Editar ${label}`} onClick={()=>{setDraft(value);setEditing(true);}}>✎</button>}</div>}</article>;
}

export function MatchManagement({ canManage, initialMatchId }: { canManage: boolean; initialMatchId?: string }) {
  const [matches,setMatches] = useState<Match[]>([]);
  const [clubs,setClubs] = useState<Club[]>([]);
  const [clubLogoUrls,setClubLogoUrls] = useState<Record<string,string>>({});
  const [ownClubLogoUrl,setOwnClubLogoUrl] = useState("");
  const [participants,setParticipants] = useState<Participant[]>([]);
  const [competitions,setCompetitions] = useState<Competition[]>([]);
  const [pavilions,setPavilions] = useState<Pavilion[]>([]);
  const [pavilionAssociations,setPavilionAssociations] = useState<PavilionAssociation[]>([]);
  const [players,setPlayers] = useState<Player[]>([]);
  const [playerPhotoUrls,setPlayerPhotoUrls] = useState<Record<string,string>>({});
  const [staffMembers,setStaffMembers] = useState<GameStaffMember[]>([]);
  const [squadStaffIds,setSquadStaffIds] = useState<string[]>([]);
  const [squadMatch,setSquadMatch] = useState<Match|null>(null);
  const [squadIds,setSquadIds] = useState<string[]>([]);
  const [squadStatuses,setSquadStatuses] = useState<Record<string,"called_up"|"not_called"|"injured">>({});
  const [squadStatusExplicit,setSquadStatusExplicit] = useState<Record<string,boolean>>({});
  const [keeperReplacementId,setKeeperReplacementId] = useState("");
  const [advancedGoalkeeperId,setAdvancedGoalkeeperId] = useState("");
  const [squadNumbers,setSquadNumbers] = useState<Record<string,string>>({});
  const [meetingLocation,setMeetingLocation] = useState("");
  const [meetingTime,setMeetingTime] = useState("");
  const [vanLocation,setVanLocation] = useState("");
  const [vanTime,setVanTime] = useState("");
  const [squadLeadership,setSquadLeadership] = useState<Record<string,"captain"|"vice_captain"|"">>({});
  const [startingByPeriod,setStartingByPeriod] = useState<Record<1|2,string[]>>({1:[],2:[]});
  const [positionsByPeriod,setPositionsByPeriod] = useState<Record<string,string>>({});
  const [squadLoading,setSquadLoading] = useState(false);
  const [squadSaving,setSquadSaving] = useState(false);
  const [squadError,setSquadError] = useState("");
  const [squadNotice, setSquadNotice] = useAutoDismissMessage();
  const [ownClubId,setOwnClubId] = useState("");
  const [ownTeamName,setOwnTeamName] = useState("Núcleo Sporting CP Castelo Branco");
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const [notice, setNotice] = useAutoDismissMessage();
  const [filter,setFilter] = useState<"all"|"official"|"friendly">("all");
  const [formOpen,setFormOpen] = useState(false);
  const [draft,setDraft] = useState<Draft>(emptyDraft());
  const [selectedMatch,setSelectedMatch] = useState<Match|null>(null);
  const [detailTab,setDetailTab] = useState<"summary"|"squad"|"live"|"stats">("summary");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [matchRes,clubRes,participantRes,competitionRes,pavilionRes,pavilionClubRes,settingsRes,playerRes,staffRes] = await Promise.all([
        supabase.from("competition_matches").select("id,competition_id,phase_id,group_id,round_number,match_date,kickoff_time,pavilion_id,home_participant_id,away_participant_id,home_is_own_team,away_is_own_team,home_score,away_score,status,created_by,created_at,updated_at,match_type,friendly_type,opponent_club_id,opponent_age_group,administrative_loss_side,statistics_recorded,video_url").or("home_is_own_team.eq.true,away_is_own_team.eq.true").order("match_date",{ascending:false,nullsFirst:false}).order("kickoff_time",{ascending:false,nullsFirst:false}),
        supabase.from("clubs").select("id,name,short_name,city,logo_path").order("name"),
        supabase.from("competition_participants").select("id,club_id,age_group"),
        supabase.from("competitions").select("id,name,season_label").order("season_label",{ascending:false}),
        supabase.from("pavilions").select("id,name,city,is_active").eq("is_active",true).order("name"),
        supabase.from("pavilion_clubs").select("pavilion_id,club_id"),
        supabase.from("platform_settings").select("club_name,team_name").eq("singleton",true).maybeSingle(),
        supabase.from("players").select("id,profile_id,name,full_name,status,photo_path,positions,preferred_number").order("name"),
        supabase.from("staff_members").select("id,profile_id,name,full_name,status,staff_member_roles(role_name)").order("name")
      ]);
      for (const result of [matchRes,clubRes,participantRes,competitionRes,pavilionRes,pavilionClubRes,playerRes,staffRes]) if (result.error) throw result.error;
      const clubRows = (clubRes.data ?? []) as Club[];
      setMatches(((matchRes.data ?? []) as Omit<Match,"notes">[]).map(match => ({...match,notes:null}))); setClubs(clubRows);
      const logoEntries = await Promise.all(clubRows.filter((club) => club.logo_path).map(async (club) => {
        const { data: signed, error: signedError } = await supabase.storage.from("profile-photos").createSignedUrl(club.logo_path as string, 3600);
        return signedError || !signed?.signedUrl ? null : [club.id, signed.signedUrl] as const;
      }));
      const clubLogoUrlMap = Object.fromEntries(logoEntries.filter((entry): entry is readonly [string,string] => entry !== null));
      setClubLogoUrls(clubLogoUrlMap);
      setParticipants((participantRes.data ?? []) as Participant[]);
      setCompetitions((competitionRes.data ?? []) as Competition[]);
      setPavilions((pavilionRes.data ?? []) as Pavilion[]);
      setPavilionAssociations((pavilionClubRes.data ?? []) as PavilionAssociation[]);
      const playerRows = ((playerRes.data ?? []) as Player[]).filter(player => player.profile_id !== null);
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
      setStaffMembers(((staffRes.data ?? []) as GameStaffMember[]).filter(member => member.profile_id !== null));
      const configured = String(settingsRes.data?.club_name ?? "").trim().toLocaleLowerCase("pt-PT");
      const own = clubRows.find((club) =>
        (configured !== "" && club.name.trim().toLocaleLowerCase("pt-PT") === configured) ||
        club.short_name?.trim().toLocaleLowerCase("pt-PT") === "núcleo scp cb"
      );
      setOwnClubId(own?.id ?? "");
      setOwnTeamName(own?.short_name || own?.name || String(settingsRes.data?.team_name || "Núcleo Sporting CP Castelo Branco"));
      setOwnClubLogoUrl(own?.logo_path ? clubLogoUrlMap[own.id] ?? "" : "");
    } catch (loadError) {
      console.error("Erro ao carregar jogos:",loadError);
      setError("Não foi possível carregar os jogos. Confirma se a migration do módulo Jogos foi aplicada.");
    } finally { setLoading(false); }
  },[]);
  useEffect(() => { void load(); },[load]);
  useEffect(() => { if (selectedMatch) void recordAccessActivity("match", selectedMatch.id, `${sideLabel(selectedMatch,"home")} – ${sideLabel(selectedMatch,"away")}`); }, [selectedMatch?.id]);
  const selectMatch = useCallback(async (match: Match) => {
    setSelectedMatch({...match,notes:null});
    setDetailTab("summary");
    const {data,error:notesError}=await supabase.functions.invoke("get-match-notes",{body:{match_id:match.id}});
    if(notesError){
      console.warn("Não foi possível carregar as notas internas do jogo:",notesError.message);
      return;
    }
    setSelectedMatch(current=>current?.id===match.id?{...current,notes:typeof data?.notes==="string"?data.notes:null}:current);
  },[]);
  useEffect(() => {
    if (!initialMatchId) return;
    const target = matches.find(item => item.id === initialMatchId);
    if (target) void selectMatch(target);
  }, [initialMatchId, matches, selectMatch]);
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
  const pavilionsForClubIds = (clubIds: string[]) => pavilions.filter(pavilion =>
    pavilionAssociations.some(association => association.pavilion_id === pavilion.id && clubIds.includes(association.club_id))
  );
  const availablePavilions = pavilionsForClubIds([ownClubId, draft.opponent_club_id].filter(Boolean));

  const createFriendly = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    if (!draft.opponent_club_id || !draft.opponent_age_group || draft.opponent_club_id === ownClubId) {
      setError("Seleciona um clube adversário e o respetivo escalão."); return;
    }
    if (draft.pavilion_id && !availablePavilions.some(pavilion => pavilion.id === draft.pavilion_id)) { setError("O pavilhão selecionado não está associado a nenhum dos clubes deste jogo."); return; }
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
      status:draft.administrative_loser || draft.own_score !== "" ? "completed" : "scheduled", notes:null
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
    setSquadIds([]); setSquadStatuses(Object.fromEntries(players.filter(player=>player.status!=="arquivada").map(player=>[player.id,"not_called"]))); setSquadStatusExplicit({}); setKeeperReplacementId(""); setAdvancedGoalkeeperId(""); setSquadNumbers(Object.fromEntries(players.map(player=>[player.id,player.preferred_number==null?"":String(player.preferred_number)]))); setSquadLeadership({}); setMeetingLocation(""); setMeetingTime(""); setVanLocation(""); setVanTime(""); setStartingByPeriod({1:[],2:[]}); setPositionsByPeriod({}); setSquadStaffIds([]);
    const [squadRes,lineupRes,settingsRes,staffSquadRes] = await Promise.all([
      supabase.from("match_squad").select("player_id,shirt_number,leadership_role,status").eq("match_id",match.id),
      supabase.from("match_lineups").select("player_id,period,position,is_starting").eq("match_id",match.id),
      supabase.from("match_squad_settings").select("emergency_goalkeeper_replacement_id,advanced_goalkeeper_id,meeting_location,meeting_time,van_location,van_time").eq("match_id",match.id).maybeSingle(),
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
    setSquadStatusExplicit(Object.fromEntries(squad.filter(row=>rosterIds.includes(row.player_id)).map(row=>[row.player_id,true])));
    setSquadIds(squad.filter(row=>rosterIds.includes(row.player_id) && (row.status==="called_up" || !row.status)).map(row=>row.player_id));
    setSquadNumbers(Object.fromEntries(players.map(player=>{const saved=squad.find(row=>row.player_id===player.id);return [player.id,saved?.shirt_number==null?(player.preferred_number==null?"":String(player.preferred_number)):String(saved.shirt_number)];})));
    setSquadLeadership(Object.fromEntries(squad.map((row) => [row.player_id,row.leadership_role ?? ""])));
    setKeeperReplacementId(rosterIds.includes(settingsRes.data?.emergency_goalkeeper_replacement_id ?? "") ? settingsRes.data?.emergency_goalkeeper_replacement_id ?? "" : "");
    setAdvancedGoalkeeperId(rosterIds.includes(settingsRes.data?.advanced_goalkeeper_id ?? "") ? settingsRes.data?.advanced_goalkeeper_id ?? "" : "");
    setMeetingLocation(settingsRes.data?.meeting_location ?? "");
    setMeetingTime(settingsRes.data?.meeting_time?.slice(0,5) ?? "");
    setVanLocation(settingsRes.data?.van_location ?? "");
    setVanTime(settingsRes.data?.van_time?.slice(0,5) ?? "");
    setSquadStaffIds((staffSquadRes.data ?? []).map(row => row.staff_member_id));
    setStartingByPeriod({
      1:lineups.filter((row) => rosterIds.includes(row.player_id) && row.period === 1 && row.is_starting).map((row) => row.player_id),
      2:lineups.filter((row) => rosterIds.includes(row.player_id) && row.period === 2 && row.is_starting).map((row) => row.player_id)
    });
    setPositionsByPeriod(Object.fromEntries(lineups.filter(row=>rosterIds.includes(row.player_id)).map((row) => [row.period + ":" + row.player_id,row.position])));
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
    if (advancedGoalkeeperId && !calledUpIds.includes(advancedGoalkeeperId)) { setSquadError("A GR avançada tem de estar convocada."); return; }
    for (const period of [1,2] as const) {
      const keeperId = startingByPeriod[period].find(id => positionsByPeriod[period + ":" + id] === "GR");
      if (keeperId && players.find(player => player.id === keeperId)?.positions?.[0] !== "GR" && keeperId !== keeperReplacementId && keeperId !== advancedGoalkeeperId) {
        setSquadError("Na posição de guarda-redes só pode estar a GR da equipa ou a substituta de GR selecionada.");
        return;
      }
    }
    setSquadSaving(true); setSquadError(""); setSquadNotice("");
    try {
      const rosterPlayers = players.filter(player=>player.status!=="arquivada");
      const squadPayload = rosterPlayers.filter(player=>squadStatusExplicit[player.id]).map((player) => ({
        match_id:squadMatch.id,player_id:player.id,
        status:squadStatuses[player.id] ?? "not_called",
        shirt_number:squadStatuses[player.id] === "called_up" && squadNumbers[player.id] !== "" ? Number(squadNumbers[player.id]) : null,
        leadership_role:squadStatuses[player.id] === "called_up" ? squadLeadership[player.id] || null : null
      }));
      // Preserva os registos existentes: apagar e recriar a convocatória
      // fazia disparar novamente as notificações para todas as atletas.
      const {data:existingSquad,error:existingSquadError} = await supabase
        .from("match_squad").select("id,player_id").eq("match_id",squadMatch.id);
      if (existingSquadError) throw existingSquadError;
      const payloadPlayerIds = new Set(squadPayload.map(row=>row.player_id));
      const removedSquadIds = (existingSquad??[])
        .filter(row=>!payloadPlayerIds.has(row.player_id))
        .map(row=>row.id);
      const {error:upsertSquadError} = await supabase.from("match_squad").upsert(squadPayload,{onConflict:"match_id,player_id"});
      if (upsertSquadError) throw upsertSquadError;
      if (removedSquadIds.length) {
        const {error:removeSquadError} = await supabase.from("match_squad").delete().in("id",removedSquadIds);
        if (removeSquadError) throw removeSquadError;
      }
      const existingStaffResult = await supabase.from("match_staff_squad")
        .select("staff_member_id").eq("match_id",squadMatch.id);
      if (existingStaffResult.error) throw existingStaffResult.error;
      const selectedStaffIds = new Set(squadStaffIds);
      const removedStaffIds = (existingStaffResult.data ?? [])
        .map(row => row.staff_member_id).filter(id => !selectedStaffIds.has(id));
      if (squadStaffIds.length) {
        const {error:saveStaffError} = await supabase.from("match_staff_squad")
          .upsert(squadStaffIds.map(staff_member_id => ({match_id:squadMatch.id,staff_member_id})),{onConflict:"match_id,staff_member_id"});
        if (saveStaffError) throw saveStaffError;
      }
      if (removedStaffIds.length) {
        const {error:removeStaffError} = await supabase.from("match_staff_squad").delete()
          .eq("match_id",squadMatch.id).in("staff_member_id",removedStaffIds);
        if (removeStaffError) throw removeStaffError;
      }
      const calledUpFilter = "(" + calledUpIds.map((id) => '"' + id + '"').join(",") + ")";
      const {error:settingsError} = await supabase.from("match_squad_settings").upsert({match_id:squadMatch.id,emergency_goalkeeper_replacement_id:keeperReplacementId || null,advanced_goalkeeper_id:advancedGoalkeeperId || null,meeting_location:meetingLocation.trim()||null,meeting_time:meetingTime||null,van_location:vanLocation.trim()||null,van_time:vanTime||null},{onConflict:"match_id"});
      if (settingsError) throw settingsError;
      for (const period of [1,2] as const) {
        const {error:removeLineupError} = await supabase.from("match_lineups").delete().eq("match_id",squadMatch.id).eq("period",period).not("player_id","in",calledUpFilter);
        if (removeLineupError) throw removeLineupError;
      }
      if (squadMatch.status === "completed") {
        try { await recalculateMatchRatings(squadMatch); }
        catch (ratingError) { setSquadError("A convocatória foi guardada, mas não foi possível atualizar as classificações: " + (ratingError instanceof Error ? ratingError.message : "")); }
      }
      setSquadNotice("Convocatória guardada com sucesso.");
    } catch (saveError) {
      setSquadError(saveError instanceof Error ? saveError.message : "Não foi possível guardar a convocatória.");
    } finally { setSquadSaving(false); }
  };



  const exportSelectedSquad = async (match: Match) => {
    const roster=players.filter(player=>player.status!=="arquivada").sort((a,b)=>{
      const na=Number(squadNumbers[a.id]||999),nb=Number(squadNumbers[b.id]||999);
      return na-nb||a.name.localeCompare(b.name,"pt-PT");
    });
    const pavilion=pavilions.find(item=>item.id===match.pavilion_id);
    const competition=match.competition_id?competitionById.get(match.competition_id):null;
    const [phaseResult,groupResult]=await Promise.all([
      match.phase_id ? supabase.from("competition_phases").select("name").eq("id",match.phase_id).maybeSingle() : Promise.resolve({data:null,error:null}),
      match.group_id ? supabase.from("competition_groups").select("name").eq("id",match.group_id).maybeSingle() : Promise.resolve({data:null,error:null})
    ]);
    const stageParts=[phaseResult.data?.name,groupResult.data?.name,match.round_number && match.competition_id ? "Jornada "+match.round_number : null].filter(Boolean);
    const homeClubId=sideClubId(match,"home");
    const awayClubId=sideClubId(match,"away");
    const staff=staffMembers.filter(member=>squadStaffIds.includes(member.id)).sort((a,b)=>staffRoleRank(a)-staffRoleRank(b)||a.name.localeCompare(b.name,"pt-PT")).map(member=>({
      name:member.name,
      role:(member.staff_member_roles??[]).map(role=>role.role_name).join(" · ")||"Elemento do Staff"
    }));
    const date=match.match_date?new Date(match.match_date+"T12:00:00").toLocaleDateString("pt-PT"):"—";
    const dateForFile=match.match_date?match.match_date.split("-").reverse().join(" "):"DATA POR DEFINIR";
    const opponentName=sideLabel(match,match.home_is_own_team?"away":"home").trim().toLocaleUpperCase("pt-PT");
    const pdfFileName="CONVOCATÓRIA VS "+opponentName+" - "+dateForFile;
    void downloadConvocationPdf({
      season:competition?.season_label??"2026/2027",
      competition:competition?.name??"Convocatória oficial",
      stageLabel:stageParts.join(" · ") || (match.match_type==="friendly" ? "Jogo amigável" : "Fase/Jornada por definir"),
      captainName:players.find(player=>squadLeadership[player.id]==="captain")?.name??"Por definir",
      viceCaptainName:players.find(player=>squadLeadership[player.id]==="vice_captain")?.name??"Por definir",
      advancedGoalkeeperName:players.find(player=>player.id===advancedGoalkeeperId)?.name??"Por definir",
      homeName:sideLabel(match,"home"),
      awayName:sideLabel(match,"away"),
      matchDate:date,
      matchTime:match.kickoff_time?.slice(0,5)??"—",
      matchVenue:[pavilion?.name,pavilion?.city].filter(Boolean).join(" · ")||"Por definir",
      meetingVenue:meetingLocation.trim()||"Por definir",
      meetingTime:meetingTime||"—",
      vanVenue:vanLocation.trim()||(clubById.get(ownClubId)?.city??"Por definir"),
      vanTime:vanTime||"—",
      homeLogoUrl:clubLogoUrls[homeClubId]??"",
      awayLogoUrl:clubLogoUrls[awayClubId]??"",
      players:roster.map(player=>({
        number:squadNumbers[player.id]||"—",
        name:player.name,
        status:squadStatuses[player.id]??"not_called"
      })),
      staff
    },pdfFileName);
  };

  const formatDate = (date:string|null) => date ? new Date(date+"T12:00:00").toLocaleDateString("pt-PT",{weekday:"short",day:"2-digit",month:"long",year:"numeric"}) : "Data por definir";

  const changeDetailTab = async (tab:typeof detailTab) => {
    setDetailTab(tab);
    if (!selectedMatch) return;
    if (tab === "squad" || tab === "live") await openSquad(selectedMatch);
  };
  const saveMatchSummaryField = async (field:"match_date"|"kickoff_time"|"pavilion_id"|"status"|"score"|"video_url",value:string) => {
    if(!selectedMatch||!canManage)return;
    let payload:Record<string,string|number|boolean|null>={};
    if(field==="score"){
      const [home,away]=value.split(":");
      if((home==="")!==(away===""))throw new Error("Preenche os dois valores do resultado ou deixa ambos em branco.");
      if([home,away].some(v=>v!==""&&(!/^\d+$/.test(v)||Number(v)<0)))throw new Error("O resultado só pode conter números inteiros iguais ou superiores a zero.");
      payload={home_score:home===""?null:Number(home),away_score:away===""?null:Number(away)};
    }else if(field==="status"&&value==="completed_without_statistics") payload={status:"completed",statistics_recorded:false};
    else if(field==="video_url"&&value.trim()) { let parsed:URL; try{parsed=new URL(value.trim());}catch{throw new Error("Introduz um link válido para o vídeo do jogo.");} if(parsed.protocol!=="https:"&&parsed.protocol!=="http:")throw new Error("O link do vídeo tem de começar por http:// ou https://."); payload={video_url:parsed.toString()}; }
    else payload={[field]:value.trim()||null};
    const {error:updateError}=await supabase.from("competition_matches").update(payload).eq("id",selectedMatch.id);
    if(updateError)throw updateError;
    const updated={...selectedMatch,...payload} as Match;
    setSelectedMatch(updated);
    setMatches(current=>current.map(item=>item.id===updated.id?updated:item));
    if(updated.status==="completed"&&updated.statistics_recorded&&(field==="score"||field==="status"||field==="match_date")){
      try{await recalculateMatchRatings(updated);}catch(ratingError){setError("O jogo foi atualizado, mas não foi possível recalcular as classificações: "+(ratingError instanceof Error?ratingError.message:""));}
    } else if(field==="status"&&updated.status!=="completed") {
      const [playerRatingsDelete,teamRatingsDelete]=await Promise.all([
        supabase.from("match_player_ratings").delete().eq("match_id",updated.id),
        supabase.from("match_team_ratings").delete().eq("match_id",updated.id)
      ]);
      if(playerRatingsDelete.error||teamRatingsDelete.error) setError("O estado do jogo foi atualizado, mas não foi possível limpar as classificações automáticas antigas.");
    }
  };
  const exportSelectedMatch = async (match: Match) => {
    try {
      if (canManage) await recalculateMatchRatings(match.id);
      const [
        eventResult, playerRatingResult, teamRatingResult, substitutionResult,
        lineupResult, positionResult, clockResult, phaseResult, groupResult
      ] = await Promise.all([
        supabase.from("match_events").select("player_id,event_type,team_side,period,minute,second,details").eq("match_id",match.id).order("period").order("minute").order("second"),
        supabase.from("match_player_ratings").select("player_id,rating,minutes_played,goals,assists,goals_conceded,stats,is_starting,substitute_appearances,position_minutes").eq("match_id",match.id),
        supabase.from("match_team_ratings").select("rating,components").eq("match_id",match.id).maybeSingle(),
        supabase.from("match_substitutions").select("player_out_id,player_in_id,position_slot,period,minute,second").eq("match_id",match.id).order("period").order("minute").order("second"),
        supabase.from("match_lineups").select("player_id,period,position,is_starting").eq("match_id",match.id).order("period").order("created_at"),
        supabase.from("match_player_position_periods").select("player_id,position,position_slot,period,start_minute,start_second,end_minute,end_second").eq("match_id",match.id).order("period").order("start_minute").order("start_second"),
        supabase.from("match_clock_state").select("number_of_periods,overtime_allowed,regular_period_duration_seconds").eq("match_id",match.id).maybeSingle(),
        match.phase_id ? supabase.from("competition_phases").select("name").eq("id",match.phase_id).maybeSingle() : Promise.resolve({data:null,error:null}),
        match.group_id ? supabase.from("competition_groups").select("name").eq("id",match.group_id).maybeSingle() : Promise.resolve({data:null,error:null})
      ]);
      for (const result of [eventResult,playerRatingResult,teamRatingResult,substitutionResult,lineupResult,positionResult,clockResult,phaseResult,groupResult]) {
        if (result.error && result.error.code !== "42P01") throw result.error;
      }
      type ReportEvent={player_id:string|null;event_type:string;team_side:string;period:number;minute:number;second:number;details:Record<string,unknown>|null};
      type ReportRating={player_id:string;rating:number|null;minutes_played:number;goals:number;assists:number;goals_conceded:number;stats:Record<string,number>|null;is_starting:boolean;substitute_appearances:number;position_minutes:Record<string,number>|null};
      type ReportSub={player_out_id:string;player_in_id:string;position_slot:string|null;period:number;minute:number;second:number};
      type ReportLineup={player_id:string;period:number;position:string;is_starting:boolean};
      type ReportPosition={player_id:string;position:string;position_slot:string|null;period:number;start_minute:number;start_second:number;end_minute:number|null;end_second:number|null};
      const events=(eventResult.data??[]) as ReportEvent[];
      const own=events.filter(row=>row.team_side==="own");
      const opponent=events.filter(row=>row.team_side==="opponent");
      const eligiblePlayerIds=new Set(players.map(player=>player.id));
      const ratings=((playerRatingResult.data??[]) as ReportRating[]).filter(row=>eligiblePlayerIds.has(row.player_id));
      const substitutions=(substitutionResult.data??[]) as ReportSub[];
      const lineups=((lineupResult.data??[]) as ReportLineup[]).filter(row=>row.is_starting);
      const positions=(positionResult.data??[]) as ReportPosition[];
      const teamRating=teamRatingResult.data as {rating:number;components:Record<string,number>|null}|null;
      const playerById=new Map(players.map(player=>[player.id,player] as const));
      const name=(id:string|null)=>id?playerById.get(id)?.name??"Atleta": "—";
      const count=(rows:ReportEvent[],types:string[])=>rows.filter(row=>types.includes(row.event_type)).length;
      const ownHome=match.home_is_own_team;
      const ownName=ownHome?sideLabel(match,"home"):sideLabel(match,"away");
      const opponentName=ownHome?sideLabel(match,"away"):sideLabel(match,"home");
      const opponentScore=ownHome?match.away_score:match.home_score;
      const moment=(row:{period:number;minute:number;second:number})=>{
        const period=row.period===1?"1.ª parte":row.period===2?"2.ª parte":row.period===5?"Penáltis":row.period>2?"Prolongamento · "+(row.period-2)+".ª parte":"Período "+row.period;
        return period+" · "+String(row.minute).padStart(2,"0")+":"+String(row.second).padStart(2,"0");
      };
      const resultLabel=match.home_score===null||match.away_score===null?"Por registar":match.home_score+" – "+match.away_score;
      const pavilion=pavilions.find(item=>item.id===match.pavilion_id);
      const competition=match.competition_id?competitionById.get(match.competition_id):null;
      const date=match.match_date?new Date(match.match_date+"T12:00:00").toLocaleDateString("pt-PT"):"Por definir";
      const stage=[phaseResult.data?.name,groupResult.data?.name,match.round_number&&match.competition_id?"Jornada "+match.round_number:null].filter(Boolean).join(" · ") || (match.match_type==="friendly"?"Jogo amigável":"Fase/Jornada por definir");
      const matchType=match.match_type==="friendly"?"Amigável"+(match.friendly_type?" · "+(FRIENDLY_TYPES.find(([value])=>value===match.friendly_type)?.[1]??match.friendly_type):""):"Oficial";
      const collectiveActions:[string,string[]][]=[
        ["Golos",["goal","own_goal"]],
        ["Assistências",["assist"]],
        ["Passes tentados",["pass_success","pass_failed"]],
        ["Dribles tentados",["dribble_success","dribble_failed"]],
        ["Remates",["shot_on_target","shot_off_target","shot_post","shot_blocked"]],
        ["Grandes oportunidades",["big_chance_converted","big_chance_missed"]],
        ["Recuperações",["recovery"]],
        ["Antecipações",["anticipation"]],
        ["Interceções",["interception"]],
        ["Desarmes",["tackle"]],
        ["Perdas de bola",["turnover"]],
        ["Faltas cometidas",["foul_committed"]],
        ["Faltas sofridas",["foul_suffered"]],
        ["Cartões amarelos",["yellow_card"]],
        ["Cartões vermelhos",["red_card"]],
        ["Defesas das guarda-redes",["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"]],
        ["Golos sofridos pelas guarda-redes",["keeper_goal_conceded"]],
        ["Reposições tentadas",["keeper_distribution_success","keeper_distribution_failed"]],
        ["Saídas tentadas",["keeper_exit_success","keeper_exit_failed"]],
        ["Ações de jogo de pés",["keeper_foot_play_success","keeper_foot_play_failed"]],
        ["Foras",["team_kick_in"]],
        ["Cantos",["team_corner"]],
        ["Livres",["team_free_kick"]],
        ["Remates adversários",["opponent_shot"]],
        ["Penáltis",["penalty_goal","penalty_saved","penalty_post","penalty_wide"]]
      ];
      const pairedCollectiveActions:Record<string,{success:string[];attempts:string[]}> = {
        "Passes tentados":{success:["pass_success"],attempts:["pass_success","pass_failed"]},
        "Dribles tentados":{success:["dribble_success"],attempts:["dribble_success","dribble_failed"]},
        "Remates":{success:["shot_on_target"],attempts:["shot_on_target","shot_off_target","shot_post","shot_blocked"]},
        "Grandes oportunidades":{success:["big_chance_converted"],attempts:["big_chance_converted","big_chance_missed"]},
        "Reposições tentadas":{success:["keeper_distribution_success"],attempts:["keeper_distribution_success","keeper_distribution_failed"]},
        "Saídas tentadas":{success:["keeper_exit_success"],attempts:["keeper_exit_success","keeper_exit_failed"]},
        "Ações de jogo de pés":{success:["keeper_foot_play_success"],attempts:["keeper_foot_play_success","keeper_foot_play_failed"]},
        "Penáltis":{success:["penalty_goal"],attempts:["penalty_goal","penalty_saved","penalty_post","penalty_wide"]}
      };
      const efficiencyCell=(rows:ReportEvent[],pair:{success:string[];attempts:string[]})=>{
        const successful=count(rows,pair.success),attempted=count(rows,pair.attempts);
        return attempted?successful+" / "+attempted+" ("+Math.round(successful/attempted*100)+"%)":"—";
      };
      const collectiveRows=collectiveActions.flatMap(([label,types])=>{
        if(label==="Recuperações"){
          const defensiveTypes=["recovery","anticipation","interception","tackle"];
          const ownRecoveries=count(own,types),opponentRecoveries=count(opponent,types);
          const ownDefensiveActions=count(own,defensiveTypes),opponentDefensiveActions=count(opponent,defensiveTypes);
          if(!ownRecoveries&&!opponentRecoveries)return [];
          const share=(recoveries:number,total:number)=>recoveries+" / "+total+" ("+(total?Math.round(recoveries/total*100):0)+"%)";
          return [[label,ownRecoveries?share(ownRecoveries,ownDefensiveActions):"—",opponentRecoveries?share(opponentRecoveries,opponentDefensiveActions):"—"]];
        }
        if(label==="Remates adversários"){
          const total=count(opponent,types);
          return total?[[label,String(total),"—"]]:[];
        }
        const pair=pairedCollectiveActions[label];
        if(pair){
          const ours=efficiencyCell(own,pair),theirs=efficiencyCell(opponent,pair);
          if(ours==="—"&&theirs==="—")return [];
          return [[label,ours,theirs]];
        }
        const ours=count(own,types),theirs=count(opponent,types);
        if(!ours&&!theirs)return [];
        return [[label,ours?String(ours):"—",theirs?String(theirs):"—"]];
      });
      const playerEventRows=(playerId:string,role:"keeper"|"field")=>{
        const playerEvents=own.filter(row=>row.player_id===playerId);
        const playerPositions=positions.filter(row=>row.player_id===playerId);
        const rolePositions=playerPositions.filter(row=>["GR","Guarda-Redes","Guarda-redes"].includes(row.position_slot??row.position)===(role==="keeper"));
        const relevant=playerPositions.length?playerEvents.filter(event=>rolePositions.some(segment=>{
          if(segment.period!==event.period)return false;
          const at=event.minute*60+event.second,from=segment.start_minute*60+segment.start_second;
          const to=segment.end_minute===null?Number.POSITIVE_INFINITY:segment.end_minute*60+(segment.end_second??0);
          return at>=from&&at<=to;
        })):playerEvents.filter(()=>(role==="keeper")===(playerById.get(playerId)?.positions??[]).some(position=>position==="GR"));
        return relevant;
      };
      const roleRows=(role:"keeper"|"field")=>ratings.flatMap(row=>{
        const player=playerById.get(row.player_id);
        if(!player)return [];
        const posEntries=Object.entries(row.position_minutes??{});
        const hasKeeper=posEntries.some(([position,minutes])=>["gr","guarda_redes"].includes(position.replaceAll(" ","_").toLocaleLowerCase("pt-PT"))&&minutes>0)
          ||positions.some(item=>item.player_id===row.player_id&&["GR","Guarda-Redes","Guarda-redes"].includes(item.position_slot??item.position));
        const primaryKeeper=(player.positions??[]).some(position=>position==="GR");
        const hasField=posEntries.some(([position,minutes])=>!["gr","guarda_redes"].includes(position.replaceAll(" ","_").toLocaleLowerCase("pt-PT"))&&minutes>0)
          ||positions.some(item=>item.player_id===row.player_id&&!["GR","Guarda-Redes","Guarda-redes"].includes(item.position_slot??item.position));
        const include=role==="keeper"?(hasKeeper||(!hasField&&primaryKeeper)):(hasField||(!hasKeeper&&!primaryKeeper));
        if(!include)return [];
        const roleEvents=playerEventRows(row.player_id,role);
        const stat=(types:string[])=>count(roleEvents,types);
        const minutes=role==="keeper"&&hasField?Object.entries(row.position_minutes??{}).filter(([p])=>["gr","guarda_redes"].includes(p.replaceAll(" ","_").toLocaleLowerCase("pt-PT"))).reduce((sum,[,v])=>sum+v,0)
          :role==="field"&&hasKeeper?Object.entries(row.position_minutes??{}).filter(([p])=>!["gr","guarda_redes"].includes(p.replaceAll(" ","_").toLocaleLowerCase("pt-PT"))).reduce((sum,[,v])=>sum+v,0):row.minutes_played;
        return [{name:player.name,minutes:Math.round(minutes*10)/10,rating:row.rating===null?"—":Number(row.rating).toFixed(2)+"/10",goals:stat(["goal","own_goal"]),assists:stat(["assist"]),passes:stat(["pass_success","pass_failed"]),passesGood:stat(["pass_success"]),dribbles:stat(["dribble_success","dribble_failed"]),dribblesGood:stat(["dribble_success"]),shots:stat(["shot_on_target","shot_off_target","shot_post","shot_blocked"]),shotsOn:stat(["shot_on_target"]),chances:stat(["big_chance_converted","big_chance_missed"]),chancesGood:stat(["big_chance_converted"]),recoveries:stat(["recovery"]),defensive:stat(["anticipation","interception","tackle"]),turnovers:stat(["turnover"]),fouls:stat(["foul_committed"]),foulsSuffered:stat(["foul_suffered"]),errors:stat(["error_causing_goal"]),yellow:stat(["yellow_card"]),red:stat(["red_card"]),saves:stat(["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"]),conceded:stat(["keeper_goal_conceded"]),distributions:stat(["keeper_distribution_success","keeper_distribution_failed"]),distributionGood:stat(["keeper_distribution_success"]),exits:stat(["keeper_exit_success","keeper_exit_failed"]),exitGood:stat(["keeper_exit_success"]),footPlay:stat(["keeper_foot_play_success","keeper_foot_play_failed"]),footPlayGood:stat(["keeper_foot_play_success"])}];
      });
      const participationRows=ratings.slice().sort((a,b)=>b.minutes_played-a.minutes_played).map(row=>{
        const player=playerById.get(row.player_id);
        const subsIn=substitutions.filter(sub=>sub.player_in_id===row.player_id).length;
        const subsOut=substitutions.filter(sub=>sub.player_out_id===row.player_id).length;
        const first=!!lineups.find(line=>line.player_id===row.player_id&&line.period===1);
        const second=!!lineups.find(line=>line.player_id===row.player_id&&line.period===2);
        return [player?.name??"Atleta",row.minutes_played.toFixed(1)+" min",first?"Sim":"Não",second?"Sim":"Não",String(subsIn)+" / "+String(subsOut),row.rating===null?"—":Number(row.rating).toFixed(2)+"/10"];
      });
      const positionMinuteRows=ratings.flatMap(row=>{
        const player=playerById.get(row.player_id);
        if(!player)return [];
        const byPosition=row.position_minutes??{};
        const entries=Object.entries(byPosition).filter(([,minutes])=>minutes>0);
        if(entries.length)return entries.map(([position,minutes])=>[player.name,position.replaceAll("_"," "),Number(minutes).toFixed(1)+" min"]);
        return positions.filter(item=>item.player_id===row.player_id&&item.end_minute!==null).map(item=>{
          const seconds=Math.max(0,(item.end_minute!*60+(item.end_second??0))-(item.start_minute*60+item.start_second));
          return [player.name,item.position_slot??item.position,(seconds/60).toFixed(1)+" min"];
        });
      });
      const lineupRows=(period:number)=>lineups.filter(row=>row.period===period).map(row=>[row.position,name(row.player_id)]);
      const substitutionRows=substitutions.map(row=>[moment(row),name(row.player_out_id),name(row.player_in_id),row.position_slot??"Sem posição"]);
      const homeClubId=sideClubId(match,"home"),awayClubId=sideClubId(match,"away");
      const dateForFile=match.match_date??"data-por-definir";
      const fileOpponent=(match.home_is_own_team?sideLabel(match,"away"):sideLabel(match,"home")).trim().toLocaleUpperCase("pt-PT");
      const fileName="RELATORIO_DE_JOGO_NUCLEO_VS_"+fileOpponent.replace(/[^A-Z0-9]+/g,"_")+"_"+dateForFile;
      const sections:PdfSection[]=[
        {title:"Identificação do encontro",rows:[
          ["Tipo de jogo",matchType],["Competição",competition?.name??"Jogo amigável / sem competição"],["Época",competition?.season_label??"—"],["Fase · grupo · jornada",stage],
          ["Data",date],["Hora",match.kickoff_time?.slice(0,5)??"Por definir"],["Pavilhão",pavilion?.name??"Por definir"],["Localidade",pavilion?.city??"—"],
          ["Resultado",resultLabel],["Estado",STATUS_LABELS[match.status]??match.status],["Duração de cada parte",clockResult.data?.regular_period_duration_seconds?Math.round(clockResult.data.regular_period_duration_seconds/60)+" min":"—"],["Períodos",clockResult.data?.number_of_periods?String(clockResult.data.number_of_periods):"2"],["Prolongamento",clockResult.data?.overtime_allowed?"Previsto":"Não previsto"],["Notas do jogo",match.notes??"—"]
        ] as [string,string][]},
        {title:"Síntese do desempenho coletivo",rows:[
          ["Classificação coletiva",teamRating?Number(teamRating.rating).toFixed(2)+"/10":"—"],
          ["Golos marcados",String(count(own,["goal","own_goal"]))],["Golos sofridos",opponentScore===null?String(count(own,["keeper_goal_conceded"])):String(opponentScore)],
          ["Substituições",String(substitutions.length)],["Remates adversários",String(count(opponent,["opponent_shot"]))],
          ["Cantos · foras · livres",count(own,["team_corner"])+ " · "+count(own,["team_kick_in"])+ " · "+count(own,["team_free_kick"])]
        ] as [string,string][]},
        {title:"Indicadores coletivos",table:{headers:["Ação","Núcleo · Certas / tentadas (%)"],rows:collectiveRows.map(row=>[row[0],row[1]])}},
        {title:"Componentes da avaliação coletiva",table:{headers:["Dimensão","Classificação","Interpretação"],rows:Object.entries(teamRating?.components??{}).map(([key,value])=>[({result:"Resultado",attack:"Ataque",defence:"Defesa",technique:"Execução técnica",discipline:"Disciplina",individual:"Contributo individual"} as Record<string,string>)[key]??key,Number(value).toFixed(2)+"/10","Avaliação automática"]) }},
        {title:"Cinco inicial",paragraphs:["Alinhamentos iniciais guardados para cada período do encontro."]},
        {title:"Cinco inicial · 1.ª parte",table:{headers:["Posição","Atleta"],rows:lineupRows(1)}},
        {title:"Cinco inicial · 2.ª parte",table:{headers:["Posição","Atleta"],rows:lineupRows(2)}},
        {title:"Utilização e participação",table:{headers:["Atleta","Minutos","Titular 1.ª","Titular 2.ª","Entradas / saídas","Rating"],rows:participationRows}},
        {title:"Posições e minutos",table:{headers:["Atleta","Posição","Tempo"],rows:positionMinuteRows}},
        {title:"Estatísticas individuais · jogadoras de campo",table:{headers:["Atleta","Golos / assist.","Passes certos / tent.","Dribles certos / tent."],rows:roleRows("field").map(row=>[row.name,row.goals+" / "+row.assists,row.passesGood+" / "+row.passes,row.dribblesGood+" / "+row.dribbles])}},
        {title:"Finalização e ações defensivas · campo",table:{headers:["Atleta","Remates enquadr. / tent.","Grandes oportunidades","Recuper. / ações defensivas"],rows:roleRows("field").map(row=>[row.name,row.shotsOn+" / "+row.shots,row.chancesGood+" / "+row.chances,row.recoveries+" / "+row.defensive])}},
        {title:"Disciplina e perdas · campo",table:{headers:["Atleta","Perdas","Faltas cometidas / sofridas","Erros · amarelos · vermelhos"],rows:roleRows("field").map(row=>[row.name,row.turnovers,row.fouls+" / "+row.foulsSuffered,row.errors+" · "+row.yellow+" · "+row.red])}},
        {title:"Estatísticas individuais · guarda-redes",table:{headers:["Guarda-redes","Defesas / golos sofridos","Reposições certas / tent.","Saídas certas / tent."],rows:roleRows("keeper").map(row=>[row.name,row.saves+" / "+row.conceded,row.distributionGood+" / "+row.distributions,row.exitGood+" / "+row.exits])}},
        {title:"Contributo ofensivo das guarda-redes",table:{headers:["Guarda-redes","Golos / assistências","Passes certos / tentados","Rating"],rows:roleRows("keeper").map(row=>[row.name,row.goals+" / "+row.assists,row.passesGood+" / "+row.passes,(ratings.find(item=>playerById.get(item.player_id)?.name===row.name)?.rating??null)===null?"—":Number(ratings.find(item=>playerById.get(item.player_id)?.name===row.name)?.rating).toFixed(2)+"/10"])}},
        {title:"Jogo de pés e disciplina · guarda-redes",table:{headers:["Guarda-redes","Jogo de pés certo / tent.","Faltas cometidas / sofridas","Amarelos · vermelhos"],rows:roleRows("keeper").map(row=>[row.name,row.footPlayGood+" / "+row.footPlay,row.fouls+" / "+row.foulsSuffered,row.yellow+" · "+row.red])}},
        {title:"Histórico de substituições",table:{headers:["Momento","Sai","Entra","Posição"],rows:substitutionRows}}
      ].filter(section=>!section.table||section.table.rows.length>0);
      if(!events.length&&!ratings.length&&!substitutions.length&&!lineups.length)sections.splice(2,sections.length-2,{title:"Registo estatístico",paragraphs:["Este jogo ainda não tem acontecimentos, alinhamentos, substituições ou estatísticas individuais registadas."]});
      await downloadClubPdf("Relatório de jogo",ownName+" vs "+opponentName+" · "+resultLabel,sections,fileName,{
        includeLogo:false,
        headerLogos:{homeUrl:clubLogoUrls[homeClubId]??"",awayUrl:clubLogoUrls[awayClubId]??""},
        externalLinks:match.video_url?[{label:"ABRIR VÍDEO COMPLETO NO YOUTUBE",url:match.video_url}]:[]
      });
    } catch (error) {
      console.error("Erro ao exportar jogo:",error);
      window.alert("Não foi possível gerar o relatório PDF do jogo. Tenta novamente.");
    }
  };

  if (selectedMatch && detailTab === "live") {
    return <MatchLiveCenter
      match={selectedMatch}
      homeName={sideLabel(selectedMatch,"home")}
      awayName={sideLabel(selectedMatch,"away")}
      players={players.filter(player=>player.status!=="arquivada").map(player=>({id:player.id,name:player.name,photoUrl:playerPhotoUrls[player.id],positions:player.positions??[]}))}
      calledUpIds={squadIds}
      emergencyGoalkeeperReplacementId={keeperReplacementId}
      advancedGoalkeeperId={advancedGoalkeeperId}
      canManage={canManage}
      onBack={async()=>{void load();const {data}=await supabase.from("competition_matches").select("id,competition_id,phase_id,group_id,round_number,match_date,kickoff_time,pavilion_id,home_participant_id,away_participant_id,home_is_own_team,away_is_own_team,home_score,away_score,status,created_by,created_at,updated_at,match_type,friendly_type,opponent_club_id,opponent_age_group,administrative_loss_side,statistics_recorded,video_url").eq("id",selectedMatch.id).single();if(data)void selectMatch({...data,notes:null} as Match);}}
      onMatchReset={()=>{setStartingByPeriod({1:[],2:[]});setPositionsByPeriod({});}}
    />;
  }
  if (selectedMatch) {
    const home = sideLabel(selectedMatch,"home");
    const away = sideLabel(selectedMatch,"away");
    const pavilion = pavilions.find((item) => item.id === selectedMatch.pavilion_id);
    const competition = selectedMatch.competition_id ? competitionById.get(selectedMatch.competition_id) : null;
    return <div className="content match-management match-detail-page">
      <button type="button" className="secondary-button match-detail-back" onClick={() => {setSelectedMatch(null);setSquadMatch(null);}}>← Voltar à lista de jogos</button>
      <header className="match-detail-header"><div><span className="eyebrow">FICHA INDIVIDUAL DO JOGO · {selectedMatch.match_type === "friendly" ? "AMIGÁVEL" : "OFICIAL"}</span><h2>{home} – {away}</h2><p>{formatDate(selectedMatch.match_date)}{selectedMatch.kickoff_time ? " · " + selectedMatch.kickoff_time.slice(0,5) : ""} · {pavilion?.name ?? "Pavilhão por definir"}</p>{competition && <p>{competition.name} · {competition.season_label}</p>}</div><div className="match-detail-score"><strong>{selectedMatch.home_score === null || selectedMatch.away_score === null ? "VS" : selectedMatch.home_score + " – " + selectedMatch.away_score}</strong><span>{selectedMatch.status==="completed"&&!selectedMatch.statistics_recorded?"Concluído · sem estatísticas":STATUS_LABELS[selectedMatch.status] ?? selectedMatch.status}</span><button type="button" className="secondary-button" onClick={() => void exportSelectedMatch(selectedMatch)}>↓ Exportar jogo</button></div></header>
      <nav className="match-detail-tabs" aria-label="Secções da ficha do jogo">{([["summary","Resumo"],["squad","Convocatória"],["live","Jogo ao vivo"],["stats","Estatísticas"]] as const).map(([tab,label]) => <button key={tab} type="button" className={detailTab===tab?"is-active":""} onClick={() => void changeDetailTab(tab)}>{label}</button>)}</nav>
      {detailTab === "summary" && <section className="match-detail-panel"><h3>Resumo do encontro</h3><div className="match-detail-facts match-summary-facts"><MatchSummaryEditableField label="Tipo" value={selectedMatch.match_type} displayValue={selectedMatch.match_type==="friendly"?"Amigável":"Oficial"} canEdit={false} onSave={async()=>{}}/><MatchSummaryEditableField label="Data" value={selectedMatch.match_date??""} displayValue={formatDate(selectedMatch.match_date)} canEdit={canManage} type="date" onSave={value=>saveMatchSummaryField("match_date",value)}/><MatchSummaryEditableField label="Hora" value={selectedMatch.kickoff_time?.slice(0,5)??""} displayValue={selectedMatch.kickoff_time?.slice(0,5)??"Por definir"} canEdit={canManage} type="time" onSave={value=>saveMatchSummaryField("kickoff_time",value)}/><MatchSummaryEditableField label="Pavilhão" value={selectedMatch.pavilion_id??""} displayValue={pavilion?.name??"Por definir"} canEdit={canManage} type="select" options={[{value:"",label:"Por definir"},...pavilionsForClubIds([sideClubId(selectedMatch,"home"),sideClubId(selectedMatch,"away")]).map(item=>({value:item.id,label:item.name+(item.city?" · "+item.city:"")}))]} onSave={value=>saveMatchSummaryField("pavilion_id",value)}/><MatchSummaryEditableField label="Estado" value={selectedMatch.status==="completed"&&!selectedMatch.statistics_recorded?"completed_without_statistics":selectedMatch.status} displayValue={selectedMatch.status==="completed"&&!selectedMatch.statistics_recorded?"Concluído · sem estatísticas":STATUS_LABELS[selectedMatch.status]??selectedMatch.status} canEdit={canManage} type="select" options={[...Object.entries(STATUS_LABELS).filter(([value])=>value!=="completed").map(([value,label])=>({value,label})),{value:"completed_without_statistics",label:"Concluído · sem estatísticas"},...(selectedMatch.statistics_recorded?[{value:"completed",label:"Concluído · registo estatístico finalizado"}]:[])]} onSave={value=>saveMatchSummaryField("status",value)}/><MatchSummaryEditableField label="Resultado" value={`${selectedMatch.home_score??""}:${selectedMatch.away_score??""}`} displayValue={selectedMatch.home_score===null||selectedMatch.away_score===null?"Por registar":selectedMatch.home_score+" – "+selectedMatch.away_score} canEdit={canManage} type="score" onSave={value=>saveMatchSummaryField("score",value)}/><MatchSummaryEditableField label="Vídeo do jogo" value={selectedMatch.video_url??""} displayValue={selectedMatch.video_url?"Abrir vídeo associado":"Sem vídeo associado"} canEdit={canManage} type="url" onSave={value=>saveMatchSummaryField("video_url",value)}/></div>{selectedMatch.match_type !== "friendly" && selectedMatch.notes && <div className="match-detail-notes"><h4>Notas</h4><p>{selectedMatch.notes}</p></div>}<div className="match-detail-shortcuts"><button className="primary-button" onClick={() => void changeDetailTab("squad")}>Preparar convocatória</button><button className="secondary-button" onClick={() => void changeDetailTab("live")}>Abrir jogo ao vivo</button></div></section>}
      {detailTab === "squad" && <section className="match-detail-panel match-squad-workspace">
        <div className="match-squad-hero">
          <div className="match-squad-hero-copy"><span className="eyebrow">PREPARAÇÃO DO ENCONTRO</span><h3>Convocatória</h3><p>Define as atletas chamadas e prepara a informação para a equipa técnica.</p></div>
          <div className="match-squad-hero-actions">
            <div className="match-squad-total"><strong>{players.filter(player=>player.status!=="arquivada"&&squadStatuses[player.id]==="called_up").length}</strong><span>ATLETAS CONVOCADAS</span></div>
            <button type="button" className="match-squad-export-button" onClick={()=>exportSelectedSquad(selectedMatch)} disabled={squadLoading}><span aria-hidden="true">↓</span><span><strong>Exportar convocatória</strong><small>Documento PDF</small></span></button>
          </div>
        </div>
        <div className="match-squad-progress"><div><span>Convocatória</span><strong>{players.filter(player=>player.status!=="arquivada"&&squadStatuses[player.id]==="called_up").length} convocadas</strong></div><div className="match-squad-progress-track"><i style={{width:Math.min(100,squadIds.length/5*100)+"%"}}/></div></div>
        <section className="match-squad-section match-squad-logistics">
          <div className="match-squad-section-heading"><div><h4>Logística da equipa</h4><p>Horários e locais de encontro para incluir no PDF.</p></div><span className="match-squad-logistics-tag">INFORMAÇÃO DO JOGO</span></div>
          <div className="match-squad-logistics-grid">
            <div className="match-squad-logistics-group"><div className="match-squad-logistics-group-title"><span className="match-squad-logistics-icon match-squad-logistics-icon-meeting" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M19 10.1c0 5-7 11-7 11s-7-6-7-11a7 7 0 1 1 14 0Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/><circle cx="12" cy="10" r="2.4" stroke="currentColor" strokeWidth="1.8"/></svg></span><div><strong>Concentração</strong><small>Onde e quando a equipa se reúne</small></div></div><label><span>Local</span><input type="text" value={meetingLocation} onChange={event=>setMeetingLocation(event.target.value)} placeholder="Ex.: Pavilhão / sede" disabled={!canManage}/></label><label><span>Hora</span><input type="time" value={meetingTime} onChange={event=>setMeetingTime(event.target.value)} disabled={!canManage}/></label></div>
            <div className="match-squad-logistics-group"><div className="match-squad-logistics-group-title"><span className="match-squad-logistics-icon match-squad-logistics-icon-van" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M3 7.5h11.5v10H3zM14.5 11h3.2l3.3 3.2v3.3h-6.5z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/><path d="M17 11v3.5h4M7 17.5a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6ZM17.5 17.5a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></span><div><strong>Carrinha</strong><small>Local e hora de partida</small></div></div><label><span>Local</span><input type="text" value={vanLocation} onChange={event=>setVanLocation(event.target.value)} placeholder="Ex.: Sede do Núcleo" disabled={!canManage}/></label><label><span>Hora</span><input type="time" value={vanTime} onChange={event=>setVanTime(event.target.value)} disabled={!canManage}/></label></div>
          </div>
        </section>
        {squadLoading ? <p className="empty-state">A carregar convocatória…</p> : <>
          <section className="match-squad-section">
            <div className="match-squad-section-heading"><div><h4>Plantel</h4><p>Marca uma única situação para cada atleta.</p></div><span>{players.filter(player=>player.status!=="arquivada").length} atletas</span></div>
            <div className="match-squad-table" role="table" aria-label="Estado das atletas para o jogo">
              <div className="match-squad-table-head" role="row"><span role="columnheader">Atleta</span><span role="columnheader">Convocação para este jogo</span></div>
              {players.filter(player=>player.status!=="arquivada").map(player=><div className="match-squad-table-row" role="row" key={player.id}>
                <div className="match-squad-status-player" role="cell">{playerPhotoUrls[player.id] ? <img className="match-squad-pick-avatar match-squad-pick-photo" src={playerPhotoUrls[player.id]} alt={`Fotografia de ${player.name}`} /> : <span className="match-squad-pick-avatar match-squad-pick-placeholder" aria-label="Sem fotografia"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.7-3.5 3.2-5.3 7-5.3s6.3 1.8 7 5.3"/></svg></span>}<strong>{player.name}</strong></div>
                <div className="match-squad-status-options" role="radiogroup" aria-label={"Situação de "+player.name}>
                  {([{value:"called_up",label:"Convocada",symbol:"✓"},{value:"not_called",label:"Não convocada",symbol:"–"},{value:"injured",label:"Lesionada",symbol:"+"}] as const).map(option=><label className={"match-squad-status-option status-"+option.value+(squadStatusExplicit[player.id]&&squadStatuses[player.id]===option.value?" is-active":"")} key={option.value}><input type="radio" name={"squad-status-"+player.id} value={option.value} checked={Boolean(squadStatusExplicit[player.id])&&squadStatuses[player.id]===option.value} disabled={!canManage} onChange={()=>{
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
              <label className="match-squad-role-card match-squad-role-keeper">
                <span className="match-squad-role-icon" aria-hidden="true">GR+</span>
                <span className="match-squad-role-copy"><strong>GR avançada</strong><small>Assume a baliza temporariamente, mas mantém as ações de jogadora de campo</small></span>
                <select aria-label="Selecionar guarda-redes avançada" disabled={!canManage} value={advancedGoalkeeperId} onChange={event=>setAdvancedGoalkeeperId(event.target.value)}><option value="">Não definida</option>{players.filter(player=>squadStatuses[player.id]==="called_up").map(player=><option key={player.id} value={player.id}>{player.name}</option>)}</select>
              </label>
            </div>
          </section>
          <section className="match-squad-section match-squad-staff-section">
            <div className="match-squad-section-heading"><div><h4>Staff que acompanha a equipa</h4><p>Seleciona os elementos do Staff presentes neste encontro.</p></div><span>{squadStaffIds.length} selecionados</span></div>
            {staffMembers.length===0 ? <p className="match-squad-empty">Não existem elementos do Staff com estado Ativo.</p> : <div className="match-squad-staff-list">
              {staffMembers.slice().sort((a,b)=>staffRoleRank(a)-staffRoleRank(b)||a.name.localeCompare(b.name,"pt-PT")).map(member=><label className={"match-squad-staff-option"+(squadStaffIds.includes(member.id)?" is-selected":"")} key={member.id}>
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
      {detailTab === "stats" && <section className="match-detail-panel"><h3>Estatísticas do encontro</h3><p>Estatísticas coletivas e individuais da nossa equipa. Não são recolhidas estatísticas detalhadas do adversário.</p><MatchStatisticsPanel matchId={selectedMatch.id} players={players.map(player=>({id:player.id,name:player.name}))} canManage={canManage}/></section>}
    </div>;
  }

  return <div className="content match-management">
    <div className="staff-heading">
      <div><h2>Jogos</h2><p>Todos os encontros da equipa, com separação clara entre jogos oficiais e amigáveis.</p></div>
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
              <span className={"match-card-status status-" + match.status}><i aria-hidden="true"/>{match.status==="completed"&&!match.statistics_recorded?"Concluído · sem estatísticas":STATUS_LABELS[match.status] ?? match.status}</span>

            </div>
            <div className="match-management-card-score">
              <div className="match-management-team">
                <span className={"match-management-team-crest"+(match.home_is_own_team?" match-management-team-crest-own":"")+(home.toLocaleLowerCase("pt-PT").includes("avisenses")?" match-management-team-crest-avisenses":"")}>{homeLogo ? <img src={homeLogo} alt={home + " — logótipo"} loading="lazy"/> : <b>{home.slice(0,2).toLocaleUpperCase("pt-PT")}</b>}</span>
                <strong>{home}</strong>
                {match.match_type === "friendly" && !match.home_is_own_team && <small>{opponent?.city || ""} · {match.opponent_age_group}</small>}
              </div>
              <div className="match-management-score-block">
                <b>{scoreAvailable ? match.home_score + " – " + match.away_score : "VS"}</b>
                <small>{scoreAvailable ? "RESULTADO" : "PRÓXIMO JOGO"}</small>
              </div>
              <div className="match-management-team">
                <span className={"match-management-team-crest"+(match.away_is_own_team?" match-management-team-crest-own":"")+(away.toLocaleLowerCase("pt-PT").includes("avisenses")?" match-management-team-crest-avisenses":"")}>{awayLogo ? <img src={awayLogo} alt={away + " — logótipo"} loading="lazy"/> : <b>{away.slice(0,2).toLocaleUpperCase("pt-PT")}</b>}</span>
                <strong>{away}</strong>
                {match.match_type === "friendly" && !match.away_is_own_team && <small>{opponent?.city || ""} · {match.opponent_age_group}</small>}
              </div>
            </div>
            <div className="match-management-card-footer">
              <span><i aria-hidden="true">◷</i>{formatDate(match.match_date)}{match.kickoff_time ? " · " + match.kickoff_time.slice(0,5) : ""}</span>
              <span><i aria-hidden="true">⌖</i>{pavilion ? pavilion.name + (pavilion.city ? " · " + pavilion.city : "") : "Pavilhão por definir"}</span>
              <button type="button" className="primary-button match-open-detail" onClick={() => void selectMatch(match)}>Abrir ficha do jogo <span aria-hidden="true">→</span></button>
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
            <section className="match-squad-section match-squad-logistics">
          <div className="match-squad-section-heading"><div><h3>Logística da equipa</h3><p>Horários e locais de encontro para incluir no PDF.</p></div><span className="match-squad-logistics-tag">INFORMAÇÃO DO JOGO</span></div>
          <div className="match-squad-logistics-grid">
            <div className="match-squad-logistics-group"><div className="match-squad-logistics-group-title"><span aria-hidden="true">⌖</span><div><strong>Concentração</strong><small>Onde e quando a equipa se reúne</small></div></div><label><span>Local</span><input type="text" value={meetingLocation} onChange={event=>setMeetingLocation(event.target.value)} placeholder="Ex.: Pavilhão / sede" disabled={!canManage}/></label><label><span>Hora</span><input type="time" value={meetingTime} onChange={event=>setMeetingTime(event.target.value)} disabled={!canManage}/></label></div>
            <div className="match-squad-logistics-group"><div className="match-squad-logistics-group-title"><span aria-hidden="true">▰</span><div><strong>Carrinha</strong><small>Local e hora de partida</small></div></div><label><span>Local</span><input type="text" value={vanLocation} onChange={event=>setVanLocation(event.target.value)} placeholder="Ex.: Sede do Núcleo" disabled={!canManage}/></label><label><span>Hora</span><input type="time" value={vanTime} onChange={event=>setVanTime(event.target.value)} disabled={!canManage}/></label></div>
          </div>
        </section>
            {([1,2] as const).map((period) => <section className="match-squad-section" key={period}>
              <div className="match-squad-section-heading"><h3>{period === 1 ? "Cinco inicial · 1.ª parte" : "Cinco inicial · 2.ª parte"}</h3><span>{startingByPeriod[period].length}/5</span></div>
              <div className="match-squad-starters">{squadIds.map((id) => {
                const player=players.find((item) => item.id === id); if(!player) return null;
                const selected=startingByPeriod[period].includes(id);
                return <div className="match-squad-starter-row" key={id}><label><input type="checkbox" checked={selected} onChange={(event) => setStartingByPeriod((current) => ({...current,[period]:event.target.checked ? current[period].length < 5 ? [...current[period],id] : current[period] : current[period].filter((value) => value !== id)}))}/><span>{player.name}</span></label>{selected && <select value={positionsByPeriod[period + ":" + id] ?? ""} onChange={(event) => setPositionsByPeriod((current) => ({...current,[period + ":" + id]:event.target.value}))} aria-label={"Posição de " + player.name}><option value="">Posição</option>{["GR","Fixo","Ala","Pivot"].filter(position => position !== "GR" || player.positions?.[0] === "GR" || player.id === keeperReplacementId || player.id === advancedGoalkeeperId).map((position) => <option key={position} value={position}>{position === "GR" ? "Guarda-Redes" : position}</option>)}</select>}</div>;
              })}</div>
            </section>)}
          </>}
          {squadError && <p className="form-error" role="alert">{squadError}</p>}
          {squadNotice && <p className="club-notice" role="status">{squadNotice}</p>}
        </div>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setSquadMatch(null)} disabled={squadSaving}>Fechar</button><button type="button" className="primary-button" onClick={() => void saveSquad()} disabled={squadSaving || squadLoading}>{squadSaving ? "A guardar…" : "Guardar convocatória"}</button></div>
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
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="modal-actions competition-match-form-actions"><button type="button" className="secondary-button" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : "Registar amigável"}</button></div>
        </form>
      </section>
    </div>}
  </div>;
}
