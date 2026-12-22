import { useEffect, useId, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { seasonLabelFromDate } from "./matchRatings";
import { recalculateCompletedMatchRatings } from "./recalculateMatchRatings";

type MatchRow = { id: string; match_date: string | null; home_score: number | null; away_score: number | null; home_is_own_team: boolean; away_is_own_team: boolean; match_type: "official" | "friendly"; status: string; opponent_club_id: string | null; home_participant_id: string | null; away_participant_id: string | null };
type ClubRow = { id:string; name:string; short_name:string|null; logo_path:string|null };
type ParticipantRow = { id:string; club_id:string };
type SquadRow = { match_id: string; player_id: string; status: "called_up" | "not_called" | "injured" };
type EventRow = { match_id: string; team_side: string; player_id: string | null; event_type: string; period: number; minute: number; second: number };
type SubstitutionRow={match_id:string;player_out_id:string;player_in_id:string;position_slot:string|null;period:number;minute:number;second:number};
type LineupRow={match_id:string;player_id:string;period:number;position:string;is_starting:boolean};
type RatingRow = { match_id: string; player_id: string; season_label: string; rating: number | null; minutes_played: number; goals: number; assists: number; goals_conceded: number; stats: Record<string, number> | null; is_starting: boolean; substitute_appearances: number; position_minutes: Record<string, number> | null };
type TeamRating = { match_id: string; rating: number; components: Record<string, number> | null };
type PlayerRow = { id: string; name: string; positions: string[] | null };
type TrainingAttendanceRow = { player_id: string; session_id: string; status: "present" | "absent" | "injured" | "excused"; rpe: number | null };
type TrainingSessionRow = { id: string; session_date: string; session_number: number | null };
type PossessionRow = { match_id: string; team_side: string; start_minute: number; start_second: number; end_minute: number | null; end_second: number | null };
type PositionRow = { match_id: string; player_id: string; position: string; position_slot: string | null; start_minute: number; start_second: number; end_minute: number | null; end_second: number | null };
type Tab = "overview" | "players" | "goalkeepers" | "positions" | "evolution" | "matches" | "convocations" | "training";

const count = (rows: EventRow[], types: string[]) => rows.filter(row => types.includes(row.event_type)).length;
const pct = (n: number, d: number) => d ? Math.round(n / d * 100) : null;
const fmt = (n: number) => new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 1 }).format(n);

function AverageTotalCell({ average, total, unit = "", games }: { average: number | null; total: number; unit?: string; games?: number }) { return <td className="analysis-average-total-cell"><strong>{average === null ? "—" : fmt(average) + unit}</strong><small>Total: {fmt(total)}{unit}{games !== undefined ? " · " + games + " jogos" : ""}</small></td>; }
function StatCard({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return <article className="advanced-stat-card"><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</article>;
}
function LineChart({ title, items }: { title: string; items: { label: string; value: number; detail?: string }[] }) {
  const gradientId=useId().replace(/:/g,"");
  const width=Math.max(440,items.length*58);
  const height=210;
  const left=42,right=width-18,top=22,bottom=158;
  const max=Math.max(1,...items.map(item=>item.value));
  const min=Math.min(0,...items.map(item=>item.value));
  const range=Math.max(1,max-min);
  const points=items.map((item,index)=>({
    x:items.length===1?(left+right)/2:left+(right-left)*index/Math.max(1,items.length-1),
    y:bottom-(item.value-min)/range*(bottom-top),
    ...item
  }));
  const line=points.map(point=>point.x+","+point.y).join(" ");
  const area=points.length>1 ? `M ${points[0].x} ${bottom} L ${line.replaceAll(" ", " L ")} L ${points[points.length-1].x} ${bottom} Z` : "";
  const labelStep=Math.max(1,Math.ceil(items.length/7));
  return <section className="advanced-chart-card advanced-line-chart-card">
    <div className="advanced-line-chart-heading"><h3>{title}</h3><span>{items.length} jogos</span></div>
    {items.length===0 ? <p className="advanced-stat-empty">Ainda não existem dados suficientes.</p>
    : <div className="advanced-line-chart-scroll"><svg className="advanced-line-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title+" jogo a jogo"}>
      <defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity=".24"/><stop offset="100%" stopColor="var(--accent)" stopOpacity="0"/></linearGradient></defs>
      {[0,1,2,3].map(step=>{const y=top+(bottom-top)*step/3;const value=max-range*step/3;return <g key={step}><line x1={left} y1={y} x2={right} y2={y} className="advanced-line-grid"/><text x={left-9} y={y+4} textAnchor="end" className="advanced-line-axis-label">{fmt(value)}</text></g>;})}
      {area&&<path d={area} fill={`url(#${gradientId})`} className="advanced-line-area"/>}
      {points.length>1&&<polyline points={line} className="advanced-line-series"/>}
      {points.map((point,index)=><g key={index}><title>{point.detail??point.label}: {fmt(point.value)}</title><circle cx={point.x} cy={point.y} r="4" className="advanced-line-point"/>{(index%labelStep===0||index===points.length-1)&&<text x={point.x} y={bottom+23} textAnchor="middle" className="advanced-line-axis-label">{point.label}</text>}</g>)}
    </svg></div>}
  </section>;
}
const csvCell = (value: string | number) => '"' + String(value).replaceAll('"', '""') + '"';

export function SportsStatisticsDashboard({ canManage = false }: { canManage?: boolean }) {
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [opponentEvents, setOpponentEvents] = useState<EventRow[]>([]);
  const [substitutions,setSubstitutions]=useState<SubstitutionRow[]>([]);
  const [lineups,setLineups]=useState<LineupRow[]>([]);
  const [squadRows,setSquadRows]=useState<SquadRow[]>([]);
  const [ratings, setRatings] = useState<RatingRow[]>([]);
  const [teamRatings, setTeamRatings] = useState<TeamRating[]>([]);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [opponents, setOpponents] = useState<Record<string,{name:string;logoUrl:string}>>({});
  const [possession, setPossession] = useState<PossessionRow[]>([]);
  const [positionPeriods, setPositionPeriods] = useState<PositionRow[]>([]);
  const [trainingAttendance, setTrainingAttendance] = useState<TrainingAttendanceRow[]>([]);
  const [trainingSessions, setTrainingSessions] = useState<TrainingSessionRow[]>([]);
  const [season, setSeason] = useState("all");
  const [kind, setKind] = useState<"all" | "official" | "friendly">("all");
  const [tab, setTab] = useState<Tab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setError("");
      try {
        if (canManage) await recalculateCompletedMatchRatings();
        const [matchResult, playerResult, trainingAttendanceResult] = await Promise.all([
          supabase.from("competition_matches").select("id,match_date,home_score,away_score,home_is_own_team,away_is_own_team,match_type,status,opponent_club_id,home_participant_id,away_participant_id").or("home_is_own_team.eq.true,away_is_own_team.eq.true").eq("status", "completed").order("match_date", { ascending: true }),
          supabase.from("players").select("id,name,positions").neq("status", "arquivada").order("name"),
          supabase.from("training_attendance").select("player_id,session_id,status,rpe")
        ]);
        if (matchResult.error) throw matchResult.error;
        if (playerResult.error) throw playerResult.error;
        if (trainingAttendanceResult.error && trainingAttendanceResult.error.code !== "42P01") throw trainingAttendanceResult.error;
        const trainingRows = (trainingAttendanceResult.data ?? []) as TrainingAttendanceRow[];
        const trainingSessionIds = [...new Set(trainingRows.map(row => row.session_id))];
        let trainingSessionRows: TrainingSessionRow[] = [];
        if (trainingSessionIds.length) {
          const trainingSessionResult = await supabase.from("training_sessions").select("id,session_date,session_number").in("id", trainingSessionIds);
          if (trainingSessionResult.error && trainingSessionResult.error.code !== "42P01") throw trainingSessionResult.error;
          trainingSessionRows = (trainingSessionResult.data ?? []) as TrainingSessionRow[];
        }
        const matchRows = (matchResult.data ?? []) as MatchRow[];
        const [clubResult,participantResult] = await Promise.all([
          supabase.from("clubs").select("id,name,short_name,logo_path"),
          supabase.from("competition_participants").select("id,club_id")
        ]);
        if(clubResult.error)throw clubResult.error;
        if(participantResult.error)throw participantResult.error;
        const clubRows=(clubResult.data??[]) as ClubRow[];
        const clubMap=new Map(clubRows.map(club=>[club.id,club]));
        const participantMap=new Map(((participantResult.data??[]) as ParticipantRow[]).map(row=>[row.id,row.club_id]));
        const opponentClubIds=[...new Set(matchRows.map(match=>{
          const participantId=match.home_is_own_team?match.away_participant_id:match.home_participant_id;
          return match.opponent_club_id??(participantId?participantMap.get(participantId):null);
        }).filter((id):id is string=>Boolean(id)))];
        const opponentClubs=clubRows.filter(club=>opponentClubIds.includes(club.id));
        const logoEntries=await Promise.all(opponentClubs.filter(club=>club.logo_path).map(async club=>{
          const {data,error}=await supabase.storage.from("profile-photos").createSignedUrl(club.logo_path as string,3600);
          if(error){console.warn("Logótipo do adversário indisponível:",error.message);return [club.id,""] as const;}
          return [club.id,data.signedUrl] as const;
        }));
        const logoMap=new Map(logoEntries);
        const opponentMap:Record<string,{name:string;logoUrl:string}>={};
        matchRows.forEach(match=>{
          const participantId=match.home_is_own_team?match.away_participant_id:match.home_participant_id;
          const clubId=match.opponent_club_id??(participantId?participantMap.get(participantId):null);
          const club=clubId?clubMap.get(clubId):null;
          opponentMap[match.id]={name:club?.short_name||club?.name||"Adversário",logoUrl:club?.logo_path?logoMap.get(club.id)??"":""};
        });
        const ids = matchRows.map(match => match.id);
        let eventRows: EventRow[] = [], opponentEventRows: EventRow[] = [], ratingRows: RatingRow[] = [], teamRows: TeamRating[] = [], possessionRows: PossessionRow[] = [], positionRows: PositionRow[] = [], substitutionRows:SubstitutionRow[]=[], squadStatusRows:SquadRow[]=[], lineupRows:LineupRow[]=[];
        if (ids.length) {
          const [eventResult, ratingResult, teamResult, possessionResult, positionResult, substitutionResult, squadResult, lineupResult] = await Promise.all([
            supabase.from("match_events").select("match_id,team_side,player_id,event_type,period,minute,second").in("match_id", ids),
            supabase.from("match_player_ratings").select("match_id,player_id,season_label,rating,minutes_played,goals,assists,goals_conceded,stats,is_starting,substitute_appearances,position_minutes").in("match_id", ids),
            supabase.from("match_team_ratings").select("match_id,rating,components").in("match_id", ids),
            supabase.from("match_possession_segments").select("match_id,team_side,start_minute,start_second,end_minute,end_second").in("match_id", ids),
            supabase.from("match_player_position_periods").select("match_id,player_id,position,position_slot,start_minute,start_second,end_minute,end_second").in("match_id", ids),
            supabase.from("match_substitutions").select("match_id,player_out_id,player_in_id,position_slot,period,minute,second").in("match_id",ids).order("period").order("minute").order("second"),
            supabase.from("match_squad").select("match_id,player_id,status").in("match_id",ids),
            supabase.from("match_lineups").select("match_id,player_id,period,position,is_starting").in("match_id",ids).eq("period",2)
          ]);
          for (const result of [eventResult, ratingResult, teamResult, possessionResult, positionResult, substitutionResult, squadResult, lineupResult]) if (result.error && result.error.code !== "42P01") throw result.error;
          const allEventRows = (eventResult.data ?? []) as EventRow[];
          eventRows = allEventRows.filter(row => row.team_side === "own");
          opponentEventRows = allEventRows.filter(row => row.team_side === "opponent");
          ratingRows = (ratingResult.data ?? []) as RatingRow[];
          teamRows = (teamResult.data ?? []) as TeamRating[];
          possessionRows = (possessionResult.data ?? []) as PossessionRow[];
          positionRows = (positionResult.data ?? []) as PositionRow[];
          substitutionRows = (substitutionResult.data ?? []) as SubstitutionRow[];
          squadStatusRows = (squadResult.data ?? []) as SquadRow[];
          lineupRows = (lineupResult.data ?? []) as LineupRow[];
        }
        if (active) {
          setMatches(matchRows); setPlayers((playerResult.data ?? []) as PlayerRow[]); setOpponents(opponentMap); setEvents(eventRows); setOpponentEvents(opponentEventRows);
          setRatings(ratingRows); setTeamRatings(teamRows); setPossession(possessionRows); setPositionPeriods(positionRows);setSubstitutions(substitutionRows);setSquadRows(squadStatusRows);
          setTrainingAttendance(trainingRows); setTrainingSessions(trainingSessionRows); setLineups(lineupRows);
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar as estatísticas.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [canManage]);

  const seasons = useMemo(() => [...new Set(matches.map(match => seasonLabelFromDate(match.match_date)))].sort((a, b) => b.localeCompare(a)), [matches]);
  const filteredMatches = useMemo(() => matches.filter(match => (season === "all" || seasonLabelFromDate(match.match_date) === season) && (kind === "all" || match.match_type === kind)), [matches, season, kind]);
  const matchIds = useMemo(() => new Set(filteredMatches.map(match => match.id)), [filteredMatches]);
  const filteredEvents = useMemo(() => events.filter(event => matchIds.has(event.match_id)), [events, matchIds]);
  const filteredOpponentEvents = useMemo(() => opponentEvents.filter(event => matchIds.has(event.match_id)), [opponentEvents, matchIds]);
  const recordedStatsMatchIds = useMemo(() => new Set(filteredEvents.map(event => event.match_id)), [filteredEvents]);
  const recordedStatsMatches = filteredMatches.filter(match => recordedStatsMatchIds.has(match.id));
  const eventAverage = (types: string[], rows: EventRow[] = filteredEvents) => recordedStatsMatchIds.size ? fmt(count(rows, types) / (rows === filteredEvents ? recordedStatsMatchIds.size : new Set(rows.map(row=>row.match_id)).size)) : "—";
  const opponentShotTotal = count(filteredOpponentEvents, ["opponent_shot"]);
  const opponentShotMatches = new Set(filteredOpponentEvents.filter(row => row.event_type === "opponent_shot").map(row => row.match_id)).size;
  const filteredRatings = useMemo(() => ratings.filter(rating => matchIds.has(rating.match_id)), [ratings, matchIds]);
  const filteredTeamRatings = useMemo(() => teamRatings.filter(rating => matchIds.has(rating.match_id)), [teamRatings, matchIds]);
  const filteredPossession = useMemo(() => possession.filter(row => matchIds.has(row.match_id)), [possession, matchIds]);
  const filteredPositions = useMemo(() => positionPeriods.filter(row => matchIds.has(row.match_id)), [positionPeriods, matchIds]);
  const filteredLineups=useMemo(()=>lineups.filter(row=>matchIds.has(row.match_id)&&row.period===2&&row.is_starting),[lineups,matchIds]);
  const filteredSubstitutions=useMemo(()=>substitutions.filter(row=>matchIds.has(row.match_id)),[substitutions,matchIds]);
  const secondHalfFiveByPlayer=useMemo(()=>{const byPlayer=new Map<string,Set<string>>();filteredLineups.forEach(row=>{const set=byPlayer.get(row.player_id)??new Set<string>();set.add(row.match_id);byPlayer.set(row.player_id,set);});return byPlayer;},[filteredLineups]);
  const filteredSquadRows=useMemo(()=>squadRows.filter(row=>matchIds.has(row.match_id)),[squadRows,matchIds]);
  const convocationMetrics=useMemo(()=>{const totals={calledUp:0,notCalled:0,injured:0};const byPlayer=new Map<string,{calledUp:number;notCalled:number;injured:number}>();const byMatch=new Map<string,{calledUp:number;notCalled:number;injured:number}>();const uniqueRows=[...new Map(filteredSquadRows.filter(row=>["called_up","not_called","injured"].includes(row.status)).map(row=>[`${row.match_id}:${row.player_id}`,row] as const)).values()];uniqueRows.forEach(row=>{const key=row.status==="called_up"?"calledUp":row.status==="not_called"?"notCalled":"injured";totals[key]++;const player=byPlayer.get(row.player_id)??{calledUp:0,notCalled:0,injured:0};player[key]++;byPlayer.set(row.player_id,player);const match=byMatch.get(row.match_id)??{calledUp:0,notCalled:0,injured:0};match[key]++;byMatch.set(row.match_id,match);});return {totals,byPlayer,byMatch,recordedMatches:byMatch.size,records:totals.calledUp+totals.notCalled+totals.injured};},[filteredSquadRows]);
  const trainingSessionMap = useMemo(() => new Map(trainingSessions.map(row => [row.id, row])), [trainingSessions]);
  const filteredTrainingAttendance = useMemo(() => trainingAttendance.filter(row => {
    const session = trainingSessionMap.get(row.session_id);
    return session && (season === "all" || seasonLabelFromDate(session.session_date) === season);
  }), [trainingAttendance, trainingSessionMap, season]);
  const trainingMetricsByPlayer = useMemo(() => {
    const map = new Map<string, { present: number; absent: number; injured: number; excused: number; recorded: number; rpeTotal: number; rpeCount: number }>();
    filteredTrainingAttendance.forEach(row => {
      const value = map.get(row.player_id) ?? { present: 0, absent: 0, injured: 0, excused: 0, recorded: 0, rpeTotal: 0, rpeCount: 0 };
      value[row.status]++; value.recorded++;
      if (row.status === "present" && row.rpe !== null) { value.rpeTotal += Number(row.rpe); value.rpeCount++; }
      map.set(row.player_id, value);
    });
    return map;
  }, [filteredTrainingAttendance]);
  const teamTrainingMetrics = useMemo(() => {
    const rows = [...trainingMetricsByPlayer.values()];
    const present = rows.reduce((sum, row) => sum + row.present, 0);
    const recorded = rows.reduce((sum, row) => sum + row.recorded, 0);
    const rpeCount = rows.reduce((sum, row) => sum + row.rpeCount, 0);
    const rpeTotal = rows.reduce((sum, row) => sum + row.rpeTotal, 0);
    return { present, recorded, rate: recorded ? Math.round(present / recorded * 100) : null, averageRpe: rpeCount ? rpeTotal / rpeCount : null };
  }, [trainingMetricsByPlayer]);
  const hasEventData = filteredEvents.length > 0;
  const hasOpponentEventData = filteredOpponentEvents.length > 0;
  const played = filteredMatches.filter(match => match.home_score !== null && match.away_score !== null);
  const outcomes = played.reduce((totals, match) => {
    const own = match.home_is_own_team ? match.home_score! : match.away_score!;
    const opponent = match.home_is_own_team ? match.away_score! : match.home_score!;
    if (own > opponent) totals.wins++; else if (own === opponent) totals.draws++; else totals.losses++;
    totals.goalsFor += own; totals.goalsAgainst += opponent;
    return totals;
  }, { wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 });
  const shots = count(filteredEvents, ["shot_on_target", "shot_off_target", "shot_post", "shot_blocked"]);
  const shotsOn = count(filteredEvents, ["shot_on_target"]);
  const passAttempts = count(filteredEvents, ["pass_success", "pass_failed"]);
  const passSuccess = count(filteredEvents, ["pass_success"]);
  const chanceAttempts = count(filteredEvents, ["big_chance_converted", "big_chance_missed"]);
  const chancesWon = count(filteredEvents, ["big_chance_converted"]);
  const dribbleAttempts = count(filteredEvents, ["dribble_success", "dribble_failed"]);
  const dribbleSuccess = count(filteredEvents, ["dribble_success"]);
  const possessionTotals = filteredPossession.reduce((totals, row) => {
    if (row.end_minute === null || row.end_second === null) return totals;
    const seconds = Math.max(0, row.end_minute * 60 + row.end_second - row.start_minute * 60 - row.start_second);
    if (row.team_side === "own") totals.own += seconds; else totals.opponent += seconds;
    return totals;
  }, { own: 0, opponent: 0 });
  const possessionPct = possessionTotals.own + possessionTotals.opponent ? Math.round(possessionTotals.own / (possessionTotals.own + possessionTotals.opponent) * 100) : null;
  const averageTeamRating = filteredTeamRatings.length ? filteredTeamRatings.reduce((sum, row) => sum + Number(row.rating || 0), 0) / filteredTeamRatings.length : null;
  const teamComponentAverages = ["result", "attack", "defence", "technique", "discipline", "individual"].map(key => ({ label: key === "result" ? "Resultado" : key === "attack" ? "Ataque" : key === "defence" ? "Defesa" : key === "technique" ? "Execução técnica" : key === "discipline" ? "Disciplina" : "Avaliações individuais", value: filteredTeamRatings.filter(row => row.components && typeof row.components[key] === "number").length ? filteredTeamRatings.reduce((sum, row) => sum + Number(row.components?.[key] || 0), 0) / filteredTeamRatings.filter(row => row.components && typeof row.components[key] === "number").length : null })).filter(row => row.value !== null);
  const keeperEventTypes = ["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved","keeper_distribution_success","keeper_distribution_failed","keeper_exit_success","keeper_exit_failed","keeper_foot_play_success","keeper_foot_play_failed","keeper_goal_conceded"];
  const primaryGoalkeeperIds = new Set(filteredEvents.filter(event => event.player_id !== null && keeperEventTypes.includes(event.event_type)).map(event => event.player_id!));
  const keeperSaves = filteredEvents.filter(event => event.player_id !== null && primaryGoalkeeperIds.has(event.player_id) && ["keeper_save_incomplete", "keeper_save_complete", "keeper_difficult_save", "keeper_big_chance_saved"].includes(event.event_type)).length;
  const goalsConcededByKeepers = filteredEvents.filter(event => event.player_id !== null && primaryGoalkeeperIds.has(event.player_id) && event.event_type === "keeper_goal_conceded").length;
  const yellowCards = count(filteredEvents, ["yellow_card"]), redCards = count(filteredEvents, ["red_card"]);
  const playerMap = useMemo(() => new Map(players.map(player => [player.id, player.name])), [players]);
  const playerTotals = useMemo(() => {
    const map = new Map<string, { id: string; name: string; games: number; minutes: number; goals: number; assists: number; ratingTotal: number; ratedGames: number; starts: number; substituteEntries: number; conceded: number }>();
    filteredRatings.forEach(row => {
      const current = map.get(row.player_id) ?? { id: row.player_id, name: playerMap.get(row.player_id) ?? "Atleta", games: 0, minutes: 0, goals: 0, assists: 0, ratingTotal: 0, ratedGames: 0, starts: 0, substituteEntries: 0, conceded: 0 };
      current.games++; current.minutes += Number(row.minutes_played) || 0; current.goals += Number(row.goals) || 0; current.assists += Number(row.assists) || 0;
      if (row.rating !== null && Number.isFinite(Number(row.rating))) { current.ratingTotal += Number(row.rating); current.ratedGames++; } current.starts += row.is_starting ? 1 : 0;
      current.substituteEntries += Number(row.substitute_appearances) || 0; current.conceded += Number(row.goals_conceded) || 0;
      map.set(row.player_id, current);
    });
    filteredEvents.forEach(event => {
      if (!event.player_id || filteredRatings.some(rating => rating.match_id === event.match_id && rating.player_id === event.player_id)) return;
      const current = map.get(event.player_id) ?? { id: event.player_id, name: playerMap.get(event.player_id) ?? "Atleta", games: 0, minutes: 0, goals: 0, assists: 0, ratingTotal: 0, ratedGames: 0, starts: 0, substituteEntries: 0, conceded: 0 };
      if (event.event_type === "goal") current.goals++;
      if (event.event_type === "assist") current.assists++;
      map.set(event.player_id, current);
    });
    return [...map.values()];
  }, [filteredRatings, filteredEvents, playerMap]);
  const leaders = [...playerTotals].sort((a, b) => b.goals - a.goals || b.assists - a.assists);
  const goalkeeperPlayers = players.filter(player => player.positions?.includes("GR") || primaryGoalkeeperIds.has(player.id));
  const keeperLeaders = goalkeeperPlayers.map(player => {
    const ownRatings = filteredRatings.filter(row => row.player_id === player.id);
    const ownEvents = filteredEvents.filter(event => event.player_id === player.id);
    const stat = (keys: string[]) => ownRatings.reduce((sum, row) => sum + keys.reduce((subtotal, key) => subtotal + Number(row.stats?.[key] || 0), 0), 0);
    const eventOrRating = (types:string[],keys:string[]) => count(ownEvents,types) || stat(keys);
    const saves=eventOrRating(["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"],["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"]);
    const conceded=ownRatings.reduce((sum,row)=>sum+Number(row.goals_conceded||0),0)||count(ownEvents,["keeper_goal_conceded"]);
    const distributions=eventOrRating(["keeper_distribution_success","keeper_distribution_failed"],["keeper_distribution_success","keeper_distribution_failed"]);
    const exits=eventOrRating(["keeper_exit_success","keeper_exit_failed"],["keeper_exit_success","keeper_exit_failed"]);
    const footPlay=eventOrRating(["keeper_foot_play_success","keeper_foot_play_failed"],["keeper_foot_play_success","keeper_foot_play_failed"]);
    const matchIds=new Set([...ownEvents.filter(event=>keeperEventTypes.includes(event.event_type)).map(event=>event.match_id),...ownRatings.filter(row=>Number(row.minutes_played)>0&&recordedStatsMatchIds.has(row.match_id)).map(row=>row.match_id),...ownRatings.filter(row=>Number(row.goals_conceded)>0||Object.keys(row.stats??{}).some(key=>key.startsWith("keeper_")&&Number(row.stats?.[key])>0)).map(row=>row.match_id)]);
    const games=matchIds.size;
    const keeperRatings=ownRatings.filter(row=>matchIds.has(row.match_id)&&row.rating!==null);
    const distributionSuccess=eventOrRating(["keeper_distribution_success"],["keeper_distribution_success"]);
    const exitSuccess=eventOrRating(["keeper_exit_success"],["keeper_exit_success"]);
    const footPlaySuccess=eventOrRating(["keeper_foot_play_success"],["keeper_foot_play_success"]);
    return { id:player.id,name:player.name,saves,conceded,distributions,distributionSuccess,exits,exitSuccess,footPlay,footPlaySuccess,games,average:keeperRatings.length?keeperRatings.reduce((sum,row)=>sum+Number(row.rating||0),0)/keeperRatings.length:null };
  });
  const playerPerformance = players.map(player=>{
    const ownEvents=filteredEvents.filter(event=>event.player_id===player.id);
    const ownRatings=filteredRatings.filter(row=>row.player_id===player.id);
    const gameIds=new Set([...ownRatings.map(row=>row.match_id),...ownEvents.map(row=>row.match_id)]);
    const games=gameIds.size;
    const eventTotal=(types:string[])=>count(ownEvents,types);
    const eventGames=()=>new Set([...ownEvents.map(event=>event.match_id),...ownRatings.filter(row=>Number(row.minutes_played)>0).map(row=>row.match_id)]).size;
    const ratingTotal=(key:"goals"|"assists")=>ownRatings.reduce((sum,row)=>sum+Number(row[key]||0),0);
    const goals=ratingTotal("goals")||eventTotal(["goal"]);
    const assists=ratingTotal("assists")||eventTotal(["assist"]);
    const goalGames=eventGames();
    const assistGames=eventGames();
    const metric=(types:string[])=>eventTotal(types);
    const ratingCount=ownRatings.filter(row=>row.rating!==null);
    const ownIntervals=filteredPositions.filter(row=>row.player_id===player.id&&row.end_minute!==null&&row.end_second!==null);
    const intervalMinutes=ownIntervals.reduce((sum,row)=>sum+Math.max(0,(Number(row.end_minute)*60+Number(row.end_second)-row.start_minute*60-row.start_second)/60),0);
    const ratedMinutes=ownRatings.reduce((sum,row)=>sum+Number(row.minutes_played||0),0);
    const minutes=ratedMinutes>0?ratedMinutes:intervalMinutes;
    const playedMatchIds=new Set([
      ...ownRatings.filter(row=>Number(row.minutes_played)>0).map(row=>row.match_id),
      ...ownIntervals.map(row=>row.match_id),
      ...ownEvents.map(event=>event.match_id),
      ...filteredSubstitutions.filter(row=>row.player_in_id===player.id).map(row=>row.match_id)
    ]);
    const minutesGames=playedMatchIds.size;
    const firstHalfStarts=new Set(ownRatings.filter(row=>Number(row.stats?.starting_five_appearances??(row.is_starting?1:0))>0).map(row=>row.match_id));
    const passSuccess=metric(["pass_success"]),passFailed=metric(["pass_failed"]);
    const dribbleSuccess=metric(["dribble_success"]),dribbleFailed=metric(["dribble_failed"]);
    const shots=metric(["shot_on_target","shot_off_target","shot_post","shot_blocked"]);
    const chances=metric(["big_chance_converted","big_chance_missed"]);
    return {id:player.id,name:player.name,games,minutes,minutesGames,goals,goalGames,assists,assistGames,ratingTotal:ratingCount.reduce((sum,row)=>sum+Number(row.rating||0),0),ratedGames:ratingCount.length,
      usageGames:playedMatchIds.size,
      starts:firstHalfStarts.size,
      secondFive:secondHalfFiveByPlayer.get(player.id)?.size??0,
      substitutionsIn:filteredSubstitutions.filter(row=>row.player_in_id===player.id).length,substitutionsOut:filteredSubstitutions.filter(row=>row.player_out_id===player.id).length,
      passes:passSuccess+passFailed,passGames:eventGames(),passSuccess,dribbles:dribbleSuccess+dribbleFailed,dribbleGames:eventGames(),dribbleSuccess,shots,shotGames:eventGames(),shotsOn:metric(["shot_on_target"]),chances,chanceGames:eventGames(),chancesWon:metric(["big_chance_converted"]),
      recoveries:metric(["recovery"]),recoveryGames:eventGames(),anticipations:metric(["anticipation"]),anticipationGames:eventGames(),interceptions:metric(["interception"]),interceptionGames:eventGames(),tackles:metric(["tackle"]),tackleGames:eventGames(),turnovers:metric(["turnover"]),turnoverGames:eventGames(),
      fouls:metric(["foul_committed"]),foulGames:eventGames(),foulsSuffered:metric(["foul_suffered"]),foulsSufferedGames:eventGames(),errors:metric(["error_causing_goal"]),errorGames:eventGames(),yellow:metric(["yellow_card"]),yellowGames:eventGames(),red:metric(["red_card"]),redGames:eventGames()};
  }).filter(row=>row.games>0);
  const positionPerformance=players.map(player=>{
    const ownRatings=filteredRatings.filter(row=>row.player_id===player.id);
    const ownIntervals=filteredPositions.filter(row=>row.player_id===player.id&&row.end_minute!==null&&row.end_second!==null&&(row.position_slot||row.position)!=="Universal");
    const hasSavedPositions=ownRatings.some(row=>Object.keys(row.position_minutes??{}).length>0);
    const totals:Record<string,number>={};
    const positionGames:Record<string,Set<string>>={};
    if(hasSavedPositions) ownRatings.forEach(row=>Object.entries(row.position_minutes??{}).forEach(([key,value])=>{if(key.toLocaleLowerCase("pt-PT").includes("universal"))return;totals[key]=(totals[key]??0)+Number(value||0);(positionGames[key]??=new Set()).add(row.match_id);}));
    else ownIntervals.forEach(row=>{const key=row.position_slot||row.position;const value=Math.max(0,(Number(row.end_minute)*60+Number(row.end_second)-row.start_minute*60-row.start_second)/60);totals[key]=(totals[key]??0)+value;(positionGames[key]??=new Set()).add(row.match_id);});
    const gameIds=new Set([...ownRatings.filter(row=>Number(row.minutes_played)>0).map(row=>row.match_id),...ownIntervals.map(row=>row.match_id)]);
    const ratingMinutes=ownRatings.reduce((sum,row)=>sum+Number(row.minutes_played||0),0);
    const intervalMinutes=ownIntervals.reduce((sum,row)=>sum+Math.max(0,(Number(row.end_minute)*60+Number(row.end_second)-row.start_minute*60-row.start_second)/60),0);
    const minutes=ratingMinutes>0?ratingMinutes:intervalMinutes;
    const starts=new Set(ownRatings.filter(row=>Number(row.stats?.starting_five_appearances??(row.is_starting?1:0))>0).map(row=>row.match_id)).size;
    const secondFive=secondHalfFiveByPlayer.get(player.id)?.size??0;
    const substitutes=filteredSubstitutions.filter(row=>row.player_in_id===player.id).length;
    return {id:player.id,name:player.name,games:gameIds.size,minutes,starts,secondFive,substitutes,positions:totals,positionGames};
  }).filter(row=>row.games>0);
  const trend = played.slice(-8).map(match => ({ label: match.match_date ? new Date(match.match_date + "T12:00:00").toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" }) : "—", value: match.home_is_own_team ? match.home_score! : match.away_score!, detail: String(match.home_is_own_team ? match.away_score! : match.home_score!) }));
  const matchEvolution = filteredMatches.filter(match=>recordedStatsMatchIds.has(match.id)).slice().sort((a,b)=>String(a.match_date??"").localeCompare(String(b.match_date??""))).map(match=>{
    const own=filteredEvents.filter(event=>event.match_id===match.id);
    const ownGoals=match.home_is_own_team?match.home_score:match.away_score;
    const oppGoals=match.home_is_own_team?match.away_score:match.home_score;
    const passes=count(own,["pass_success","pass_failed"]),passOk=count(own,["pass_success"]);
    const dribbles=count(own,["dribble_success","dribble_failed"]),dribblesOk=count(own,["dribble_success"]);
    const shotsIn=count(own,["shot_on_target"]),shotTotal=count(own,["shot_on_target","shot_off_target","shot_post","shot_blocked"]);
    const chances=count(own,["big_chance_converted","big_chance_missed"]),won=count(own,["big_chance_converted"]);
    const label=match.match_date?new Date(match.match_date+"T12:00:00").toLocaleDateString("pt-PT",{day:"2-digit",month:"2-digit"}):"—";
    return {match,label,ownGoals:Number(ownGoals??0),oppGoals:Number(oppGoals??0),passRate:passes?pct(passOk,passes):null,dribbleRate:dribbles?pct(dribblesOk,dribbles):null,shotRate:shotTotal?pct(shotsIn,shotTotal):null,chanceRate:chances?pct(won,chances):null,defensive:count(own,["recovery","anticipation","interception","tackle",]),keeperSaves:count(own,["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"]),teamRating:filteredTeamRatings.find(row=>row.match_id===match.id)?.rating??null};
  }).slice(-12);
  const evolutionBars=(key:"ownGoals"|"oppGoals"|"passRate"|"dribbleRate"|"shotRate"|"chanceRate"|"defensive"|"keeperSaves"|"teamRating",label:string)=>matchEvolution.filter(row=>row[key]!==null).map(row=>({label:row.label,value:Number(row[key]??0),detail:label+" · "+(row.match.home_is_own_team?"Casa":"Fora")}));
  const winPercentage=played.length?Math.round(outcomes.wins/played.length*100):null;
  const cleanSheets=played.filter(match=>(match.home_is_own_team?match.away_score:match.home_score)===0).length;
  const scoringMatches=played.filter(match=>(match.home_is_own_team?match.home_score:match.away_score)!>0).length;
  const teamTrend = filteredTeamRatings.slice().sort((a, b) => String(filteredMatches.find(match => match.id === a.match_id)?.match_date ?? "").localeCompare(String(filteredMatches.find(match => match.id === b.match_id)?.match_date ?? ""))).slice(-8).map(row => ({ label: filteredMatches.find(match => match.id === row.match_id)?.match_date ? new Date(filteredMatches.find(match => match.id === row.match_id)!.match_date! + "T12:00:00").toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" }) : "—", value: Number(row.rating) || 0 }));
  const actionChartGroups = [
    { title:"Ataque e finalização", actions:[["Golos",["goal"]],["Autogolos",["own_goal"]],["Assistências",["assist"]],["Remates enquadrados",["shot_on_target"]],["Remates para fora",["shot_off_target"]],["Remates ao poste",["shot_post"]],["Remates bloqueados",["shot_blocked"]],["Grandes oportunidades aproveitadas",["big_chance_converted"]],["Grandes oportunidades falhadas",["big_chance_missed"]]] },
    { title:"Construção e técnica", actions:[["Passes certos",["pass_success"]],["Passes falhados",["pass_failed"]],["Dribles certos",["dribble_success"]],["Dribles falhados",["dribble_failed"]]] },
    { title:"Organização defensiva", actions:[["Recuperações",["recovery"]],["Antecipações",["anticipation"]],["Interceções",["interception"]],["Desarmes",["tackle"]],["Perdas de bola",["turnover"]],["Remates adversários",["opponent_shot"],"opponent"]] },
    { title:"Guarda-redes", actions:[["Defesas incompletas",["keeper_save_incomplete"]],["Defesas completas",["keeper_save_complete"]],["Defesas difíceis",["keeper_difficult_save"]],["Grandes oportunidades defendidas",["keeper_big_chance_saved"]],["Golos sofridos",["keeper_goal_conceded"]],["Reposições certas",["keeper_distribution_success"]],["Reposições falhadas",["keeper_distribution_failed"]],["Saídas certas",["keeper_exit_success"]],["Saídas falhadas",["keeper_exit_failed"]],["Saídas de pés certas",["keeper_foot_play_success"]],["Saídas de pés falhadas",["keeper_foot_play_failed"]]] },
    { title:"Bolas paradas, disciplina e erros", actions:[["Foras a favor",["team_kick_in"]],["Cantos a favor",["team_corner"]],["Livres a favor",["team_free_kick"]],["Faltas cometidas",["foul_committed"]],["Faltas sofridas",["foul_suffered"]],["Erros que originaram golos",["error_causing_goal"]],["Cartões amarelos",["yellow_card"]],["Cartões vermelhos",["red_card"]],["Penáltis convertidos",["penalty_goal"]],["Penáltis defendidos",["penalty_saved"]],["Penáltis ao poste",["penalty_post"]],["Penáltis falhados",["penalty_wide"]]] }
  ] as const;
  const actionItems = (types: readonly string[], opponent = false) => {
    const source = opponent ? filteredOpponentEvents : filteredEvents;
    return matchEvolution.filter(row => recordedStatsMatchIds.has(row.match.id)).map(row => ({
      label:row.label,
      value:source.filter(event=>event.match_id===row.match.id&&types.includes(event.event_type)).length,
      detail:row.match.match_date ? new Date(row.match.match_date+"T12:00:00").toLocaleDateString("pt-PT")+" · "+(opponents[row.match.id]?.name??"Adversário") : row.label
    }));
  };
  const analysisConclusions = [
    passAttempts ? {title:"Circulação de bola",detail:`${passSuccess} passes certos em ${passAttempts} tentativas (${pct(passSuccess,passAttempts)}%), nos jogos com ações registadas.`}:null,
    dribbleAttempts ? {title:"Duelo individual",detail:`${dribbleSuccess} dribles certos em ${dribbleAttempts} tentativas (${pct(dribbleSuccess,dribbleAttempts)}%).`}:null,
    shots ? {title:"Produção de remate",detail:`${shots} remates registados, ${shotsOn} enquadrados (${pct(shotsOn,shots)}%).`}:null,
    chanceAttempts ? {title:"Grandes oportunidades",detail:`${chancesWon} concretizadas em ${chanceAttempts} oportunidades (${pct(chancesWon,chanceAttempts)}%).`}:null,
    (count(filteredEvents,["recovery","anticipation","interception","tackle"])+count(filteredEvents,["turnover"]))>0 ? {title:"Comportamento defensivo",detail:`${count(filteredEvents,["recovery"])} recuperações, ${count(filteredEvents,["anticipation"])} antecipações, ${count(filteredEvents,["interception"])} interceções, ${count(filteredEvents,["tackle"])} desarmes e ${count(filteredEvents,["turnover"])} perdas registadas.`}:null,
    (count(filteredEvents,["team_kick_in","team_corner","team_free_kick"])+opponentShotTotal)>0 ? {title:"Bolas paradas e resposta ao adversário",detail:`${count(filteredEvents,["team_kick_in"])} foras, ${count(filteredEvents,["team_corner"])} cantos e ${count(filteredEvents,["team_free_kick"])} livres a favor; ${opponentShotTotal} remates adversários registados.`}:null,
    keeperSaves+goalsConcededByKeepers>0 ? {title:"Intervenção das guarda-redes",detail:`${keeperSaves} defesas e ${goalsConcededByKeepers} golos sofridos registados nas ações específicas de GR.`}:null,
    (count(filteredEvents,["keeper_distribution_success","keeper_distribution_failed","keeper_exit_success","keeper_exit_failed","keeper_foot_play_success","keeper_foot_play_failed"]))>0 ? {title:"Distribuição e saídas da GR",detail:`Reposições: ${count(filteredEvents,["keeper_distribution_success"])} certas e ${count(filteredEvents,["keeper_distribution_failed"])} falhadas; saídas: ${count(filteredEvents,["keeper_exit_success"])} certas e ${count(filteredEvents,["keeper_exit_failed"])} falhadas; jogo de pés: ${count(filteredEvents,["keeper_foot_play_success"])} certas e ${count(filteredEvents,["keeper_foot_play_failed"])} falhadas.`}:null,
    (yellowCards+redCards+count(filteredEvents,["foul_committed","foul_suffered","error_causing_goal"]))>0 ? {title:"Disciplina e erros",detail:`${count(filteredEvents,["foul_committed"])} faltas cometidas, ${count(filteredEvents,["foul_suffered"])} sofridas, ${yellowCards} amarelos, ${redCards} vermelhos e ${count(filteredEvents,["error_causing_goal"])} erros que originaram golos.`}:null,
    count(filteredEvents,["own_goal","penalty_goal","penalty_saved","penalty_post","penalty_wide"])>0 ? {title:"Autogolos e penáltis",detail:`${count(filteredEvents,["own_goal"])} autogolos; penáltis: ${count(filteredEvents,["penalty_goal"])} convertidos, ${count(filteredEvents,["penalty_saved"])} defendidos, ${count(filteredEvents,["penalty_post"])} ao poste e ${count(filteredEvents,["penalty_wide"])} falhados.`}:null,
    possessionPct!==null ? {title:"Posse de bola",detail:`${possessionPct}% de posse nos segmentos temporais efetivamente registados.`}:null,
    averageTeamRating!==null ? {title:"Avaliação coletiva",detail:`Classificação média de ${averageTeamRating.toFixed(2)}/10 em ${filteredTeamRatings.length} jogos avaliados.`}:null
  ].filter((item):item is {title:string;detail:string}=>item!==null);

  const exportCsv = () => {
    const rows = [["Atleta", "Jogos avaliados", "Minutos", "Titularidades", "Entradas como suplente", "Golos", "Assistências", "Média classificação"], ...leaders.map(row => [row.name, row.games, Math.round(row.minutes), row.starts, row.substituteEntries, row.goals, row.assists, row.ratedGames ? (row.ratingTotal / row.ratedGames).toFixed(2) : ""])];
    const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "analise-desportiva.csv"; anchor.click(); URL.revokeObjectURL(url);
  };

  if (loading) return <div className="content advanced-statistics"><div className="empty-state">A carregar análise desportiva…</div></div>;
  return <div className="content advanced-statistics">
    <header className="advanced-statistics-header">
      <div><span className="eyebrow">ANÁLISE DESPORTIVA · DADOS REAIS</span><h2>Análise desportiva</h2><p>Desempenho nos jogos e evolução da equipa, com a análise dos treinos num separador próprio.</p></div>
      <div className="advanced-stat-filters"><label>Época<select value={season} onChange={event => setSeason(event.target.value)}><option value="all">Todas as épocas</option>{seasons.map(value => <option key={value}>{value}</option>)}</select></label><label>Tipo de jogo<select value={kind} onChange={event => setKind(event.target.value as typeof kind)}><option value="all">Todos</option><option value="official">Oficiais</option><option value="friendly">Amigáveis</option></select></label></div>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="analysis-tabs" role="tablist" aria-label="Secções de análise">
      {[["overview", "Visão geral"], ["players", "Jogadoras"], ["goalkeepers", "Guarda-redes"], ["positions", "Posições e minutos"], ["evolution", "Evolução"], ["matches", "Jogos"], ["convocations", "Convocatórias"], ["training", "Treinos"]].map(([value, label]) => <button type="button" key={value} className={tab === value ? "active" : ""} role="tab" aria-selected={tab === value} onClick={() => setTab(value as Tab)}>{label}</button>)}
      <span className="analysis-export-actions"><button type="button" onClick={exportCsv}>Exportar Excel (CSV)</button></span>
    </div>

    {tab === "overview" && <>
      <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">RESULTADOS</span><h3>Época competitiva</h3></div><span>{played.length} jogos com resultado</span></div><div className="advanced-stat-grid">
        <StatCard label="Jogos concluídos" value={filteredMatches.length}/><StatCard label="Jogos com estatísticas registadas" value={recordedStatsMatchIds.size} detail="Só estes jogos entram nas médias de ações"/><StatCard label="Vitórias" value={outcomes.wins} detail={winPercentage===null?"Sem jogos":winPercentage+"% dos resultados"}/><StatCard label="Empates" value={outcomes.draws}/><StatCard label="Derrotas" value={outcomes.losses}/><StatCard label="Golos marcados" value={outcomes.goalsFor}/><StatCard label="Golos sofridos" value={outcomes.goalsAgainst}/><StatCard label="Média de golos marcados" value={recordedStatsMatches.length ? fmt(recordedStatsMatches.reduce((sum,m)=>sum+(m.home_is_own_team?Number(m.home_score??0):Number(m.away_score??0)),0)/recordedStatsMatches.length) : "—"} detail={recordedStatsMatches.length+" jogos com estatísticas registadas"}/><StatCard label="Média de golos sofridos" value={recordedStatsMatches.length?fmt(recordedStatsMatches.reduce((sum,m)=>sum+(m.home_is_own_team?Number(m.away_score??0):Number(m.home_score??0)),0)/recordedStatsMatches.length):"—"}/><StatCard label="Saldo de golos" value={outcomes.goalsFor - outcomes.goalsAgainst}/><StatCard label="Jogos sem sofrer golos" value={cleanSheets}/><StatCard label="Jogos em que marcou" value={scoringMatches}/><StatCard label="Taxa de vitórias" value={winPercentage===null?"—":winPercentage+"%"}/>
      </div></section>
      <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">EXECUÇÃO TÉCNICA E TÁTICA</span><h3>Indicadores coletivos</h3></div><span>{hasEventData ? filteredEvents.length + " ações registadas" : "Sem registo detalhado de ações"}</span></div><div className="advanced-stat-grid">
        <StatCard label="Classificação média" value={averageTeamRating === null ? "—" : averageTeamRating.toFixed(2) + "/10"} detail={filteredTeamRatings.length + " jogos avaliados"}/>
        <StatCard label="Precisão de passe" value={hasEventData && passAttempts ? pct(passSuccess, passAttempts) + "%" : "—"} detail={hasEventData ? passSuccess + " certos / " + passAttempts + " tentados" : "Sem eventos detalhados"}/>
        <StatCard label="Remates enquadrados" value={hasEventData && shots ? pct(shotsOn, shots) + "%" : "—"} detail={hasEventData ? shotsOn + " enquadrados / " + shots + " remates" : "Sem eventos detalhados"}/>
        <StatCard label="Grandes oportunidades" value={hasEventData ? chanceAttempts : "—"} detail={hasEventData ? chancesWon + " aproveitadas · " + (chanceAttempts - chancesWon) + " perdidas" : "Sem eventos detalhados"}/>
        <StatCard label="Taxa de concretização" value={hasEventData && chanceAttempts ? pct(chancesWon, chanceAttempts) + "%" : "—"}/>
        <StatCard label="Posse de bola" value={possessionPct === null ? "—" : possessionPct + "%"} detail={possessionPct === null ? "Sem segmentos de posse guardados" : "Tempo de posse registado"}/>
        <StatCard label="Dribles eficazes" value={hasEventData && dribbleAttempts ? pct(dribbleSuccess, dribbleAttempts) + "%" : "—"} detail={hasEventData ? dribbleSuccess + " eficazes / " + dribbleAttempts + " tentados" : "Sem eventos detalhados"}/>
        <StatCard label="Recuperações" value={hasEventData ? count(filteredEvents, ["recovery"]) : "—"}/><StatCard label="Antecipações, desarmes e interceções" value={hasEventData ? count(filteredEvents, ["anticipation", "interception", "tackle"]) : "—"}/>
        <StatCard label="Perdas de bola" value={hasEventData ? count(filteredEvents, ["turnover"]) : "—"}/><StatCard label="Erros que originaram golos" value={hasEventData ? count(filteredEvents, ["error_causing_goal"]) : "—"}/><StatCard label="Substituições" value={filteredSubstitutions.length}/>
        <StatCard label="Defesas das GR" value={hasEventData ? keeperSaves : "—"}/><StatCard label="Golos sofridos pelas GR" value={filteredRatings.length ? goalsConcededByKeepers : "—"}/><StatCard label="Foras a favor" value={hasEventData ? count(filteredEvents,["team_kick_in"]) : "—"}/><StatCard label="Cantos a favor" value={hasEventData ? count(filteredEvents,["team_corner"]) : "—"}/><StatCard label="Livres a favor" value={hasEventData ? count(filteredEvents,["team_free_kick"]) : "—"}/><StatCard label="Remates adversários" value={hasOpponentEventData ? opponentShotTotal : "—"} detail={opponentShotMatches ? opponentShotMatches+" jogos com registo" : "Sem eventos adversários"}/>
        <StatCard label="Faltas cometidas" value={hasEventData ? count(filteredEvents, ["foul_committed"]) : "—"}/><StatCard label="Cartões" value={hasEventData ? yellowCards + redCards : "—"} detail={hasEventData ? yellowCards + " amarelos · " + redCards + " vermelhos" : "Sem eventos detalhados"}/><StatCard label="Média de substituições por jogo com estatísticas" value={recordedStatsMatchIds.size?fmt(filteredSubstitutions.length/recordedStatsMatchIds.size):"—"} detail={filteredSubstitutions.length+" substituições · "+recordedStatsMatchIds.size+" jogos com estatísticas"}/><StatCard label="Média de defesas da GR" value={eventAverage(["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"])} detail={keeperSaves+" defesas registadas"}/><StatCard label="Média de golos sofridos pela GR" value={eventAverage(["keeper_goal_conceded"])}/><StatCard label="Taxa de aproveitamento das grandes oportunidades" value={chanceAttempts?pct(chancesWon,chanceAttempts)+"%":"—"} detail={chancesWon+" aproveitadas em "+chanceAttempts}/><StatCard label="Taxa de remates enquadrados" value={shots?pct(shotsOn,shots)+"%":"—"} detail={shotsOn+" à baliza em "+shots}/><StatCard label="Média de recuperações" value={eventAverage(["recovery"])}/><StatCard label="Média de perdas de bola" value={eventAverage(["turnover"])}/><StatCard label="Média de rating individual" value={filteredRatings.filter(row=>row.rating!==null).length?fmt(filteredRatings.filter(row=>row.rating!==null).reduce((sum,row)=>sum+Number(row.rating||0),0)/filteredRatings.filter(row=>row.rating!==null).length)+"/10":"—"}/>
      </div></section>
      <section className="advanced-stat-charts"><LineChart title="Golos por jogo · marcados (sofridos)" items={trend}/><LineChart title="Evolução da classificação coletiva" items={teamTrend}/></section>
      <section className="advanced-stat-section advanced-action-evolution"><div className="advanced-stat-section-heading"><div><span className="eyebrow">EVOLUÇÃO INDIVIDUAL DAS AÇÕES</span><h3>Acompanhamento por ação</h3></div><span>{recordedStatsMatchIds.size} jogos com registos</span></div>
        {actionChartGroups.map(group=>{const charts=group.actions.map(([title,types,side])=>({title,items:actionItems(types,side==="opponent")})).filter(chart=>chart.items.some(item=>item.value>0));return charts.length>0?<div className="advanced-action-group" key={group.title}><h4>{group.title}</h4><div className="advanced-action-chart-grid">{charts.map(chart=><LineChart key={chart.title} title={chart.title} items={chart.items}/>)}</div></div>:null})}
      </section>
      <section className="advanced-stat-section analysis-conclusions-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">LEITURA AUTOMÁTICA</span><h3>Conclusões dos dados registados</h3><p>Indicadores sintetizados a partir dos jogos com estatísticas guardadas.</p></div><span>{analysisConclusions.length} conclusões · {recordedStatsMatchIds.size} jogos</span></div>{analysisConclusions.length?<div className="analysis-conclusions-grid">{analysisConclusions.map((item,index)=><article className="analysis-conclusion-card" key={item.title}><div className="analysis-conclusion-topline"><span>CONCLUSÃO {String(index+1).padStart(2,"0")}</span><i/></div><h4>{item.title}</h4><p>{item.detail}</p></article>)}</div>:<p className="advanced-stat-empty">Ainda não existem dados suficientes para retirar conclusões. Regista as estatísticas dos jogos para ativar esta análise.</p>}</section>
      {teamComponentAverages.length > 0 && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">CLASSIFICAÇÃO AUTOMÁTICA</span><h3>Componentes do desempenho coletivo</h3></div></div><div className="advanced-stat-grid">{teamComponentAverages.map(row => <StatCard key={row.label} label={row.label} value={row.value === null ? "—" : row.value.toFixed(2) + "/10"}/>)}</div></section>}
      <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">DESTAQUES INDIVIDUAIS</span><h3>Produção das atletas</h3></div><span>Dados com registos individuais disponíveis</span></div>
        {leaders.length === 0 ? <p className="advanced-stat-empty">Ainda não existem classificações automáticas ou ações individuais guardadas para estes jogos.</p> : <div className="advanced-stat-leader-grid"><LineChart title="Melhores marcadoras" items={leaders.filter(row => row.goals > 0).sort((a, b) => b.goals - a.goals).slice(0, 5).map(row => ({ label: row.name, value: row.goals }))}/><LineChart title="Mais assistências" items={leaders.filter(row => row.assists > 0).sort((a, b) => b.assists - a.assists).slice(0, 5).map(row => ({ label: row.name, value: row.assists }))}/><LineChart title="Classificação média" items={leaders.filter(row => row.ratedGames > 0).sort((a, b) => b.ratingTotal / b.ratedGames - a.ratingTotal / a.ratedGames).slice(0, 5).map(row => ({ label: row.name, value: Number((row.ratingTotal / row.ratedGames).toFixed(2)), detail: row.ratedGames + " jogos" }))}/></div>}
      </section>
      <p className="advanced-stat-footnote">Os resultados desportivos usam os resultados finais registados. As médias de ações e indicadores técnicos consideram apenas jogos com estatísticas efetivamente guardadas; cada média usa os jogos com registo do indicador correspondente. Jogos sem registo estatístico não são tratados como zeros nem usados no denominador.</p>
    </>}

{tab === "convocations" && <section className="advanced-stat-section convocation-analysis"><div className="advanced-stat-section-heading"><div><span className="eyebrow">DISPONIBILIDADE · CONVOCATÓRIAS</span><h3>Participação nas convocatórias</h3></div><span>{convocationMetrics.recordedMatches} jogos com registos de convocatória</span></div><div className="advanced-stat-grid"><StatCard label="Convocações registadas" value={convocationMetrics.totals.calledUp}/><StatCard label="Não convocadas" value={convocationMetrics.totals.notCalled}/><StatCard label="Lesionadas" value={convocationMetrics.totals.injured}/><StatCard label="Registos guardados" value={convocationMetrics.records}/></div>{convocationMetrics.records===0?<p className="advanced-stat-empty">Ainda não existem estados de convocatória guardados nos jogos e filtros selecionados.</p>:<><div className="convocation-analysis-note">As percentagens individuais consideram apenas os jogos em que o estado da atleta foi efetivamente guardado. Registos em falta não são classificados como «Não convocada».</div><div className="advanced-stat-table-wrap analysis-no-scroll-convocations"><table className="advanced-stat-table"><thead><tr><th>Atleta</th><th>Convocada</th><th>Não convocada</th><th>Lesionada</th><th>Taxa de convocação</th><th>Registos</th></tr></thead><tbody>{players.map(player=>{const row=convocationMetrics.byPlayer.get(player.id);if(!row)return null;const recorded=row.calledUp+row.notCalled+row.injured;return <tr key={player.id}><td>{player.name}</td><td>{row.calledUp}</td><td>{row.notCalled}</td><td>{row.injured}</td><td>{recorded?Math.round(row.calledUp/recorded*100)+"%":"—"}</td><td>{recorded}</td></tr>;})}</tbody></table></div><div className="advanced-stat-table-wrap analysis-no-scroll-convocations"><table className="advanced-stat-table"><thead><tr><th>Jogo</th><th>Data</th><th>Convocadas</th><th>Não convocadas</th><th>Lesionadas</th></tr></thead><tbody>{filteredMatches.filter(match=>convocationMetrics.byMatch.has(match.id)).map(match=>{const row=convocationMetrics.byMatch.get(match.id)!;return <tr key={match.id}><td>{match.home_score??"—"} – {match.away_score??"—"}</td><td>{match.match_date?new Date(match.match_date+"T12:00:00").toLocaleDateString("pt-PT"):"—"}</td><td>{row.calledUp}</td><td>{row.notCalled}</td><td>{row.injured}</td></tr>;})}</tbody></table></div></>}</section>}

        {tab === "players" && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">ANÁLISE INDIVIDUAL</span><h3>Rendimento das jogadoras</h3></div><span>Média por jogo · total acumulado por baixo</span></div>
      {playerPerformance.length===0?<p className="advanced-stat-empty">Ainda não existem dados individuais registados nos jogos selecionados.</p>:<div className="advanced-stat-table-wrap"><table className="advanced-stat-table analysis-average-table analysis-player-performance-table"><thead><tr><th>Jogadora</th><th>Jogos</th><th>Minutos</th><th>Presenças no 5 inicial</th><th>Presenças no 5 da 2.ª parte</th><th>Entradas como suplente</th><th>Saídas</th><th>Média classificação</th><th>Golos</th><th>Assistências</th><th>Passes</th><th>Precisão de passe</th><th>Dribles</th><th>Eficácia de drible</th><th>Remates</th><th>Remates enquadrados</th><th>Grandes oportunidades</th><th>Eficácia de grandes oportunidades</th><th>Recuperações</th><th>Antecipações</th><th>Interceções</th><th>Desarmes</th><th>Perdas</th><th>Faltas cometidas</th><th>Faltas sofridas</th><th>Erros que originaram golos</th><th>Cartões amarelos</th><th>Cartões vermelhos</th></tr></thead><tbody>{playerPerformance.map(row=><tr key={row.id}><td>{row.name}</td><td>{row.games}</td><AverageTotalCell average={row.minutesGames?row.minutes/row.minutesGames:null} total={row.minutes} unit=" min" games={row.minutesGames}/><AverageTotalCell average={row.usageGames?row.starts/row.usageGames:null} total={row.starts} games={row.usageGames}/><AverageTotalCell average={row.usageGames?row.secondFive/row.usageGames:null} total={row.secondFive} games={row.usageGames}/><AverageTotalCell average={row.usageGames?row.substitutionsIn/row.usageGames:null} total={row.substitutionsIn} games={row.usageGames}/><AverageTotalCell average={row.usageGames?row.substitutionsOut/row.usageGames:null} total={row.substitutionsOut} games={row.usageGames}/><td className="analysis-average-total-cell"><strong>{row.ratedGames?fmt(row.ratingTotal/row.ratedGames)+"/10":"—"}</strong><small>Média em {row.ratedGames} jogos avaliados</small></td><AverageTotalCell average={row.goalGames?row.goals/row.goalGames:null} total={row.goals} games={row.goalGames}/><AverageTotalCell average={row.assistGames?row.assists/row.assistGames:null} total={row.assists} games={row.assistGames}/><AverageTotalCell average={row.passGames?row.passes/row.passGames:null} total={row.passes} games={row.passGames}/><td className="analysis-average-total-cell"><strong>{row.passes?fmt(row.passSuccess/row.passes*100)+"%":"—"}</strong><small>Total: {row.passSuccess}/{row.passes} certos</small></td><AverageTotalCell average={row.dribbleGames?row.dribbles/row.dribbleGames:null} total={row.dribbles} games={row.dribbleGames}/><td className="analysis-average-total-cell"><strong>{row.dribbles?fmt(row.dribbleSuccess/row.dribbles*100)+"%":"—"}</strong><small>Total: {row.dribbleSuccess}/{row.dribbles} certos</small></td><AverageTotalCell average={row.shotGames?row.shots/row.shotGames:null} total={row.shots} games={row.shotGames}/><td className="analysis-average-total-cell"><strong>{row.shots?fmt(row.shotsOn/row.shots*100)+"%":"—"}</strong><small>Total: {row.shotsOn}/{row.shots} enquadrados</small></td><AverageTotalCell average={row.chanceGames?row.chances/row.chanceGames:null} total={row.chances} games={row.chanceGames}/><td className="analysis-average-total-cell"><strong>{row.chances?fmt(row.chancesWon/row.chances*100)+"%":"—"}</strong><small>Total: {row.chancesWon}/{row.chances} aproveitadas</small></td><AverageTotalCell average={row.recoveryGames?row.recoveries/row.recoveryGames:null} total={row.recoveries} games={row.recoveryGames}/><AverageTotalCell average={row.anticipationGames?row.anticipations/row.anticipationGames:null} total={row.anticipations} games={row.anticipationGames}/><AverageTotalCell average={row.interceptionGames?row.interceptions/row.interceptionGames:null} total={row.interceptions} games={row.interceptionGames}/><AverageTotalCell average={row.tackleGames?row.tackles/row.tackleGames:null} total={row.tackles} games={row.tackleGames}/><AverageTotalCell average={row.turnoverGames?row.turnovers/row.turnoverGames:null} total={row.turnovers} games={row.turnoverGames}/><AverageTotalCell average={row.foulGames?row.fouls/row.foulGames:null} total={row.fouls} games={row.foulGames}/><AverageTotalCell average={row.foulsSufferedGames?row.foulsSuffered/row.foulsSufferedGames:null} total={row.foulsSuffered} games={row.foulsSufferedGames}/><AverageTotalCell average={row.errorGames?row.errors/row.errorGames:null} total={row.errors} games={row.errorGames}/><AverageTotalCell average={row.yellowGames?row.yellow/row.yellowGames:null} total={row.yellow} games={row.yellowGames}/><AverageTotalCell average={row.redGames?row.red/row.redGames:null} total={row.red} games={row.redGames}/></tr>)}</tbody></table></div>}
      <p className="advanced-stat-footnote">Cada valor principal representa a média por jogo com registo individual. A linha inferior de cada célula apresenta o total acumulado no período filtrado. A classificação média considera apenas jogos com avaliação guardada.</p>
    </section>}

    {tab === "training" && <section className="advanced-stat-section">
      <div className="advanced-stat-section-heading"><div><span className="eyebrow">PREPARAÇÃO · TREINOS</span><h3>Assiduidade e esforço da equipa</h3></div><span>{filteredTrainingAttendance.length} registos na época selecionada</span></div>
      <div className="advanced-stat-grid training-analysis-metrics">
        <StatCard label="Presenças" value={teamTrainingMetrics.present} detail={teamTrainingMetrics.recorded ? teamTrainingMetrics.rate + "% dos registos" : "Sem assiduidade registada"}/>
        <StatCard label="Faltas" value={[...trainingMetricsByPlayer.values()].reduce((sum,row)=>sum+row.absent+row.excused,0)}/>
        <StatCard label="Lesionadas" value={[...trainingMetricsByPlayer.values()].reduce((sum,row)=>sum+row.injured,0)}/>
        <StatCard label="Esforço médio (RPE)" value={teamTrainingMetrics.averageRpe === null ? "—" : teamTrainingMetrics.averageRpe.toFixed(2)+"/5"} detail="Escala de 1 (muito leve) a 5 (máximo)"/>
      </div>
      <div className="advanced-stat-section-heading"><div><span className="eyebrow">ANÁLISE INDIVIDUAL</span><h3>Participação por atleta</h3></div><span>Dados reais de assiduidade e RPE</span></div>
      {trainingMetricsByPlayer.size === 0 ? <p className="advanced-stat-empty">Ainda não existem registos de assiduidade para a época selecionada.</p> : <div className="advanced-stat-table-wrap analysis-no-scroll-training"><table className="advanced-stat-table"><thead><tr><th>Atleta</th><th>Presenças</th><th>Taxa de presença</th><th>Faltas injustificadas</th><th>Faltas justificadas</th><th>Lesões</th><th>Esforço médio</th><th>Sessões registadas</th></tr></thead><tbody>{players.map(player => { const item = trainingMetricsByPlayer.get(player.id); if (!item) return null; return <tr key={player.id}><td>{player.name}</td><td>{item.present}</td><td>{item.recorded ? Math.round(item.present / item.recorded * 100) + "%" : "—"}</td><td>{item.absent}</td><td>{item.excused}</td><td>{item.injured}</td><td>{item.rpeCount ? (item.rpeTotal/item.rpeCount).toFixed(2)+"/5" : "—"}</td><td>{item.recorded}</td></tr>; })}</tbody></table></div>}
      <p className="advanced-stat-footnote">A média de esforço considera apenas treinos com presença e RPE registado. As faltas injustificadas e justificadas são apresentadas separadamente.</p>
    </section>}

    {tab === "goalkeepers" && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">ANÁLISE ESPECÍFICA</span><h3>Rendimento das guarda-redes</h3></div><span>Média por jogo com dados de GR · total acumulado</span></div>
      {keeperLeaders.length===0?<p className="advanced-stat-empty">Ainda não existem ações ou classificações específicas de guarda-redes registadas nos jogos selecionados.</p>:<div className="advanced-stat-table-wrap"><table className="advanced-stat-table analysis-average-table analysis-goalkeeper-performance-table"><thead><tr><th>Guarda-redes</th><th>Jogos com dados</th><th>Defesas</th><th>Eficácia de defesa</th><th>Golos sofridos</th><th>Reposições</th><th>Precisão de reposição</th><th>Saídas</th><th>Eficácia de saída</th><th>Jogo de pés</th><th>Precisão de jogo de pés</th><th>Classificação</th></tr></thead><tbody>{keeperLeaders.map(row=><tr key={row.id}><td>{row.name}</td><td>{row.games}</td><AverageTotalCell average={row.games?row.saves/row.games:null} total={row.saves}/><td className="analysis-average-total-cell"><strong>{row.saves+row.conceded?fmt(row.saves/(row.saves+row.conceded)*100)+"%":"—"}</strong><small>Total: {row.saves}/{row.saves+row.conceded} defendidos</small></td><AverageTotalCell average={row.games?row.conceded/row.games:null} total={row.conceded}/><AverageTotalCell average={row.games?row.distributions/row.games:null} total={row.distributions}/><td className="analysis-average-total-cell"><strong>{row.distributions?fmt(row.distributionSuccess/row.distributions*100)+"%":"—"}</strong><small>Total: {row.distributionSuccess}/{row.distributions} certas</small></td><AverageTotalCell average={row.games?row.exits/row.games:null} total={row.exits}/><td className="analysis-average-total-cell"><strong>{row.exits?fmt(row.exitSuccess/row.exits*100)+"%":"—"}</strong><small>Total: {row.exitSuccess}/{row.exits} certas</small></td><AverageTotalCell average={row.games?row.footPlay/row.games:null} total={row.footPlay}/><td className="analysis-average-total-cell"><strong>{row.footPlay?fmt(row.footPlaySuccess/row.footPlay*100)+"%":"—"}</strong><small>Total: {row.footPlaySuccess}/{row.footPlay} certas</small></td><td className="analysis-average-total-cell"><strong>{row.average===null?"—":row.average.toFixed(2)+"/10"}</strong><small>Média das avaliações</small></td></tr>)}</tbody></table></div>}
      <p className="advanced-stat-footnote">Os indicadores principais são médias por jogo em que existem registos de guarda-redes. Os totais acumulados aparecem imediatamente abaixo de cada média. As ações de GR não são misturadas com as ações de campo.</p>
    </section>}

    {tab === "positions" && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">UTILIZAÇÃO TÁTICA</span><h3>Minutos e posições por jogadora</h3></div><span>Média por jogo e total acumulado</span></div>
      {positionPerformance.length===0?<p className="advanced-stat-empty">Ainda não existem intervalos de presença ou classificações automáticas com minutagem para estes jogos. Os jogos históricos sem esses registos não são estimados.</p>:<div className="advanced-stat-table-wrap"><table className="advanced-stat-table analysis-average-table analysis-position-performance-table"><thead><tr><th>Jogadora</th><th>Jogos</th><th>Minutos por jogo</th><th>Titularidades</th><th>Presenças no 2.º cinco</th><th>Entradas suplente</th><th>GR</th><th>Fixo</th><th>Ala E.</th><th>Ala D.</th><th>Pivot</th></tr></thead><tbody>{positionPerformance.map(row=><tr key={row.id}><td>{row.name}</td><td>{row.games}</td><AverageTotalCell average={row.minutes/row.games} total={row.minutes} unit=" min"/><td className="analysis-count-cell">{row.starts}</td><td className="analysis-count-cell">{row.secondFive}</td><td className="analysis-count-cell">{row.substitutes}</td>{["GR","Fixo","Ala E","Ala D","Pivot"].map(position=>{const total=row.positions[position]??0;const games=row.positionGames[position]?.size??0;return <AverageTotalCell key={position} average={games?total/games:null} total={total} unit=" min"/>;})}</tr>)}</tbody></table></div>}
      <p className="advanced-stat-footnote">Os minutos por posição são calculados apenas nos jogos em que a jogadora esteve registada nessa posição. O valor principal é a média por jogo nessa posição; por baixo surge o total de minutos acumulados.</p>
    </section>}

    {tab === "evolution" && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">TENDÊNCIAS DA EQUIPA</span><h3>Evolução ao longo dos jogos</h3></div><span>Últimos 12 jogos · filtros de época e tipo aplicados</span></div>
      <div className="advanced-stat-grid"><StatCard label="Jogos analisados" value={matchEvolution.length}/><StatCard label="Média de golos marcados" value={matchEvolution.length?fmt(matchEvolution.reduce((sum,row)=>sum+row.ownGoals,0)/matchEvolution.length):"—"}/><StatCard label="Média de golos sofridos" value={matchEvolution.length?fmt(matchEvolution.reduce((sum,row)=>sum+row.oppGoals,0)/matchEvolution.length):"—"}/><StatCard label="Média de ações defensivas" value={matchEvolution.length?fmt(matchEvolution.reduce((sum,row)=>sum+row.defensive,0)/matchEvolution.length):"—"}/><StatCard label="Precisão média de passe" value={(()=>{const rows=matchEvolution.filter(row=>row.passRate!==null);return rows.length?fmt(rows.reduce((sum,row)=>sum+Number(row.passRate),0)/rows.length)+"%":"—";})()}/><StatCard label="Eficácia média de remate" value={(()=>{const rows=matchEvolution.filter(row=>row.shotRate!==null);return rows.length?fmt(rows.reduce((sum,row)=>sum+Number(row.shotRate),0)/rows.length)+"%":"—";})()}/></div>
      <div className="advanced-stat-charts analysis-evolution-grid"><LineChart title="Golos marcados por jogo" items={evolutionBars("ownGoals","Golos marcados")}/><LineChart title="Golos sofridos por jogo" items={evolutionBars("oppGoals","Golos sofridos")}/><LineChart title="Precisão de passe por jogo (%)" items={evolutionBars("passRate","Precisão de passe")}/><LineChart title="Eficácia de drible por jogo (%)" items={evolutionBars("dribbleRate","Eficácia de drible")}/><LineChart title="Remates enquadrados por jogo (%)" items={evolutionBars("shotRate","Remates enquadrados")}/><LineChart title="Grandes oportunidades aproveitadas (%)" items={evolutionBars("chanceRate","Grandes oportunidades")}/><LineChart title="Ações defensivas por jogo" items={evolutionBars("defensive","Ações defensivas")}/><LineChart title="Defesas da guarda-redes por jogo" items={evolutionBars("keeperSaves","Defesas da GR")}/><LineChart title="Classificação coletiva por jogo" items={evolutionBars("teamRating","Classificação coletiva")}/></div>
      <p className="advanced-stat-footnote">Cada gráfico mostra apenas jogos com estatísticas registadas. As taxas só são calculadas quando existem tentativas e resultados registados; os jogos sem ficha estatística não entram nas médias nem são interpretados como zeros.</p>
    </section>}

    {tab === "matches" && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">HISTÓRICO DE JOGOS</span><h3>Desempenho encontro a encontro</h3></div><span>{filteredMatches.length} jogos</span></div>
      <div className="advanced-stat-table-wrap analysis-no-scroll-matches"><table className="advanced-stat-table analysis-matches-table"><thead><tr><th>Data</th><th>Adversário</th><th>Tipo</th><th>Resultado</th><th>Classificação coletiva</th><th>Ações registadas</th></tr></thead><tbody>{filteredMatches.slice().sort((a,b)=>String(b.match_date||"").localeCompare(String(a.match_date||""))).map(match=>{const opponent=opponents[match.id]??{name:"Adversário",logoUrl:""};const own=match.home_is_own_team?match.home_score:match.away_score;const against=match.home_is_own_team?match.away_score:match.home_score;return <tr key={match.id}><td>{match.match_date?new Date(match.match_date+"T12:00:00").toLocaleDateString("pt-PT"):"—"}</td><td><div className="analysis-match-opponent">{opponent.logoUrl?<img src={opponent.logoUrl} alt="" loading="lazy"/>:<span className="analysis-opponent-placeholder">{opponent.name.slice(0,1).toUpperCase()}</span>}<strong>{opponent.name}</strong></div></td><td>{match.match_type==="friendly"?"Amigável":"Oficial"}</td><td>{own===null||against===null?"—":own+" – "+against}</td><td>{filteredTeamRatings.find(row=>row.match_id===match.id)?.rating.toFixed(2)??"—"}</td><td>{filteredEvents.filter(row=>row.match_id===match.id).length||"—"}</td></tr>;})}</tbody></table></div>
    </section>}

    
    
  </div>;
}
