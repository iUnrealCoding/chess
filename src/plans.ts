import { Chess } from "chess.js";

export type StrategicPlan = {
  kind: "development" | "central-control" | "king-safety" | "open-file" | "passed-pawn" | "king-attack";
  side: "w" | "b";
  target?: string;
  priority: number;
  explanation: string;
};

const CENTRAL = new Set(["c4","d4","e4","f4","c5","d5","e5","f5"]);

export function identifyStrategicPlans(fen: string): StrategicPlan[] {
  const chess = new Chess(fen);
  const side = chess.turn();
  const enemy = side === "w" ? "b" : "w";
  const board = chess.board();
  const pieces = board.flat().filter((piece): piece is NonNullable<typeof piece> => piece !== null);
  const plans: StrategicPlan[] = [];
  const undeveloped = pieces.filter(piece => piece.color === side
    && (piece.type === "n" || piece.type === "b")
    && (side === "w" ? piece.square[1] === "1" : piece.square[1] === "8"));
  if (undeveloped.length) plans.push({
    kind:"development", side, priority: Math.min(3, undeveloped.length),
    explanation:"Complete development and improve inactive minor pieces."
  });

  const castlingRights = fen.split(" ")[2] ?? "-";
  if ((side === "w" && (castlingRights.includes("K") || castlingRights.includes("Q")))
    || (side === "b" && (castlingRights.includes("k") || castlingRights.includes("q")))) {
    const king = pieces.find(piece => piece.color === side && piece.type === "k");
    if (king && (side === "w" ? king.square[1] === "1" : king.square[1] === "8")) {
      plans.push({ kind:"king-safety", side, priority:1.8, explanation:"Improve king safety and connect the rooks." });
    }
  }

  const centralPawns = pieces.filter(piece => piece.color === side && piece.type === "p" && CENTRAL.has(piece.square)).length;
  if (centralPawns < 2) plans.push({
    kind:"central-control", side, priority:1.2,
    explanation:"Contest central squares and improve piece activity."
  });

  for (let file = 0; file < 8; file++) {
    const fileName = "abcdefgh"[file];
    const hasPawn = pieces.some(piece => piece.type === "p" && piece.square[0] === fileName);
    if (!hasPawn && pieces.some(piece => piece.color === side && piece.type === "r")) {
      plans.push({ kind:"open-file", side, target:fileName, priority:1.4, explanation:`Use the open ${fileName}-file with a rook.` });
    }
  }

  const passed = pieces.find(piece => piece.color === side && piece.type === "p"
    && isPassedPawn(piece.square, enemy, pieces));
  if (passed) plans.push({
    kind:"passed-pawn", side, target:passed.square, priority:2.1,
    explanation:`Advance or support the passed pawn on ${passed.square}.`
  });

  const enemyKing = pieces.find(piece => piece.color === enemy && piece.type === "k");
  if (enemyKing) {
    const nearbyAttackers = pieces.filter(piece => piece.color === side
      && (piece.type === "q" || piece.type === "r" || piece.type === "b" || piece.type === "n")
      && Math.abs("abcdefgh".indexOf(piece.square[0]) - "abcdefgh".indexOf(enemyKing.square[0])) <= 2
      && Math.abs(Number(piece.square[1]) - Number(enemyKing.square[1])) <= 2).length;
    if (nearbyAttackers >= 2) plans.push({
      kind:"king-attack", side, target:enemyKing.square, priority:1.5,
      explanation:"Coordinate active pieces around the opposing king."
    });
  }
  return plans.sort((a,b)=>b.priority-a.priority);
}

export function scorePlanMove(fen: string, uci: string, plans: StrategicPlan[]): number {
  const chess = new Chess(fen);
  const from = uci.slice(0,2);
  const to = uci.slice(2,4);
  const piece = chess.get(from as never);
  if (!piece) return -5;
  let score = 0;
  try {
    const move = chess.move({ from, to, promotion:uci[4] as "q" | "r" | "b" | "n" | undefined });
    if ((move.flags.includes("k") || move.flags.includes("q")) && plans.some(plan=>plan.kind==="king-safety")) score += 2.4;
    if ((piece.type==="n" || piece.type==="b") && (from[1]==="1" || from[1]==="8") && plans.some(plan=>plan.kind==="development")) score += 1.5;
    if (CENTRAL.has(to) && plans.some(plan=>plan.kind==="central-control")) score += 1.2;
    if (piece.type==="r" && plans.some(plan=>plan.kind==="open-file" && plan.target===to[0])) score += 1.7;
    if (piece.type==="p" && plans.some(plan=>plan.kind==="passed-pawn" && plan.target===from)) score += 2.0;
    if (move.san.includes("+") && plans.some(plan=>plan.kind==="king-attack")) score += 1.0;
    if (move.captured && piece.type==="q") score += 1.2;
  } catch {
    return -5;
  }
  return score;
}

function isPassedPawn(square: string, enemy: "w" | "b", pieces: Array<{square:string;color:"w"|"b";type:string}>): boolean {
  const file = "abcdefgh".indexOf(square[0]);
  const rank = Number(square[1]);
  return !pieces.some(piece => {
    if (piece.color !== enemy || piece.type !== "p") return false;
    const enemyFile = "abcdefgh".indexOf(piece.square[0]);
    const enemyRank = Number(piece.square[1]);
    const ahead = enemy === "b" ? enemyRank < rank : enemyRank > rank;
    return ahead && Math.abs(enemyFile-file) <= 1;
  });
}
