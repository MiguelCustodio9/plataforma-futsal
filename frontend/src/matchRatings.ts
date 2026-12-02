export type RatingEvent = { player_id: string | null; event_type: string; details?: Record<string, unknown> };
export type PlayerRatingInput = { playerId: string; minutes: number; events: RatingEvent[]; isGoalkeeper?: boolean };
const FIELD_WEIGHTS: Record<string, number> = {
  goal: 1.2, assist: 0.9, key_pass: 0.18, shot_on_target: 0.12, shot_off_target: -0.04, shot_post: -0.02,
  dribble_success: 0.08, dribble_failed: -0.08, pass_success: 0.02, pass_failed: -0.05,
  recovery: 0.12, interception: 0.15, tackle: 0.12, turnover: -0.18,
  big_chance_missed: -0.35, foul_committed: -0.1, yellow_card: -0.45, red_card: -1.4,
  keeper_save_incomplete: 0.08, keeper_save_complete: 0.18, keeper_difficult_save: 0.4,
  keeper_big_chance_saved: 0.7, keeper_distribution_success: 0.05, keeper_distribution_failed: -0.08,
  keeper_exit_success: 0.08, keeper_exit_failed: -0.12, keeper_foot_play_success: 0.06,
  keeper_foot_play_failed: -0.08, keeper_goal_conceded: -0.25, error_causing_goal: -1.2,
};
const round = (value: number) => Math.round(value * 100) / 100;
export function calculatePlayerRating(input: PlayerRatingInput): number {
  const relevant = input.events.filter(event => event.player_id === input.playerId);
  const weights = input.isGoalkeeper
    ? FIELD_WEIGHTS
    : Object.fromEntries(Object.entries(FIELD_WEIGHTS).filter(([key]) => !key.startsWith("keeper_")));
  const raw = relevant.reduce((sum, event) => sum + (weights[event.event_type] ?? 0), 0);
  const exposure = Math.max(0.5, Math.min(1.5, 20 / Math.max(10, input.minutes)));
  return round(Math.max(0, Math.min(10, 6 + raw * exposure)));
}
export type TeamRatingInput = {
  ownScore: number | null; opponentScore: number | null;
  events: RatingEvent[]; ownPossessionPercent: number | null;
};
export function calculateTeamRating(input: TeamRatingInput): { rating: number; components: Record<string, number> } {
  const goals = input.events.filter(e => e.event_type === "goal").length;
  const shots = input.events.filter(e => ["shot_on_target", "shot_off_target", "shot_post"].includes(e.event_type));
  const accuratePasses = input.events.filter(e => e.event_type === "pass_success").length;
  const failedPasses = input.events.filter(e => e.event_type === "pass_failed").length;
  const recoveries = input.events.filter(e => ["recovery", "interception", "tackle"].includes(e.event_type)).length;
  const keeperSaves = input.events.filter(e => e.event_type.startsWith("keeper_save_") || e.event_type === "keeper_big_chance_saved").length;
  const result = input.ownScore === null || input.opponentScore === null ? 6
    : input.ownScore > input.opponentScore ? 9 : input.ownScore === input.opponentScore ? 6 : 3;
  const attack = Math.min(10, 5 + goals * 1.1 + (shots.length ? Math.min(2, shots.filter(e => e.event_type === "shot_on_target").length / shots.length * 2) : 0));
  const defence = Math.min(10, Math.max(0, 6 + recoveries * 0.12 + keeperSaves * 0.2 - Math.max(0, (input.opponentScore ?? 0)) * 0.7));
  const totalPasses = accuratePasses + failedPasses;
  const technique = totalPasses ? Math.min(10, Math.max(0, 4 + accuratePasses / totalPasses * 6)) : 6;
  const possession = input.ownPossessionPercent === null ? 6 : Math.max(0, Math.min(10, 10 - Math.abs(input.ownPossessionPercent - 55) * 0.12));
  const components = { result: round(result), attack: round(attack), defence: round(defence), technique: round(technique), possession: round(possession) };
  return { rating: round(result * 0.35 + attack * 0.25 + defence * 0.2 + technique * 0.15 + possession * 0.05), components };
}
export function seasonLabelFromDate(date: string | null | undefined): string {
  if (!date) return "Sem época";
  const parsed = new Date(date + "T12:00:00");
  if (Number.isNaN(parsed.getTime())) return "Sem época";
  const year = parsed.getFullYear();
  const start = parsed.getMonth() >= 6 ? year : year - 1;
  return `${start}/${start + 1}`;
}
