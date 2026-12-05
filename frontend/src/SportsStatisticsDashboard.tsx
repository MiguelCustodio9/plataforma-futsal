import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { seasonLabelFromDate } from "./matchRatings";
import { recalculateCompletedMatchRatings } from "./recalculateMatchRatings";

type MatchRow = { id: string; match_date: string | null; home_score: number | null; away_score: number | null; home_is_own_team: boolean; away_is_own_team: boolean; match_type: "official" | "friendly"; status: string };
type SquadRow = { match_id: string; player_id: string; status: "called_up" | "not_called" | "injured" };
type EventRow = { match_id: string; team_side: string; player_id: string | null; event_type: string; period: number; minute: number; second: number };
type SubstitutionRow={match_id:string;player_out_id:string;player_in_id:string;position_slot:string|null;period:number;minute:number;second:number};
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
const fmtMinutes = (n: number) => fmt(n) + " min";
const actionGroups = [
  { label: "Passes", types: ["pass_success", "pass_failed"] },
  { label: "Passes chave", types: ["key_pass"] },
  { label: "Dribles", types: ["dribble_success", "dribble_failed"] },
  { label: "Remates", types: ["shot_on_target", "shot_off_target", "shot_post", "shot_blocked"] },
  { label: "Grandes oportunidades", types: ["big_chance_converted", "big_chance_missed"] },
  { label: "Recuperações", types: ["recovery"] },
  { label: "Alívios", types: ["clearance"] },
  { label: "Antecipações", types: ["anticipation"] },
  { label: "Interceções", types: ["interception"] },
  { label: "Desarmes", types: ["tackle"] },
  { label: "Perdas de bola", types: ["turnover"] },
  { label: "Faltas cometidas", types: ["foul_committed"] },
  { label: "Faltas sofridas", types: ["foul_suffered"] },
  { label: "Cartões amarelos", types: ["yellow_card"] },
  { label: "Cartões vermelhos", types: ["red_card"] },
  { label: "Golos", types: ["goal"] },
  { label: "Assistências", types: ["assist"] },
  { label: "Defesas da GR", types: ["keeper_save_incomplete", "keeper_save_complete", "keeper_difficult_save", "keeper_big_chance_saved"] },
  { label: "Reposições da GR", types: ["keeper_distribution_success", "keeper_distribution_failed"] },
  { label: "Saídas da GR", types: ["keeper_exit_success", "keeper_exit_failed"] },
  { label: "Saídas de pés da GR", types: ["keeper_foot_play_success", "keeper_foot_play_failed"] },
  { label: "Golos sofridos pela GR", types: ["keeper_goal_conceded"] }
];
function StatCard({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return <article className="advanced-stat-card"><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</article>;
}
function BarChart({ title, items }: { title: string; items: { label: string; value: number; detail?: string }[] }) {
  const max = Math.max(1, ...items.map(item => item.value));
  return <section className="advanced-chart-card"><h3>{title}</h3>{items.length === 0
    ? <p className="advanced-stat-empty">Ainda não existem dados suficientes.</p>
    : <div className="advanced-bars">{items.map(item => <div className="advanced-bar-row" key={item.label}><span>{item.label}</span><div><i style={{ width: Math.max(item.value > 0 ? 2 : 0, item.value / max * 100) + "%" }} /></div><b>{fmt(item.value)}{item.detail ? " · " + item.detail : ""}</b></div>)}</div>}
  </section>;
}
const csvCell = (value: string | number) => '"' + String(value).replaceAll('"', '""') + '"';

export function SportsStatisticsDashboard() {
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [substitutions,setSubstitutions]=useState<SubstitutionRow[]>([]);
  const [squadRows,setSquadRows]=useState<SquadRow[]>([]);
  const [ratings, setRatings] = useState<RatingRow[]>([]);
  const [teamRatings, setTeamRatings] = useState<TeamRating[]>([]);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [possession, setPossession] = useState<PossessionRow[]>([]);
  const [positionPeriods, setPositionPeriods] = useState<PositionRow[]>([]);
  const [trainingAttendance, setTrainingAttendance] = useState<TrainingAttendanceRow[]>([]);
  const [trainingSessions, setTrainingSessions] = useState<TrainingSessionRow[]>([]);
  const [season, setSeason] = useState("all");
  const [kind, setKind] = useState<"all" | "official" | "friendly">("all");
  const [tab, setTab] = useState<Tab>("overview");
  const [selectedPlayer, setSelectedPlayer] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setError("");
      try {
        await recalculateCompletedMatchRatings();
        const [matchResult, playerResult, trainingAttendanceResult] = await Promise.all([
          supabase.from("competition_matches").select("id,match_date,home_score,away_score,home_is_own_team,away_is_own_team,match_type,status").or("home_is_own_team.eq.true,away_is_own_team.eq.true").eq("status", "completed").order("match_date", { ascending: true }),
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
        const ids = matchRows.map(match => match.id);
        let eventRows: EventRow[] = [], ratingRows: RatingRow[] = [], teamRows: TeamRating[] = [], possessionRows: PossessionRow[] = [], positionRows: PositionRow[] = [], substitutionRows:SubstitutionRow[]=[], squadStatusRows:SquadRow[]=[];
        if (ids.length) {
          const [eventResult, ratingResult, teamResult, possessionResult, positionResult, substitutionResult, squadResult] = await Promise.all([
            supabase.from("match_events").select("match_id,team_side,player_id,event_type,period,minute,second").in("match_id", ids).eq("team_side", "own"),
            supabase.from("match_player_ratings").select("match_id,player_id,season_label,rating,minutes_played,goals,assists,goals_conceded,stats,is_starting,substitute_appearances,position_minutes").in("match_id", ids),
            supabase.from("match_team_ratings").select("match_id,rating,components").in("match_id", ids),
            supabase.from("match_possession_segments").select("match_id,team_side,start_minute,start_second,end_minute,end_second").in("match_id", ids),
            supabase.from("match_player_position_periods").select("match_id,player_id,position,position_slot,start_minute,start_second,end_minute,end_second").in("match_id", ids),
            supabase.from("match_substitutions").select("match_id,player_out_id,player_in_id,position_slot,period,minute,second").in("match_id",ids).order("period").order("minute").order("second"),
            supabase.from("match_squad").select("match_id,player_id,status").in("match_id",ids)
          ]);
          for (const result of [eventResult, ratingResult, teamResult, possessionResult, positionResult, substitutionResult, squadResult]) if (result.error && result.error.code !== "42P01") throw result.error;
          eventRows = (eventResult.data ?? []) as EventRow[];
          ratingRows = (ratingResult.data ?? []) as RatingRow[];
          teamRows = (teamResult.data ?? []) as TeamRating[];
          possessionRows = (possessionResult.data ?? []) as PossessionRow[];
          positionRows = (positionResult.data ?? []) as PositionRow[];
          substitutionRows = (substitutionResult.data ?? []) as SubstitutionRow[];
          squadStatusRows = (squadResult.data ?? []) as SquadRow[];
        }
        if (active) {
          setMatches(matchRows); setPlayers((playerResult.data ?? []) as PlayerRow[]); setEvents(eventRows);
          setRatings(ratingRows); setTeamRatings(teamRows); setPossession(possessionRows); setPositionPeriods(positionRows);setSubstitutions(substitutionRows);setSquadRows(squadStatusRows);
          setTrainingAttendance(trainingRows); setTrainingSessions(trainingSessionRows);
          setSelectedPlayer((playerResult.data?.[0] as PlayerRow | undefined)?.id ?? "");
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar as estatísticas.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const seasons = useMemo(() => [...new Set(matches.map(match => seasonLabelFromDate(match.match_date)))].sort((a, b) => b.localeCompare(a)), [matches]);
  const filteredMatches = useMemo(() => matches.filter(match => (season === "all" || seasonLabelFromDate(match.match_date) === season) && (kind === "all" || match.match_type === kind)), [matches, season, kind]);
  const matchIds = useMemo(() => new Set(filteredMatches.map(match => match.id)), [filteredMatches]);
  const filteredEvents = useMemo(() => events.filter(event => matchIds.has(event.match_id)), [events, matchIds]);
  const filteredRatings = useMemo(() => ratings.filter(rating => matchIds.has(rating.match_id)), [ratings, matchIds]);
  const filteredTeamRatings = useMemo(() => teamRatings.filter(rating => matchIds.has(rating.match_id)), [teamRatings, matchIds]);
  const filteredPossession = useMemo(() => possession.filter(row => matchIds.has(row.match_id)), [possession, matchIds]);
  const filteredPositions = useMemo(() => positionPeriods.filter(row => matchIds.has(row.match_id)), [positionPeriods, matchIds]);
  const filteredSubstitutions=useMemo(()=>substitutions.filter(row=>matchIds.has(row.match_id)),[substitutions,matchIds]);
  const filteredSquadRows=useMemo(()=>squadRows.filter(row=>matchIds.has(row.match_id)),[squadRows,matchIds]);
  const convocationMetrics=useMemo(()=>{const totals={calledUp:0,notCalled:0,injured:0};const byPlayer=new Map<string,{calledUp:number;notCalled:number;injured:number}>();const byMatch=new Map<string,{calledUp:number;notCalled:number;injured:number}>();filteredSquadRows.forEach(row=>{if(!["called_up","not_called","injured"].includes(row.status))return;const key=row.status==="called_up"?"calledUp":row.status==="not_called"?"notCalled":"injured";totals[key]++;const player=byPlayer.get(row.player_id)??{calledUp:0,notCalled:0,injured:0};player[key]++;byPlayer.set(row.player_id,player);const match=byMatch.get(row.match_id)??{calledUp:0,notCalled:0,injured:0};match[key]++;byMatch.set(row.match_id,match);});return {totals,byPlayer,byMatch,recordedMatches:byMatch.size,records:totals.calledUp+totals.notCalled+totals.injured};},[filteredSquadRows]);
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
  const teamComponentAverages = ["result", "attack", "defence", "technique", "discipline"].map(key => ({ label: key === "result" ? "Resultado" : key === "attack" ? "Ataque" : key === "defence" ? "Defesa" : key === "technique" ? "Execução técnica" : "Disciplina", value: filteredTeamRatings.filter(row => row.components && typeof row.components[key] === "number").length ? filteredTeamRatings.reduce((sum, row) => sum + Number(row.components?.[key] || 0), 0) / filteredTeamRatings.filter(row => row.components && typeof row.components[key] === "number").length : null })).filter(row => row.value !== null);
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
  const selectedEvents = filteredEvents.filter(event => event.player_id === selectedPlayer);
  const selectedSubstitutions=filteredSubstitutions.filter(row=>row.player_in_id===selectedPlayer||row.player_out_id===selectedPlayer);
  const selectedRatings = filteredRatings.filter(row => row.player_id === selectedPlayer);
  const selectedTotal = playerTotals.find(row => row.id === selectedPlayer);
  const selectedPlayerIsGoalkeeper = primaryGoalkeeperIds.has(selectedPlayer) || players.find(player => player.id === selectedPlayer)?.positions?.[0] === "GR";
  const selectedActions = actionGroups.filter(group => selectedPlayerIsGoalkeeper || !group.types.some(type => type.startsWith("keeper_"))).map(group => ({ label: group.label, value: count(selectedEvents, group.types) })).filter(row => row.value > 0);
  const positionEventTotals = filteredPositions.filter(row => row.player_id === selectedPlayer).reduce((totals, row) => {
    if (row.end_minute === null || row.end_second === null) return totals;
    const minutes = Math.max(0, (row.end_minute * 60 + row.end_second - row.start_minute * 60 - row.start_second) / 60);
    const key = row.position_slot || row.position;
    totals[key] = (totals[key] ?? 0) + minutes;
    return totals;
  }, {} as Record<string, number>);
  const goalkeeperPlayers = players.filter(player => player.positions?.[0] === "GR" || primaryGoalkeeperIds.has(player.id));
  const keeperLeaders = goalkeeperPlayers.map(player => {
    const ownRatings = filteredRatings.filter(row => row.player_id === player.id);
    const ownEvents = filteredEvents.filter(event => event.player_id === player.id);
    const stat = (keys: string[]) => ownRatings.reduce((sum, row) => sum + keys.reduce((subtotal, key) => subtotal + Number(row.stats?.[key] || 0), 0), 0);
    return { id: player.id, name: player.name, saves: count(ownEvents, ["keeper_save_incomplete", "keeper_save_complete", "keeper_difficult_save", "keeper_big_chance_saved"]) || stat(["keeper_save_incomplete", "keeper_save_complete", "keeper_difficult_save", "keeper_big_chance_saved"]), conceded: ownRatings.reduce((sum, row) => sum + Number(row.goals_conceded || 0), 0), distributions: count(ownEvents, ["keeper_distribution_success", "keeper_distribution_failed"]) || stat(["keeper_distribution_success", "keeper_distribution_failed"]), exits: count(ownEvents, ["keeper_exit_success", "keeper_exit_failed"]) || stat(["keeper_exit_success", "keeper_exit_failed"]), footPlay: count(ownEvents, ["keeper_foot_play_success", "keeper_foot_play_failed"]) || stat(["keeper_foot_play_success", "keeper_foot_play_failed"]), average: ownRatings.some(row => row.rating !== null) ? ownRatings.reduce((sum, row) => sum + (row.rating === null ? 0 : Number(row.rating)), 0) / ownRatings.filter(row => row.rating !== null).length : null };
  });
  const trend = played.slice(-8).map(match => ({ label: match.match_date ? new Date(match.match_date + "T12:00:00").toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" }) : "—", value: match.home_is_own_team ? match.home_score! : match.away_score!, detail: String(match.home_is_own_team ? match.away_score! : match.home_score!) }));
  const teamTrend = filteredTeamRatings.slice().sort((a, b) => String(filteredMatches.find(match => match.id === a.match_id)?.match_date ?? "").localeCompare(String(filteredMatches.find(match => match.id === b.match_id)?.match_date ?? ""))).slice(-8).map(row => ({ label: filteredMatches.find(match => match.id === row.match_id)?.match_date ? new Date(filteredMatches.find(match => match.id === row.match_id)!.match_date! + "T12:00:00").toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" }) : "—", value: Number(row.rating) || 0 }));
  const actionBars = [{ label: "Passes", value: passAttempts, detail: passAttempts ? pct(passSuccess, passAttempts) + "% certos" : "" }, { label: "Dribles", value: dribbleAttempts, detail: dribbleAttempts ? pct(dribbleSuccess, dribbleAttempts) + "% certos" : "" }, { label: "Remates", value: shots, detail: shots ? pct(shotsOn, shots) + "% enquadrados" : "" }, { label: "Grandes oportunidades", value: chanceAttempts, detail: chanceAttempts ? pct(chancesWon, chanceAttempts) + "% aproveitadas" : "" }, { label: "Recuperações", value: count(filteredEvents, ["recovery"]) }, { label: "Antecipações", value: count(filteredEvents, ["anticipation"]) }, { label: "Interceções", value: count(filteredEvents, ["interception"]) }, { label: "Desarmes", value: count(filteredEvents, ["tackle"]) }, { label: "Alívios", value: count(filteredEvents, ["clearance"]) }, { label: "Perdas de bola", value: count(filteredEvents, ["turnover"]) }, { label: "Passes chave", value: count(filteredEvents, ["key_pass"]) }, { label: "Faltas cometidas", value: count(filteredEvents, ["foul_committed"]) }, { label: "Faltas sofridas", value: count(filteredEvents, ["foul_suffered"]) }, { label: "Defesas da GR", value: keeperSaves }, { label: "Golos sofridos pela GR", value: goalsConcededByKeepers }];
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
        <StatCard label="Jogos concluídos" value={filteredMatches.length}/><StatCard label="Vitórias" value={outcomes.wins}/><StatCard label="Empates" value={outcomes.draws}/><StatCard label="Derrotas" value={outcomes.losses}/><StatCard label="Golos marcados" value={outcomes.goalsFor}/><StatCard label="Golos sofridos" value={outcomes.goalsAgainst}/><StatCard label="Média de golos marcados" value={played.length ? fmt(outcomes.goalsFor / played.length) : "—"}/><StatCard label="Saldo de golos" value={outcomes.goalsFor - outcomes.goalsAgainst}/>
      </div></section>
      <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">EXECUÇÃO TÉCNICA E TÁTICA</span><h3>Indicadores coletivos</h3></div><span>{hasEventData ? filteredEvents.length + " ações registadas" : "Sem registo detalhado de ações"}</span></div><div className="advanced-stat-grid">
        <StatCard label="Classificação média" value={averageTeamRating === null ? "—" : averageTeamRating.toFixed(2) + "/10"} detail={filteredTeamRatings.length + " jogos avaliados"}/>
        <StatCard label="Precisão de passe" value={hasEventData && passAttempts ? pct(passSuccess, passAttempts) + "%" : "—"} detail={hasEventData ? passSuccess + " certos / " + passAttempts + " tentados" : "Sem eventos detalhados"}/>
        <StatCard label="Remates enquadrados" value={hasEventData && shots ? pct(shotsOn, shots) + "%" : "—"} detail={hasEventData ? shotsOn + " enquadrados / " + shots + " remates" : "Sem eventos detalhados"}/>
        <StatCard label="Grandes oportunidades" value={hasEventData ? chanceAttempts : "—"} detail={hasEventData ? chancesWon + " aproveitadas · " + (chanceAttempts - chancesWon) + " perdidas" : "Sem eventos detalhados"}/>
        <StatCard label="Taxa de concretização" value={hasEventData && chanceAttempts ? pct(chancesWon, chanceAttempts) + "%" : "—"}/>
        <StatCard label="Posse de bola" value={possessionPct === null ? "—" : possessionPct + "%"} detail={possessionPct === null ? "Sem segmentos de posse guardados" : "Tempo de posse registado"}/>
        <StatCard label="Passes chave" value={hasEventData ? count(filteredEvents, ["key_pass"]) : "—"}/>
        <StatCard label="Dribles eficazes" value={hasEventData && dribbleAttempts ? pct(dribbleSuccess, dribbleAttempts) + "%" : "—"} detail={hasEventData ? dribbleSuccess + " eficazes / " + dribbleAttempts + " tentados" : "Sem eventos detalhados"}/>
        <StatCard label="Recuperações" value={hasEventData ? count(filteredEvents, ["recovery"]) : "—"}/><StatCard label="Antecipações, desarmes e interceções" value={hasEventData ? count(filteredEvents, ["anticipation", "interception", "tackle"]) : "—"}/>
        <StatCard label="Perdas de bola" value={hasEventData ? count(filteredEvents, ["turnover"]) : "—"}/><StatCard label="Erros que originaram golos" value={hasEventData ? count(filteredEvents, ["error_causing_goal"]) : "—"}/><StatCard label="Substituições" value={filteredSubstitutions.length}/>
        <StatCard label="Defesas das GR" value={hasEventData ? keeperSaves : "—"}/><StatCard label="Golos sofridos pelas GR" value={filteredRatings.length ? goalsConcededByKeepers : "—"}/>
        <StatCard label="Faltas cometidas" value={hasEventData ? count(filteredEvents, ["foul_committed"]) : "—"}/><StatCard label="Cartões" value={hasEventData ? yellowCards + redCards : "—"} detail={hasEventData ? yellowCards + " amarelos · " + redCards + " vermelhos" : "Sem eventos detalhados"}/>
      </div></section>
      <section className="advanced-stat-charts"><BarChart title="Golos por jogo · marcados (sofridos)" items={trend}/><BarChart title="Evolução da classificação coletiva" items={teamTrend}/><BarChart title="Ações defensivas e criação" items={hasEventData ? actionBars : []}/></section>
      {teamComponentAverages.length > 0 && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">CLASSIFICAÇÃO AUTOMÁTICA</span><h3>Componentes do desempenho coletivo</h3></div></div><div className="advanced-stat-grid">{teamComponentAverages.map(row => <StatCard key={row.label} label={row.label} value={row.value === null ? "—" : row.value.toFixed(2) + "/10"}/>)}</div></section>}
      <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">DESTAQUES INDIVIDUAIS</span><h3>Produção das atletas</h3></div><span>Dados com registos individuais disponíveis</span></div>
        {leaders.length === 0 ? <p className="advanced-stat-empty">Ainda não existem classificações automáticas ou ações individuais guardadas para estes jogos.</p> : <div className="advanced-stat-leader-grid"><BarChart title="Melhores marcadoras" items={leaders.filter(row => row.goals > 0).sort((a, b) => b.goals - a.goals).slice(0, 5).map(row => ({ label: row.name, value: row.goals }))}/><BarChart title="Mais assistências" items={leaders.filter(row => row.assists > 0).sort((a, b) => b.assists - a.assists).slice(0, 5).map(row => ({ label: row.name, value: row.assists }))}/><BarChart title="Classificação média" items={leaders.filter(row => row.ratedGames > 0).sort((a, b) => b.ratingTotal / b.ratedGames - a.ratingTotal / a.ratedGames).slice(0, 5).map(row => ({ label: row.name, value: Number((row.ratingTotal / row.ratedGames).toFixed(2)), detail: row.ratedGames + " jogos" }))}/></div>}
      </section>
      <p className="advanced-stat-footnote">Os resultados podem existir sem registo detalhado do jogo. As estatísticas de ações, minutagem e classificação só aparecem quando estão guardadas. Não são reconstruídos dados históricos em falta.</p>
    </>}

{tab === "convocations" && <section className="advanced-stat-section convocation-analysis"><div className="advanced-stat-section-heading"><div><span className="eyebrow">DISPONIBILIDADE · CONVOCATÓRIAS</span><h3>Participação nas convocatórias</h3></div><span>{convocationMetrics.recordedMatches} jogos com registos de convocatória</span></div><div className="advanced-stat-grid"><StatCard label="Convocações registadas" value={convocationMetrics.totals.calledUp}/><StatCard label="Não convocadas" value={convocationMetrics.totals.notCalled}/><StatCard label="Lesionadas" value={convocationMetrics.totals.injured}/><StatCard label="Registos guardados" value={convocationMetrics.records}/></div>{convocationMetrics.records===0?<p className="advanced-stat-empty">Ainda não existem estados de convocatória guardados nos jogos e filtros selecionados.</p>:<><div className="convocation-analysis-note">As percentagens individuais consideram apenas os jogos em que o estado da atleta foi efetivamente guardado. Registos em falta não são classificados como «Não convocada».</div><div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Atleta</th><th>Convocada</th><th>Não convocada</th><th>Lesionada</th><th>Taxa de convocação</th><th>Registos</th></tr></thead><tbody>{players.map(player=>{const row=convocationMetrics.byPlayer.get(player.id);if(!row)return null;const recorded=row.calledUp+row.notCalled+row.injured;return <tr key={player.id}><td>{player.name}</td><td>{row.calledUp}</td><td>{row.notCalled}</td><td>{row.injured}</td><td>{recorded?Math.round(row.calledUp/recorded*100)+"%":"—"}</td><td>{recorded}</td></tr>;})}</tbody></table></div><div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Jogo</th><th>Data</th><th>Convocadas</th><th>Não convocadas</th><th>Lesionadas</th></tr></thead><tbody>{filteredMatches.filter(match=>convocationMetrics.byMatch.has(match.id)).map(match=>{const row=convocationMetrics.byMatch.get(match.id)!;return <tr key={match.id}><td>{match.home_score??"—"} – {match.away_score??"—"}</td><td>{match.match_date?new Date(match.match_date+"T12:00:00").toLocaleDateString("pt-PT"):"—"}</td><td>{row.calledUp}</td><td>{row.notCalled}</td><td>{row.injured}</td></tr>;})}</tbody></table></div></>}</section>}

        {tab === "players" && <section className="advanced-stat-section">
      <div className="advanced-stat-section-heading"><div><span className="eyebrow">ANÁLISE INDIVIDUAL</span><h3>Produção por atleta</h3></div><label className="analysis-player-select">Atleta<select value={selectedPlayer} onChange={event => setSelectedPlayer(event.target.value)}>{players.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label></div>
      {!selectedTotal ? <p className="advanced-stat-empty">Não existem ações individuais ou classificações automáticas guardadas para a atleta selecionada.</p> : <>
        <div className="advanced-stat-grid"><StatCard label="Jogos" value={selectedTotal.games || "—"}/><StatCard label="Minutos em campo" value={fmtMinutes(selectedTotal.minutes)}/><StatCard label="Titularidades" value={selectedTotal.games ? selectedTotal.starts : "—"}/><StatCard label="Entradas como suplente" value={selectedTotal.games ? selectedTotal.substituteEntries : "—"}/><StatCard label="Substituições em que entrou" value={selectedSubstitutions.filter(row=>row.player_in_id===selectedPlayer).length}/><StatCard label="Substituições em que saiu" value={selectedSubstitutions.filter(row=>row.player_out_id===selectedPlayer).length}/><StatCard label="Erros que originaram golos" value={count(selectedEvents,["error_causing_goal"])}/><StatCard label="Golos" value={selectedTotal.goals}/><StatCard label="Assistências" value={selectedTotal.assists}/><StatCard label="Classificação média" value={selectedTotal.ratedGames ? (selectedTotal.ratingTotal / selectedTotal.ratedGames).toFixed(2) + "/10" : "—"}/></div>
        <div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Atleta</th><th>Presenças</th><th>Faltas</th><th>Lesionada</th><th>RPE médio</th></tr></thead><tbody>{players.map(player => { const item = trainingMetricsByPlayer.get(player.id); return <tr key={player.id}><td>{player.name}</td><td>{item?.present ?? 0}</td><td>{(item?.absent ?? 0) + (item?.excused ?? 0)}</td><td>{item?.injured ?? 0}</td><td>{item?.rpeCount ? (item.rpeTotal / item.rpeCount).toFixed(2) + "/5" : "—"}</td></tr>; })}</tbody></table></div>
        <div className="analysis-detail-grid"><BarChart title="Ações registadas" items={selectedActions}/><section className="advanced-chart-card"><h3>Eficácia técnica</h3><p>Passes: {pct(count(selectedEvents, ["pass_success"]), count(selectedEvents, ["pass_success", "pass_failed"])) === null ? "—" : pct(count(selectedEvents, ["pass_success"]), count(selectedEvents, ["pass_success", "pass_failed"])) + "%"}</p><p>Dribles: {pct(count(selectedEvents, ["dribble_success"]), count(selectedEvents, ["dribble_success", "dribble_failed"])) === null ? "—" : pct(count(selectedEvents, ["dribble_success"]), count(selectedEvents, ["dribble_success", "dribble_failed"])) + "%"}</p><p>Remates enquadrados: {pct(count(selectedEvents, ["shot_on_target"]), count(selectedEvents, ["shot_on_target", "shot_off_target", "shot_post", "shot_blocked"])) === null ? "—" : pct(count(selectedEvents, ["shot_on_target"]), count(selectedEvents, ["shot_on_target", "shot_off_target", "shot_post", "shot_blocked"])) + "%"}</p></section></div>
        <div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Jogo</th><th>Data</th><th>Minutos</th><th>Golos</th><th>Assist.</th><th>Classificação</th></tr></thead><tbody>{selectedRatings.map(row => { const match = filteredMatches.find(item => item.id === row.match_id); return <tr key={row.match_id}><td>{match ? (match.home_is_own_team ? match.home_score + " – " + match.away_score : match.away_score + " – " + match.home_score) : "Jogo"}</td><td>{match?.match_date ? new Date(match.match_date + "T12:00:00").toLocaleDateString("pt-PT") : "—"}</td><td>{fmtMinutes(Number(row.minutes_played) || 0)}</td><td>{row.goals}</td><td>{row.assists}</td><td>{row.rating === null ? "Sem nota" : Number(row.rating).toFixed(2)}</td></tr>; })}</tbody></table></div>
      </>}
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
      {trainingMetricsByPlayer.size === 0 ? <p className="advanced-stat-empty">Ainda não existem registos de assiduidade para a época selecionada.</p> : <div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Atleta</th><th>Presenças</th><th>Taxa de presença</th><th>Faltas injustificadas</th><th>Faltas justificadas</th><th>Lesões</th><th>Esforço médio</th><th>Sessões registadas</th></tr></thead><tbody>{players.map(player => { const item = trainingMetricsByPlayer.get(player.id); if (!item) return null; return <tr key={player.id}><td>{player.name}</td><td>{item.present}</td><td>{item.recorded ? Math.round(item.present / item.recorded * 100) + "%" : "—"}</td><td>{item.absent}</td><td>{item.excused}</td><td>{item.injured}</td><td>{item.rpeCount ? (item.rpeTotal/item.rpeCount).toFixed(2)+"/5" : "—"}</td><td>{item.recorded}</td></tr>; })}</tbody></table></div>}
      <p className="advanced-stat-footnote">A média de esforço considera apenas treinos com presença e RPE registado. As faltas injustificadas e justificadas são apresentadas separadamente.</p>
    </section>}

    {tab === "goalkeepers" && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">ANÁLISE ESPECÍFICA</span><h3>Guarda-redes</h3></div></div>
      {keeperLeaders.length === 0 ? <p className="advanced-stat-empty">Ainda não existem ações ou classificações específicas de guarda-redes registadas nos jogos selecionados.</p> : <div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Guarda-redes</th><th>Defesas</th><th>Golos sofridos</th><th>Reposições</th><th>Saídas</th><th>Jogo de pés</th><th>Média</th></tr></thead><tbody>{keeperLeaders.map(row => <tr key={row.id}><td>{row.name}</td><td>{row.saves}</td><td>{row.conceded}</td><td>{row.distributions}</td><td>{row.exits}</td><td>{row.footPlay}</td><td>{row.average === null ? "—" : row.average.toFixed(2)}</td></tr>)}</tbody></table></div>}
      <p className="advanced-stat-footnote">As métricas específicas de GR não são misturadas com as ações das jogadoras de campo. Só são contabilizadas ações e classificações identificadas no registo do jogo.</p>
    </section>}

    {tab === "positions" && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">UTILIZAÇÃO TÁTICA</span><h3>Minutos e posições</h3></div><label className="analysis-player-select">Atleta<select value={selectedPlayer} onChange={event => setSelectedPlayer(event.target.value)}>{players.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label></div>
      {filteredRatings.length === 0 && filteredPositions.length === 0 ? <p className="advanced-stat-empty">Ainda não existem intervalos de presença ou classificações automáticas com minutagem para estes jogos. Os jogos históricos sem esses registos não são estimados.</p> : <>
        <div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Atleta</th><th>Minutos</th><th>Presenças no cinco</th><th>Titularidades</th><th>Entradas suplente</th><th>GR</th><th>Fixo</th><th>Ala E.</th><th>Ala D.</th><th>Pivot</th><th>Universal</th></tr></thead><tbody>{players.map(player => { const ownRatings = filteredRatings.filter(item => item.player_id === player.id); const ownIntervals = filteredPositions.filter(item => item.player_id === player.id && item.end_minute !== null && item.end_second !== null); const minutes = ownRatings.length ? ownRatings.reduce((sum, item) => sum + Number(item.minutes_played || 0), 0) : ownIntervals.reduce((sum, item) => sum + Math.max(0, (Number(item.end_minute) * 60 + Number(item.end_second) - item.start_minute * 60 - item.start_second) / 60), 0); const hasSavedPositions = ownRatings.some(item => Object.keys(item.position_minutes ?? {}).length > 0); const positions = hasSavedPositions ? ownRatings.reduce((acc, item) => { Object.entries(item.position_minutes ?? {}).forEach(([key, value]) => { acc[key] = (acc[key] || 0) + Number(value || 0); }); return acc; }, {} as Record<string, number>) : ownIntervals.reduce((acc, item) => { const key = item.position_slot || item.position; const value = Math.max(0, (Number(item.end_minute) * 60 + Number(item.end_second) - item.start_minute * 60 - item.start_second) / 60); acc[key] = (acc[key] || 0) + value; return acc; }, {} as Record<string, number>); const starts = ownRatings.reduce((sum, item) => sum + Number(item.stats?.starting_five_appearances ?? (item.is_starting ? 1 : 0)), 0); const fiveAppearances = ownRatings.reduce((sum, item) => sum + Number(item.stats?.five_appearances ?? 0), 0); const substitutes = ownRatings.reduce((sum, item) => sum + Number(item.substitute_appearances || 0), 0); return <tr key={player.id}><td>{player.name}</td><td>{fmtMinutes(minutes)}</td><td>{ownRatings.length ? fiveAppearances : "—"}</td><td>{ownRatings.length ? starts : "—"}</td><td>{ownRatings.length ? substitutes : "—"}</td>{["GR", "Fixo", "Ala E", "Ala D", "Pivot", "Universal"].map(position => <td key={position}>{positions[position] ? fmtMinutes(positions[position]) : "—"}</td>)}</tr>; })}</tbody></table></div>
        {Object.keys(positionEventTotals).length > 0 && <BarChart title="Posições da atleta selecionada" items={Object.entries(positionEventTotals).map(([label, value]) => ({ label, value, detail: fmtMinutes(value) }))}/>}
      </>}
    </section>}

    {tab === "evolution" && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">TENDÊNCIAS DA EQUIPA</span><h3>Evolução ao longo dos jogos</h3></div><span>Filtros de época e tipo de jogo aplicados</span></div><div className="advanced-stat-charts"><BarChart title="Golos marcados e sofridos por jogo" items={trend}/><BarChart title="Classificação coletiva por jogo" items={teamTrend}/></div><p className="advanced-stat-footnote">A evolução da classificação só aparece nos encontros em que a classificação automática foi calculada e guardada. Os resultados continuam disponíveis mesmo quando não existem eventos detalhados.</p></section>}

    {tab === "matches" && <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">HISTÓRICO DE JOGOS</span><h3>Desempenho encontro a encontro</h3></div><span>{filteredMatches.length} jogos</span></div>
      <div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Data</th><th>Tipo</th><th>Resultado</th><th>Classificação coletiva</th><th>Ações registadas</th></tr></thead><tbody>{filteredMatches.slice().sort((a, b) => String(b.match_date || "").localeCompare(String(a.match_date || ""))).map(match => <tr key={match.id}><td>{match.match_date ? new Date(match.match_date + "T12:00:00").toLocaleDateString("pt-PT") : "—"}</td><td>{match.match_type === "friendly" ? "Amigável" : "Oficial"}</td><td>{match.home_score === null || match.away_score === null ? "—" : match.home_is_own_team ? match.home_score + " – " + match.away_score : match.away_score + " – " + match.home_score}</td><td>{filteredTeamRatings.find(row => row.match_id === match.id)?.rating.toFixed(2) ?? "—"}</td><td>{filteredEvents.filter(row => row.match_id === match.id).length || "—"}</td></tr>)}</tbody></table></div>
    </section>}
    
  </div>;
}
