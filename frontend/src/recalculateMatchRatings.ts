import { supabase } from "./lib/supabase";
import { calculatePlayerRating, calculateTeamRating, hasMinimumMinutesForRating, seasonLabelFromDate, type RatingEvent } from "./matchRatings";

type MatchForRatings = { id: string; home_score: number | null; away_score: number | null; home_is_own_team: boolean; status?: string; match_date?: string | null };
type LineupRow = { player_id: string; period: number; position: string; is_starting: boolean };
type SubstitutionRow = { player_out_id: string; player_in_id: string; period: number; minute: number; second: number };
type PositionRow = { player_id: string; period: number; position: string; position_slot: string | null; start_minute: number; start_second: number; end_minute: number | null; end_second: number | null };
type PlayerPositionRow = { id: string; positions: string[] | null };
type ClockRow = { period: number; elapsed_seconds: number; regular_period_duration_seconds: number; is_running: boolean; started_at: string | null; number_of_periods: number; overtime_allowed: boolean };
export type StoredPlayerRating = { player_id: string; rating: number | null; minutes_played: number; goals: number; assists: number; goals_conceded: number; stats: Record<string, number>; is_starting: boolean; substitute_appearances: number; position_minutes: Record<string, number> };
const secondsAt = (minute: number | null | undefined, second: number | null | undefined) => (Number(minute) || 0) * 60 + (Number(second) || 0);
const round2 = (value: number) => Math.round(value * 100) / 100;

export async function recalculateMatchRatings(matchInput: MatchForRatings | string): Promise<{ playerRatings: StoredPlayerRating[]; teamRating: number | null }> {
  let match: MatchForRatings;
  if (typeof matchInput === "string") {
    const { data, error } = await supabase.from("competition_matches").select("id,home_score,away_score,home_is_own_team,match_date,status").eq("id", matchInput).single();
    if (error) throw error;
    match = data as MatchForRatings;
  } else match = matchInput;

  const [lineupsResult, substitutionsResult, positionsResult, eventsResult, clockResult, existingResult] = await Promise.all([
    supabase.from("match_lineups").select("player_id,period,position,is_starting").eq("match_id", match.id),
    supabase.from("match_substitutions").select("player_out_id,player_in_id,period,minute,second").eq("match_id", match.id).order("period").order("minute").order("second"),
    supabase.from("match_player_position_periods").select("player_id,period,position,position_slot,start_minute,start_second,end_minute,end_second").eq("match_id", match.id),
    supabase.from("match_events").select("player_id,event_type,team_side,details").eq("match_id", match.id),
    supabase.from("match_clock_state").select("period,elapsed_seconds,regular_period_duration_seconds,is_running,started_at,number_of_periods,overtime_allowed").eq("match_id", match.id).maybeSingle(),
    supabase.from("match_player_ratings").select("player_id").eq("match_id", match.id)
  ]);
  for (const result of [lineupsResult, substitutionsResult, positionsResult, eventsResult, clockResult, existingResult]) {
    if (result.error && result.error.code !== "42P01") throw result.error;
  }

  const lineups = (lineupsResult.data ?? []) as LineupRow[];
  const substitutions = (substitutionsResult.data ?? []) as SubstitutionRow[];
  const positions = (positionsResult.data ?? []) as PositionRow[];
  const events = (eventsResult.data ?? []) as (RatingEvent & { team_side: string })[];
  const clock = (clockResult.data ?? null) as ClockRow | null;
  const ownEvents = events.filter(event => event.team_side === "own") as RatingEvent[];
  const participantIds = [...new Set([...lineups.map(row => row.player_id), ...positions.map(row => row.player_id), ...substitutions.flatMap(row => [row.player_out_id, row.player_in_id])])];
  const playerPositionsResult = participantIds.length ? await supabase.from("players").select("id,positions").in("id", participantIds) : { data: [], error: null };
  if (playerPositionsResult.error) throw playerPositionsResult.error;
  const primaryPositionByPlayer = new Map(((playerPositionsResult.data ?? []) as PlayerPositionRow[]).map(row => [row.id, row.positions?.[0] ?? ""]));
  const maxPeriod = Math.max(0, ...lineups.map(row => row.period), ...substitutions.map(row => row.period), ...positions.map(row => row.period));
  const configuredPeriods = clock?.number_of_periods ?? Math.max(2, maxPeriod);
  const totalPeriods = Math.max(maxPeriod, configuredPeriods + (clock?.overtime_allowed ? 2 : 0));
  const regularDuration = Number(clock?.regular_period_duration_seconds) || 0;
  const minutesByPlayer = new Map<string, number>();
  const positionMinutesByPlayer = new Map<string, Record<string, number>>();
  const startingIds = new Set(lineups.filter(row => row.period === 1 && row.is_starting).map(row => row.player_id));
  const substituteAppearances = new Map<string, number>();

  for (const sub of substitutions) substituteAppearances.set(sub.player_in_id, (substituteAppearances.get(sub.player_in_id) ?? 0) + 1);
  for (let period = 2; period <= totalPeriods; period++) {
    const previousParticipants = new Set(lineups.filter(row => row.period < period && row.is_starting).map(row => row.player_id));
    for (const row of lineups.filter(row => row.period === period && row.is_starting)) {
      if (!previousParticipants.has(row.player_id) && !substitutions.some(sub => sub.player_in_id === row.player_id)) {
        substituteAppearances.set(row.player_id, (substituteAppearances.get(row.player_id) ?? 0) + 1);
      }
    }
  }

  for (let period = 1; period <= totalPeriods; period++) {
    const periodPositions = positions.filter(row => row.period === period);
    const lastRecordedEnd = periodPositions.reduce((max, row) => row.end_minute === null ? max : Math.max(max, secondsAt(row.end_minute, row.end_second)), 0);
    const liveElapsed = clock?.is_running && clock.started_at ? Math.max(0, Math.floor((Date.now() - new Date(clock.started_at).getTime()) / 1000)) : 0;
    const configuredDuration = period <= configuredPeriods ? regularDuration : 300;
    const durationSeconds = clock?.period === period ? Math.max(0, Number(clock.elapsed_seconds) + liveElapsed) : lastRecordedEnd || configuredDuration;
    if (durationSeconds <= 0) continue;

    const periodSubs = substitutions.filter(row => row.period === period);
    const expectedPlayers = new Set([
      ...lineups.filter(row => row.period === period && row.is_starting).map(row => row.player_id),
      ...periodSubs.flatMap(row => [row.player_out_id, row.player_in_id])
    ]);
    const positionsComplete = expectedPlayers.size > 0 && [...expectedPlayers].every(id => periodPositions.some(row => row.player_id === id));
    if (positionsComplete) {
      for (const row of periodPositions) {
        const start = secondsAt(row.start_minute, row.start_second);
        const end = row.end_minute === null ? durationSeconds : Math.min(durationSeconds, secondsAt(row.end_minute, row.end_second));
        const played = Math.max(0, end - start) / 60;
        if (played <= 0) continue;
        minutesByPlayer.set(row.player_id, (minutesByPlayer.get(row.player_id) ?? 0) + played);
        const byPosition = positionMinutesByPlayer.get(row.player_id) ?? {};
        const key = row.position_slot ?? row.position;
        byPosition[key] = (byPosition[key] ?? 0) + played;
        positionMinutesByPlayer.set(row.player_id, byPosition);
      }
    } else {
      const active = new Set(lineups.filter(row => row.period === period && row.is_starting).map(row => row.player_id));
      let cursor = 0;
      for (const sub of periodSubs) {
        const at = Math.min(durationSeconds, Math.max(cursor, secondsAt(sub.minute, sub.second)));
        for (const id of active) minutesByPlayer.set(id, (minutesByPlayer.get(id) ?? 0) + (at - cursor) / 60);
        cursor = at;
        active.delete(sub.player_out_id);
        active.add(sub.player_in_id);
      }
      for (const id of active) minutesByPlayer.set(id, (minutesByPlayer.get(id) ?? 0) + (durationSeconds - cursor) / 60);
    }
  }

  const playerRatings: StoredPlayerRating[] = [...minutesByPlayer.entries()].map(([playerId, minutes]) => {
    const playerEvents = ownEvents.filter(event => event.player_id === playerId);
    const playerPositionRows = positions.filter(row => row.player_id === playerId);
    const keeperActionTypes = ["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved","keeper_distribution_success","keeper_distribution_failed","keeper_exit_success","keeper_exit_failed","keeper_foot_play_success","keeper_foot_play_failed","keeper_goal_conceded"];
    const hasGoalkeeperActions = playerEvents.some(event => keeperActionTypes.includes(event.event_type));
    const hasGoalkeeperPosition = playerPositionRows.some(row => row.position_slot === "GR" || row.position === "GR" || row.position === "Guarda-Redes" || row.position === "Guarda-redes");
    const isGoalkeeper = primaryPositionByPlayer.get(playerId) === "GR" || hasGoalkeeperPosition || hasGoalkeeperActions;
    const playerLineups = lineups.filter(row => row.player_id === playerId && row.is_starting);
    const stats: Record<string, number> = Object.fromEntries([...new Set(playerEvents.map(event => event.event_type))].map(type => [type, playerEvents.filter(event => event.event_type === type).length]));
    // Conta os períodos em que a atleta integrou o cinco, usando os alinhamentos
    // como fonte principal e os intervalos de posição como complemento.
    const fivePeriods = new Set([
      ...lineups.filter(row => row.player_id === playerId && row.is_starting).map(row => row.period),
      ...playerPositionRows.map(row => row.period)
    ]);
    stats.five_appearances = fivePeriods.size;
    stats.second_five_appearances = fivePeriods.has(2) ? 1 : 0;
    // Uma titularidade por jogo: apenas o cinco inicial da 1.ª parte.
    stats.starting_five_appearances = startingIds.has(playerId) ? 1 : 0;
    for (const row of playerPositionRows) {
      const key = (row.position_slot ?? row.position).replace(/[^a-zA-Z0-9]+/g, "_").toLowerCase();
      const metric = "position_appearances_" + key;
      stats[metric] = (stats[metric] ?? 0) + 1;
    }
    return {
      player_id: playerId,
      rating: hasMinimumMinutesForRating(minutes) ? calculatePlayerRating({ playerId, minutes, events: ownEvents, isGoalkeeper }) : null,
      minutes_played: round2(minutes),
      goals: playerEvents.filter(event => event.event_type === "goal").length,
      assists: playerEvents.filter(event => event.event_type === "assist").length,
      goals_conceded: playerEvents.filter(event => event.event_type === "keeper_goal_conceded").length,
      stats,
      is_starting: startingIds.has(playerId),
      substitute_appearances: substituteAppearances.get(playerId) ?? 0,
      position_minutes: Object.fromEntries(Object.entries(positionMinutesByPlayer.get(playerId) ?? {}).map(([key, value]) => [key, round2(value)]))
    };
  });

  const ownScore = match.home_is_own_team ? match.home_score : match.away_score;
  const opponentScore = match.home_is_own_team ? match.away_score : match.home_score;
  const hasResult = ownScore !== null && opponentScore !== null;
  const team = hasResult || ownEvents.length > 0
    ? calculateTeamRating({ ownScore, opponentScore, events: ownEvents })
    : null;
  const currentIds = new Set(playerRatings.map(row => row.player_id));
  const staleIds = ((existingResult.data ?? []) as { player_id: string }[]).map(row => row.player_id).filter(id => !currentIds.has(id));
  if (staleIds.length) {
    const { error } = await supabase.from("match_player_ratings").delete().eq("match_id", match.id).in("player_id", staleIds);
    if (error) throw error;
  }
  if (playerRatings.length) {
    const { error } = await supabase.from("match_player_ratings").upsert(playerRatings.map(row => ({
      match_id: match.id, ...row, season_label: seasonLabelFromDate(match.match_date), match_date: match.match_date ?? null
    })), { onConflict: "match_id,player_id" });
    if (error) throw error;
  }
  if (team) {
    const { error: teamError } = await supabase.from("match_team_ratings").upsert({
      match_id: match.id, season_label: seasonLabelFromDate(match.match_date), match_date: match.match_date ?? null,
      rating: team.rating, components: team.components
    }, { onConflict: "match_id" });
    if (teamError) throw teamError;
  } else {
    const { error: teamDeleteError } = await supabase.from("match_team_ratings").delete().eq("match_id", match.id);
    if (teamDeleteError) throw teamDeleteError;
  }
  return { playerRatings, teamRating: team?.rating ?? null };
}

export async function recalculateCompletedMatchRatings(): Promise<number> {
  const { data, error } = await supabase.from("competition_matches")
    .select("id,home_score,away_score,home_is_own_team,match_date,status")
    .or("home_is_own_team.eq.true,away_is_own_team.eq.true")
    .eq("status", "completed").order("match_date", { ascending: true });
  if (error) throw error;
  const matches = (data ?? []) as MatchForRatings[];
  for (const match of matches) await recalculateMatchRatings(match);
  return matches.length;
}