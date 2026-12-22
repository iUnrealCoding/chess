import type { Style, HumanProfile } from "./human";

export type PersonalityState = {
  style: Style;
  aggression: number;
  riskTolerance: number;
  positionalPatience: number;
  simplificationBias: number;
  consistency: number;
};

export function derivePersonality(profile: HumanProfile, selected: Style): PersonalityState {
  const weights = profile.styleWeights ?? { attacking: 0.25, positional: 0.25, technical: 0.25, universal: 0.25 };
  const learned = Object.entries(weights).sort((a,b) => b[1] - a[1])[0]?.[0] ?? "universal";
  const style = selected === "adaptive" ? learned as Style : selected;
  const aggression = clamp(profile.aggression, 0, 100) / 100;
  const riskTolerance = clamp(profile.risk, 0, 100) / 100;
  const positionalPatience = style === "positional" ? 0.85 : style === "attacking" ? 0.35 : 0.62;
  const simplificationBias = style === "technical" ? 0.82 : style === "attacking" ? 0.28 : 0.55;
  return { style, aggression, riskTolerance, positionalPatience, simplificationBias, consistency: 0.88 };
}

export function learnFromGame(profile: HumanProfile, observations: {
  userCaptures: number;
  userChecks: number;
  userEarlyQueenMoves: number;
  userCastles: number;
}): HumanProfile {
  const count = profile.opponentPatterns?.gamesObserved ?? 0;
  const nextCount = count + 1;
  const blend = (oldValue: number, value: number) => oldValue + (value - oldValue) / Math.min(12, nextCount);
  return {
    ...profile,
    opponentPatterns: {
      captures: blend(profile.opponentPatterns?.captures ?? 0, observations.userCaptures),
      checks: blend(profile.opponentPatterns?.checks ?? 0, observations.userChecks),
      queenMovesEarly: blend(profile.opponentPatterns?.queenMovesEarly ?? 0, observations.userEarlyQueenMoves),
      castling: blend(profile.opponentPatterns?.castling ?? 0, observations.userCastles),
      gamesObserved: nextCount
    }
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : 50));
}
