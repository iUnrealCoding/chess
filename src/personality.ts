import type { Style, HumanProfile } from "./human";

export type PersonalityState = {
  style: Style;
  aggression: number;
  riskTolerance: number;
  positionalPatience: number;
  simplificationBias: number;
  consistency: number;
};

type GameObservations = {
  userCaptures: number;
  userChecks: number;
  userEarlyQueenMoves: number;
  userCastles: number;
  aiStyle?: Style;
  aiResult?: number;
};

export function derivePersonality(profile: HumanProfile, selected: Style): PersonalityState {
  const weights = profile.styleWeights ?? { attacking: 0.2, positional: 0.25, technical: 0.2, universal: 0.35 };
  const learned = Object.entries(weights).sort((a,b) => b[1] - a[1])[0]?.[0] ?? "universal";
  const style = selected === "adaptive" ? learned as Style : selected;
  const patterns = profile.opponentPatterns;
  const opponentAggression = patterns && patterns.gamesObserved > 0
    ? Math.min(1, (patterns.checks + patterns.captures * 0.25) / patterns.gamesObserved / 4)
    : 0.5;
  const aggression = clamp(profile.aggression, 0, 100) / 100;
  const riskTolerance = clamp(profile.risk, 0, 100) / 100;
  const recent = profile.recentResults.slice(-8);
  const recentForm = recent.length ? recent.reduce((sum,value)=>sum+value,0)/recent.length : 0.5;
  const adaptiveRisk = clamp(riskTolerance + (recentForm < 0.4 ? 0.08 : recentForm > 0.75 ? -0.05 : 0), 0, 1);
  const positionalPatience = style === "positional" ? 0.85 : style === "attacking" ? 0.35 : 0.62;
  const simplificationBias = style === "technical" ? 0.82 : style === "attacking" ? 0.28 : 0.55;
  return {
    style,
    aggression: clamp(aggression * 0.75 + opponentAggression * 0.25, 0, 1),
    riskTolerance: clamp(adaptiveRisk * 0.8 + (1 - opponentAggression) * 0.2, 0, 1),
    positionalPatience,
    simplificationBias,
    consistency: 0.9
  };
}

export function learnFromGame(profile: HumanProfile, observations: GameObservations): HumanProfile {
  const count = profile.opponentPatterns?.gamesObserved ?? 0;
  const nextCount = count + 1;
  const blend = (oldValue: number, value: number) => oldValue + (value - oldValue) / Math.min(12, nextCount);
  const weights = {
    attacking: profile.styleWeights?.attacking ?? 0.2,
    positional: profile.styleWeights?.positional ?? 0.25,
    technical: profile.styleWeights?.technical ?? 0.2,
    universal: profile.styleWeights?.universal ?? 0.35
  };
  if (observations.aiStyle && observations.aiStyle !== "adaptive") {
    const key = observations.aiStyle as keyof typeof weights;
    const outcome = clamp(observations.aiResult ?? 0.5, 0, 1);
    // Small reinforcement updates prevent a single result from rewriting identity.
    weights[key] = clamp(weights[key] + (outcome - 0.5) * 0.025, 0.05, 0.7);
    const total = Object.values(weights).reduce((sum,value)=>sum+value,0);
    for (const style of Object.keys(weights) as Array<keyof typeof weights>) weights[style] /= total;
  }
  return {
    ...profile,
    aggression: clamp(profile.aggression + (observations.userChecks > 2 ? 1 : -0.25), 15, 85),
    risk: clamp(profile.risk + (observations.userCaptures > 4 ? 0.5 : -0.1), 15, 85),
    opponentPatterns: {
      captures: blend(profile.opponentPatterns?.captures ?? 0, observations.userCaptures),
      checks: blend(profile.opponentPatterns?.checks ?? 0, observations.userChecks),
      queenMovesEarly: blend(profile.opponentPatterns?.queenMovesEarly ?? 0, observations.userEarlyQueenMoves),
      castling: blend(profile.opponentPatterns?.castling ?? 0, observations.userCastles),
      gamesObserved: nextCount
    },
    styleWeights: weights
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : 0));
}
