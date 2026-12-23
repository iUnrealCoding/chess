/**
 * Match-based strength estimation.
 *
 * UCI_LimitStrength's UCI_Elo value is a control input, not a measured rating.
 * This module estimates performance only from completed games against opponents
 * with known ratings. Use fixed time controls and separate color-balanced batches.
 */
export type MatchResult = "win" | "draw" | "loss";
export type RatedGame = { opponentElo: number; result: MatchResult; timeControl?: string; aiColor?: "w" | "b" };
export type CalibrationRecord = RatedGame & { id: string; playedAt: string };

export type StrengthEstimate = {
  games: number;
  scoreRate: number;
  estimatedElo: number;
  standardError: number;
  lower95: number;
  upper95: number;
  reliable: boolean;
  colorBalanced: boolean;
};

const MIN_GAMES_FOR_SIGNAL = 100;

/** Approximate Elo performance difference from a score percentage. */
export function performanceDifference(scoreRate: number): number {
  const p = Math.max(0.01, Math.min(0.99, scoreRate));
  const difference = Math.round(-400 * Math.log10(1 / p - 1));
  return Object.is(difference, -0) ? 0 : difference;
}

/**
 * Estimate performance rating relative to the average opponent rating.
 * The interval is a normal approximation and should be treated as a
 * calibration aid, not an official federation rating.
 */
export function estimateStrength(games: RatedGame[], timeControl?: string): StrengthEstimate | null {
  const valid = games.filter(game =>
    (!timeControl || game.timeControl === timeControl)
    && Number.isFinite(game.opponentElo)
    && game.opponentElo >= 500
    && game.opponentElo <= 3500
    && (game.result === "win" || game.result === "draw" || game.result === "loss")
  );
  if (!valid.length) return null;

  const score = valid.reduce((sum, game) =>
    sum + (game.result === "win" ? 1 : game.result === "draw" ? 0.5 : 0), 0);
  const scoreRate = score / valid.length;
  const averageOpponent = valid.reduce((sum, game) => sum + game.opponentElo, 0) / valid.length;
  const estimatedElo = Math.round(averageOpponent + performanceDifference(scoreRate));
  // Clamp only the uncertainty calculation: perfect finite samples still have uncertainty.
  const uncertaintyRate = Math.max(0.01, Math.min(0.99, scoreRate));
  const variance = uncertaintyRate * (1 - uncertaintyRate);
  const standardError = Math.round(400 / (Math.LN10 * Math.sqrt(Math.max(1e-8, variance * valid.length))));
  const margin = 1.96 * standardError;
  const whiteGames=valid.filter(game=>game.aiColor==="w").length;
  const blackGames=valid.filter(game=>game.aiColor==="b").length;
  const colorBalanced=valid.every(game=>game.aiColor==="w"||game.aiColor==="b")
    && Math.min(whiteGames,blackGames)>=30
    && Math.abs(whiteGames-blackGames)<=Math.max(20,valid.length*0.25);

  return {
    games: valid.length,
    scoreRate,
    estimatedElo,
    standardError,
    lower95: Math.round(estimatedElo - margin),
    upper95: Math.round(estimatedElo + margin),
    reliable: valid.length >= MIN_GAMES_FOR_SIGNAL && colorBalanced,
    colorBalanced
  };
}

/** A conservative product clamp; it never claims the configured value is measured Elo. */
export function clampStrengthTarget(value: number): number {
  if (!Number.isFinite(value)) return 1800;
  return Math.max(1400, Math.min(2200, Math.round(value / 50) * 50));
}
