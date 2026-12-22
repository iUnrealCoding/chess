import type { EngineLine } from "./engine";

export type Style = "adaptive" | "attacking" | "positional" | "technical" | "universal";
export type HumanProfile = {
  games: number;
  aggression: number;
  risk: number;
  preferredOpenings: Record<string, number>;
  recentResults: number[];
};

export function chooseHumanMove(
  lines: EngineLine[],
  style: Style,
  profile: HumanProfile
): string | null {
  if (!lines.length) return null;
  const best = lines[0];
  const tolerance = style === "technical" ? 22 : style === "attacking" ? 42 : 32;
  const shortlist = lines.filter(line =>
    best.mate !== null ? line.mate === best.mate : best.score - line.score <= tolerance
  );
  if (shortlist.length <= 1) return best.pv[0] ?? null;

  // A deliberately conservative first-pass human preference model.
  // Tactical correctness remains anchored to the engine's MultiPV scores.
  const ranked = shortlist.map(line => {
    const move = line.pv[0] ?? "";
    let naturalness = 0;
    if (style === "attacking") naturalness += /[a-z][a-z][a-z][a-z][qrbn]?/.test(move) ? profile.aggression * 0.02 : 0;
    if (style === "positional" || style === "universal" || style === "adaptive") naturalness += 1;
    if (style === "technical") naturalness += 0.5;
    const strengthPenalty = (best.score - line.score) / Math.max(1, tolerance);
    return { move, utility: naturalness - strengthPenalty * 2 };
  }).sort((a,b) => b.utility-a.utility);

  return ranked[0]?.move ?? best.pv[0] ?? null;
}

export function emptyProfile(): HumanProfile {
  return { games: 0, aggression: 50, risk: 50, preferredOpenings: {}, recentResults: [] };
}
