import { Chess } from "chess.js";

export type TimeControl = { initialMs: number; incrementMs: number };
export type ClockState = { whiteMs: number; blackMs: number; incrementMs: number; active: "w" | "b" | null };

export const TIME_CONTROLS: Record<string, TimeControl> = {
  bullet: { initialMs: 60_000, incrementMs: 0 },
  blitz: { initialMs: 180_000, incrementMs: 2_000 },
  rapid: { initialMs: 600_000, incrementMs: 5_000 },
  classical: { initialMs: 1_800_000, incrementMs: 10_000 }
};

export function createClock(control: TimeControl): ClockState {
  return { whiteMs: control.initialMs, blackMs: control.initialMs, incrementMs: control.incrementMs, active: null };
}

export function remainingMs(clock: ClockState, side: "w" | "b"): number {
  return side === "w" ? clock.whiteMs : clock.blackMs;
}

/**
 * Estimates a practical think budget. It is not a fake delay: callers pass this
 * budget to the engine as its actual search time. A hard reserve protects later
 * critical positions and increment is treated as replenishment, not free time.
 */
export function chooseThinkBudget(
  fen: string,
  clock: ClockState,
  side: "w" | "b",
  fullMoveNumber: number
): number {
  const chess = new Chess(fen);
  const timeLeft = Math.max(0, remainingMs(clock, side));
  if (timeLeft === 0) return 0;
  const increment = clock.incrementMs;
  const legal = chess.moves({ verbose:true });
  const legalMoves = legal.length;
  const forcingMoves = legal.filter(move => Boolean(move.captured) || move.san.includes("+") || Boolean(move.promotion)).length;
  const pieces = fen.split(" ")[0].replace(/\//g, "").replace(/[0-9]/g, "").length;
  const inCheck = chess.isCheck();
  const reserve = Math.max(1_500, timeLeft * (timeLeft < 30_000 ? 0.12 : 0.08));
  const spendable = Math.max(250, timeLeft - reserve);
  const movesToGo = pieces <= 10 ? 12 : pieces <= 18 ? 18 : 28;
  const base = spendable / Math.max(4, movesToGo - Math.min(8, fullMoveNumber / 10));
  const complexity = 0.72
    + Math.min(0.9, Math.max(0, 30 - legalMoves) / 30)
    + (inCheck ? 0.45 : 0)
    + (pieces <= 12 ? 0.22 : 0)
    + (pieces >= 24 && legalMoves >= 30 ? 0.12 : 0)
    + Math.min(0.45, forcingMoves / Math.max(1, legalMoves) * 1.4);
  const incrementAllowance = Math.min(increment * 0.65, 2_500);
  const budget = base * complexity * 0.45 + incrementAllowance;
  const lowClockCap = timeLeft < 8_000 ? Math.max(250, timeLeft * 0.18) : timeLeft * 0.42;
  return Math.round(Math.min(timeLeft, Math.max(1, Math.min(budget, lowClockCap, 25_000))));
}

export function applyMoveToClock(clock: ClockState, side: "w" | "b", spentMs: number): ClockState {
  const next = { ...clock };
  const before = Math.max(0, remainingMs(clock, side));
  const spent = Math.max(0, Number.isFinite(spentMs) ? spentMs : 0);
  const flagged = before === 0 || spent >= before;
  const remaining = flagged ? 0 : before - spent + clock.incrementMs;
  if (side === "w") next.whiteMs = remaining;
  else next.blackMs = remaining;
  next.active = flagged ? null : side === "w" ? "b" : "w";
  return next;
}

/** Restore the pre-turn clock state when undoing one or two plies. */
export function restoreClockAfterUndo(
  history: ClockState[],
  plies: number,
  fallback: TimeControl,
  nextSide: "w" | "b" | null
): ClockState {
  const count = Math.min(2, Math.max(0, Math.floor(plies)));
  const snapshots = count ? history.splice(Math.max(0, history.length - count), count) : [];
  const restored = snapshots[0] ?? createClock(fallback);
  return { ...restored, active: nextSide };
}
