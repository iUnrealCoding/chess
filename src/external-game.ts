import { Chess } from "chess.js";

export type ExternalGameSession = {
  tabId: number;
  origin: string;
  initialFen: string;
  currentFen: string;
  historyUci: string[];
  lastPlacement: string;
  updatedAt: number;
  historyComplete: boolean;
  status: "tracking" | "resync-required" | "game-over";
  message: string;
};

export type ExternalObservation = {
  session: ExternalGameSession;
  transition: "new-game" | "same-position" | "single-move" | "resync";
  lastMoveUci?: string;
};

const placement = (fen: string) => fen.split(" ")[0];

export class ExternalGameTracker {
  private sessions = new Map<number, ExternalGameSession>();

  restore(items: ExternalGameSession[]): void {
    this.sessions.clear();
    for (const item of items) {
      if (Number.isInteger(item.tabId) && item.origin && item.currentFen) {
        try { new Chess(item.currentFen); this.sessions.set(item.tabId, item); } catch { /* discard corrupt tab session */ }
      }
    }
  }

  get(tabId: number, origin: string): ExternalGameSession | null {
    const value = this.sessions.get(tabId);
    return value?.origin === origin ? value : null;
  }

  observe(tabId: number, origin: string, fen: string): ExternalObservation {
    const next = new Chess(fen);
    const currentPlacement = placement(fen);
    const previous = this.get(tabId, origin);
    if (!previous || currentPlacement === placement(new Chess().fen()) && next.turn() === "w") {
      const session: ExternalGameSession = {
        tabId, origin, initialFen: fen, currentFen: fen, historyUci: [],
        lastPlacement: currentPlacement, updatedAt: Date.now(),
        historyComplete: currentPlacement === placement(new Chess().fen()),
        status: next.isGameOver() ? "game-over" : "tracking",
        message: "Tracking started at the first observed position. Full pre-scan history is unavailable."
      };
      this.sessions.set(tabId, session);
      return { session, transition: "new-game" };
    }
    if (previous.currentFen === fen) {
      previous.updatedAt = Date.now();
      previous.status = next.isGameOver() ? "game-over" : previous.status;
      this.sessions.set(tabId, previous);
      return { session: previous, transition: "same-position" };
    }

    const prior = new Chess(previous.currentFen);
    const matches = prior.moves({ verbose: true }).flatMap(move => {
      const trial = new Chess(previous.currentFen);
      trial.move({ from: move.from, to: move.to, promotion: move.promotion });
      return placement(trial.fen()) === currentPlacement && trial.turn() === next.turn() ? [{ move, resultingFen: trial.fen() }] : [];
    });
    if (matches.length === 1) {
      const { move, resultingFen } = matches[0];
      const uci = move.from + move.to + (move.promotion ?? "");
      const session: ExternalGameSession = {
        ...previous, currentFen: resultingFen, lastPlacement: currentPlacement,
        historyUci: [...previous.historyUci, uci].slice(-256),
        updatedAt: Date.now(), status: next.isGameOver() ? "game-over" : "tracking",
        message: previous.historyComplete
          ? "Move history tracked from the initial position."
          : "Move history tracked since the first scan; earlier moves are unknown."
      };
      this.sessions.set(tabId, session);
      return { session, transition: "single-move", lastMoveUci: uci };
    }

    const session: ExternalGameSession = {
      ...previous, initialFen: fen, currentFen: fen, lastPlacement: currentPlacement,
      historyUci: [], updatedAt: Date.now(), historyComplete: false,
      status: "resync-required",
      message: matches.length ? "Ambiguous transition. History was reset safely." : "More than one move may have occurred, or the board state changed unexpectedly. History was reset; confirm the current position."
    };
    this.sessions.set(tabId, session);
    return { session, transition: "resync" };
  }

  confirmPosition(tabId: number, origin: string, fen: string): ExternalGameSession {
    const board = new Chess(fen);
    const previous = this.get(tabId, origin);
    const session: ExternalGameSession = {
      tabId, origin, initialFen: fen, currentFen: fen, historyUci: [],
      lastPlacement: placement(fen), updatedAt: Date.now(), historyComplete: false,
      status: board.isGameOver() ? "game-over" : "tracking",
      message: previous
        ? "Position and side to move manually confirmed. Earlier move history was reset."
        : "Position manually confirmed. Tracking begins here; earlier move history is unknown."
    };
    this.sessions.set(tabId, session);
    return session;
  }

  all(): ExternalGameSession[] { return [...this.sessions.values()]; }
}
