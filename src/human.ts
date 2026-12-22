import { Chess } from "chess.js";
import type { EngineLine } from "./engine";
import { derivePersonality } from "./personality";
import { identifyStrategicPlans, scorePlanMove } from "./plans";

export type Style = "adaptive" | "attacking" | "positional" | "technical" | "universal";
export type HumanProfile = {
  games: number;
  aggression: number;
  risk: number;
  preferredOpenings: Record<string, number>;
  recentResults: number[];
  opponentPatterns?: {
    captures: number;
    checks: number;
    queenMovesEarly: number;
    castling: number;
    gamesObserved: number;
  };
  styleWeights?: Record<"attacking" | "positional" | "technical" | "universal", number>;
};

type MoveFeatures = {
  uci: string;
  naturalness: number;
  planFit: number;
  practical: number;
  scoreLoss: number;
  san: string;
};

const CENTER = new Set(["d4", "e4", "d5", "e5", "c4", "f4", "c5", "f5"]);

export function chooseHumanMove(
  lines: EngineLine[],
  style: Style,
  profile: HumanProfile,
  fen: string,
  previousMoves: string[] = []
): string | null {
  if (!lines.length) return null;
  const best = [...lines].sort((a,b) => a.multipv-b.multipv)[0];
  const personality = derivePersonality(profile, style);
  const plans = identifyStrategicPlans(fen);
  const tolerance = personality.style === "technical" ? 18
    : personality.style === "attacking" ? 34
    : personality.style === "positional" ? 26 : 28;

  const candidates = lines.flatMap(line => {
    const uci = line.pv[0];
    if (!uci || uci.length < 4) return [];
    const loss = evaluationLoss(best, line);
    if (!Number.isFinite(loss) || loss > tolerance) return [];
    if (best.mate !== null && line.mate !== null && Math.sign(best.mate) !== Math.sign(line.mate)) return [];
    const features = inspectMove(fen, uci, previousMoves, personality, plans, best.score);
    return [{ ...features, scoreLoss: loss }];
  });
  if (!candidates.length) return best.pv[0] ?? null;
  if (candidates.length === 1) return candidates[0].uci;

  const ranked = candidates.map(candidate => {
    const strengthCost = candidate.scoreLoss / Math.max(1, tolerance);
    const utility = candidate.naturalness * 0.48
      + candidate.planFit * 0.28
      + candidate.practical * 0.24
      - strengthCost * 2.4;
    return { ...candidate, utility };
  }).sort((a,b) => b.utility-a.utility);

  // Deterministic tie-breaking is intentional: no random move jitter masquerading as personality.
  return ranked[0]?.uci ?? best.pv[0] ?? null;
}

function evaluationLoss(best: EngineLine, candidate: EngineLine): number {
  if (best.mate !== null) {
    if (best.mate > 0) {
      if (candidate.mate === null || candidate.mate < 0) return 10_000;
      return Math.max(0, Math.abs(candidate.mate) - Math.abs(best.mate)) * 100;
    }
    if (candidate.mate === null) return 10_000;
    if (candidate.mate > 0) return 0;
    return Math.max(0, Math.abs(best.mate) - Math.abs(candidate.mate)) * 100;
  }
  if (candidate.mate !== null) return candidate.mate > 0 ? 0 : 10_000;
  return Math.max(0, best.score - candidate.score);
}

function inspectMove(
  fen: string,
  uci: string,
  previousMoves: string[],
  personality: ReturnType<typeof derivePersonality>,
  plans: ReturnType<typeof identifyStrategicPlans>,
  positionScore: number
): MoveFeatures {
  const chess = new Chess(fen);
  const side = chess.turn();
  const from = uci.slice(0,2);
  const to = uci.slice(2,4);
  const movingPiece = chess.get(from as never);
  const beforeMoveNumber = Number(fen.split(" ")[5] ?? "1");
  let san = uci;
  let naturalness = 0;
  let planFit = 0;
  let practical = 0;

  try {
    const move = chess.move({ from, to, promotion: uci[4] as "q" | "r" | "b" | "n" | undefined });
    san = move.san;
    if (move.flags.includes("k") || move.flags.includes("q")) {
      naturalness += 2.8;
      planFit += 2.2;
    }
    if (move.captured) {
      naturalness += 0.8;
      practical += 0.8;
    }
    if (move.san.includes("+") || move.san.includes("#")) {
      naturalness += 1.1 + personality.aggression;
      practical += 0.5;
    }
    if (move.promotion) {
      naturalness += 3;
      practical += 2;
    }
    if (movingPiece?.type === "p" && CENTER.has(to)) {
      naturalness += 1.2;
      planFit += 2.0;
    }
    if ((movingPiece?.type === "n" || movingPiece?.type === "b") && isHomeRank(from, side)) {
      naturalness += 1.8;
      planFit += 2.1;
    }
    if (movingPiece?.type === "q" && beforeMoveNumber <= 10 && !move.captured && !move.san.includes("+")) {
      naturalness -= 1.5;
      planFit -= 1.0;
    }
    if (movingPiece?.type === "k" && beforeMoveNumber < 20 && !move.flags.includes("k") && !move.flags.includes("q")) {
      naturalness -= 0.9;
    }
    const fileDistance = Math.abs("abcdefgh".indexOf(to[0]) - 3.5);
    const rankDistance = Math.abs(Number(to[1]) - (side === "w" ? 4.5 : 4.5));
    if (movingPiece?.type === "n" || movingPiece?.type === "b") {
      naturalness += Math.max(-0.4, 0.7 - (fileDistance + rankDistance) * 0.12);
    }
    const repeatedPieceMoves = previousMoves.slice(-6).filter(previous => previous.slice(0,2) === from).length;
    naturalness -= repeatedPieceMoves * 0.55;
    practical += move.captured ? 0.3 + personality.riskTolerance * 0.25 : 0;
    const forcingMove = Boolean(move.captured) || move.san.includes("+") || move.san.includes("#");
    if (positionScore > 150) {
      // A player who is clearly better often values clean conversion over needless chaos.
      if (move.captured) practical += personality.simplificationBias * 0.75;
      if (!forcingMove) practical += personality.positionalPatience * 0.25;
    } else if (positionScore < -150) {
      // When worse, practical chances and active counterplay become more valuable.
      if (forcingMove) practical += personality.riskTolerance * 0.85;
      else practical -= personality.riskTolerance * 0.18;
    } else if (!forcingMove) {
      practical += personality.positionalPatience * 0.2;
    }
    if (personality.style === "attacking") {
      naturalness += move.san.includes("+") ? 1.1 : 0;
      practical += personality.aggression * (move.captured ? 0.15 : 0.05);
    }
    if (personality.style === "positional") {
      planFit += CENTER.has(to) ? 1.0 : 0;
      planFit += movingPiece?.type === "p" ? 0.25 : 0;
    }
    if (personality.style === "technical") {
      practical += move.captured ? 0.5 : 0;
      practical += move.flags.includes("k") || move.flags.includes("q") ? 0.4 : 0;
    }
  } catch {
    return { uci, naturalness: -100, planFit: -100, practical: -100, scoreLoss: 0, san };
  }
  planFit += scorePlanMove(fen, uci, plans);
  return { uci, naturalness, planFit, practical, scoreLoss: 0, san };
}

function isHomeRank(square: string, side: "w" | "b") {
  return side === "w" ? square[1] === "1" : square[1] === "8";
}

export function emptyProfile(): HumanProfile {
  return {
    games: 0,
    aggression: 50,
    risk: 50,
    preferredOpenings: {},
    recentResults: [],
    opponentPatterns: { captures: 0, checks: 0, queenMovesEarly: 0, castling: 0, gamesObserved: 0 },
    styleWeights: { attacking: 0.25, positional: 0.25, technical: 0.25, universal: 0.25 }
  };
}

export function explainHumanMove(fen: string, uci: string): string {
  const chess = new Chess(fen);
  const piece = chess.get(uci.slice(0,2) as never);
  const move = chess.move({ from:uci.slice(0,2), to:uci.slice(2,4), promotion:uci[4] as "q" | "r" | "b" | "n" | undefined });
  const reasons: string[] = [];
  if (move.flags.includes("k") || move.flags.includes("q")) reasons.push("castles to improve king safety");
  if (move.captured) reasons.push(`captures the ${move.captured}`);
  if (move.san.includes("+") || move.san.includes("#")) reasons.push("creates a forcing check");
  if (piece?.type === "p" && CENTER.has(move.to)) reasons.push("contests central space");
  if ((piece?.type === "n" || piece?.type === "b") && isHomeRank(move.from, move.color)) reasons.push("develops a minor piece");
  if (piece?.type === "r") reasons.push("improves rook activity");
  if (piece?.type === "q" && move.captured) reasons.push("uses the queen to win material");
  if (!reasons.length) reasons.push("improves piece placement while preserving the position's balance");
  return `${move.san}: ${reasons.join("; ")}.`;
}
