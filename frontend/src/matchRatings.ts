export type RatingEvent = { player_id: string | null; event_type: string; details?: Record<string, unknown> };
export type PlayerRatingInput = { playerId: string; minutes: number; events: RatingEvent[]; isGoalkeeper?: boolean };

const FIELD_WEIGHTS: Record<string, number> = {
  goal: 1.2, assist: 0.9, key_pass: 0.24,
  shot_on_target: 0.1, shot_off_target: -0.05, shot_post: 0.02,
  dribble_success: 0.1, dribble_failed: -0.1,
  pass_success: 0.025, pass_failed: -0.06,
  recovery: 0.14, interception: 0.16, tackle: 0.13, turnover: -0.2,
  big_chance_converted: 0.4, big_chance_missed: -0.4,
  foul_suffered: 0.04, foul_committed: -0.1,
  yellow_card: -0.5, red_card: -1.5,
  keeper_save_incomplete: 0.06, keeper_save_complete: 0.2, keeper_difficult_save: 0.42,
  keeper_big_chance_saved: 0.75, keeper_distribution_success: 0.06, keeper_distribution_failed: -0.1,
  keeper_exit_success: 0.1, keeper_exit_failed: -0.14,
  keeper_foot_play_success: 0.07, keeper_foot_play_failed: -0.1,
  keeper_goal_conceded: -0.22, error_causing_goal: -1.2,
};
const round = (value: number) => Math.round(value * 100) / 100;
const clamp = (value: number, min = 0, max = 10) => Math.max(min, Math.min(max, value));

export function calculatePlayerRating(input: PlayerRatingInput): number {
  const relevant = input.events.filter(event => event.player_id === input.playerId);
  const raw = relevant.reduce((sum, event) => {
    const isKeeperAction = event.event_type.startsWith("keeper_");
    if (isKeeperAction && !input.isGoalkeeper) return sum;
    return sum + (FIELD_WEIGHTS[event.event_type] ?? 0);
  }, 0);
  // Normaliza a contribuição para 20 minutos, sem deixar participações curtas
  // amplificar excessivamente uma única ação.
  const exposure = Math.max(0.5, Math.min(1.35, 20 / Math.max(15, input.minutes)));
  return round(clamp(6 + raw * exposure));
}

export type TeamRatingInput = {
  ownScore: number | null;
  opponentScore: number | null;
  events: RatingEvent[];
  ownPossessionPercent: number | null;
};
export function calculateTeamRating(input: TeamRatingInput): { rating: number; components: Record<string, number> } {
  const own = input.events.filter(event => event.player_id !== null || event.event_type === "own_goal" || event.event_type === "keeper_goal_conceded");
  const count = (types: string[]) => own.filter(event => types.includes(event.event_type)).length;
  const goals = count(["goal", "own_goal"]);
  const shotsOn = count(["shot_on_target"]);
  const shots = count(["shot_on_target", "shot_off_target", "shot_post"]);
  const chancesWon = count(["big_chance_converted"]);
  const chancesMissed = count(["big_chance_missed"]);
  const passesWon = count(["pass_success"]);
  const passesLost = count(["pass_failed"]);
  const dribblesWon = count(["dribble_success"]);
  const dribblesLost = count(["dribble_failed"]);
  const defensiveActions = count(["recovery", "interception", "tackle"]);
  const turnovers = count(["turnover"]);
  const keeperSaves = count(["keeper_save_incomplete", "keeper_save_complete", "keeper_difficult_save", "keeper_big_chance_saved"]);
  const fouls = count(["foul_committed"]);
  const yellows = count(["yellow_card"]);
  const reds = count(["red_card"]);

  const result = input.ownScore === null || input.opponentScore === null ? 6
    : input.ownScore > input.opponentScore ? 9
      : input.ownScore === input.opponentScore ? 6 : 3;

  const shotAccuracy = shots ? shotsOn / shots : null;
  const chanceAttempts = chancesWon + chancesMissed;
  const chanceEfficiency = chanceAttempts ? chancesWon / chanceAttempts : null;
  const attackSignals = [shotAccuracy, chanceEfficiency].filter((value): value is number => value !== null);
  const attack = clamp(4.5 + goals * 0.65
    + (attackSignals.length ? attackSignals.reduce((sum, value) => sum + value * 2, 0) / attackSignals.length : 0)
    - chancesMissed * 0.12);

  const opponentGoals = input.opponentScore ?? 0;
  const defence = clamp(6 + Math.min(1.5, defensiveActions * 0.07)
    + Math.min(1.2, keeperSaves * 0.12) - opponentGoals * 0.5 - turnovers * 0.08);

  const passAttempts = passesWon + passesLost;
  const dribbleAttempts = dribblesWon + dribblesLost;
  const executionRates = [
    ...(passAttempts ? [passesWon / passAttempts] : []),
    ...(dribbleAttempts ? [dribblesWon / dribbleAttempts] : []),
  ];
  const technique = executionRates.length
    ? clamp(4 + executionRates.reduce((sum, rate) => sum + rate * 6, 0) / executionRates.length)
    : 6;

  const discipline = clamp(8 - fouls * 0.12 - yellows * 0.5 - reds * 1.5);
  // A posse não é tratada como objetivo em si: mais posse não significa
  // automaticamente melhor desempenho. É mostrada como indicador separado.
  const possession = input.ownPossessionPercent === null ? 6 : 6;
  const components = {
    result: round(result),
    attack: round(attack),
    defence: round(defence),
    technique: round(technique),
    discipline: round(discipline),
    possession: round(possession),
  };
  return {
    rating: round(result * 0.3 + attack * 0.25 + defence * 0.2 + technique * 0.2 + discipline * 0.05),
    components,
  };
}

export function seasonLabelFromDate(date: string | null | undefined): string {
  if (!date) return "Sem época";
  const parsed = new Date(date + "T12:00:00");
  if (Number.isNaN(parsed.getTime())) return "Sem época";
  const year = parsed.getFullYear();
  const start = parsed.getMonth() >= 6 ? year : year - 1;
  return `${start}/${start + 1}`;
}
