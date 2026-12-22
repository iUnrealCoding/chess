import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { ExternalGameTracker } from "./external-game";

describe("ExternalGameTracker", () => {
  it("tracks a single legal move and preserves UCI history", () => {
    const tracker = new ExternalGameTracker();
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const first = tracker.observe(1, "https://example.test", start);
    expect(first.transition).toBe("new-game");
    const next = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
    const move = tracker.observe(1, "https://example.test", next);
    expect(move.transition).toBe("single-move");
    expect(move.lastMoveUci).toBe("e2e4");
    expect(move.session.historyUci).toEqual(["e2e4"]);
    expect(move.session.currentFen).toContain(" b KQkq - ");
  });

  it("does not truncate history while keeping the original starting FEN", () => {
    const tracker = new ExternalGameTracker();
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    tracker.restore([{
      tabId: 20, origin: "https://long.test", initialFen: start, currentFen: start,
      historyUci: Array.from({ length: 256 }, () => "a2a3"), lastPlacement: start.split(" ")[0],
      updatedAt: Date.now(), historyComplete: false, status: "tracking", message: "test"
    }]);
    const next = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const result = tracker.observe(20, "https://long.test", next);
    expect(result.transition).toBe("single-move");
    expect(result.session.historyUci).toHaveLength(257);
  });

  it("does not mistake a legal knight cycle back to the initial layout for a new game", () => {
    const tracker = new ExternalGameTracker();
    const game = new Chess();
    tracker.observe(12, "https://repeat.test", game.fen());
    const moves = [["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"]];
    let last: ReturnType<ExternalGameTracker["observe"]> | null = null;
    for (const [from, to] of moves) {
      game.move({ from: from as never, to: to as never });
      last = tracker.observe(12, "https://repeat.test", game.fen());
    }
    expect(last?.transition).toBe("single-move");
    expect(last?.session.historyUci).toEqual(["g1f3", "g8f6", "f3g1", "f6g8"]);
  });

  it("preserves a legally capturable en-passant square", () => {
    const tracker = new ExternalGameTracker();
    const start = "rnbqkbnr/pppppppp/8/3P4/8/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1";
    tracker.observe(3, "https://ep.test", start);
    const result = tracker.observe(3, "https://ep.test", "rnbqkbnr/pppp1ppp/8/3Pp3/8/8/PPP1PPPP/RNBQKBNR w KQkq e6 0 2");
    expect(result.transition).toBe("single-move");
    expect(result.lastMoveUci).toBe("e7e5");
    expect(result.session.currentFen).toContain(" w KQkq e6 ");
  });

  it("preserves castling rights through a tracked castle", () => {
    const tracker = new ExternalGameTracker();
    const start = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    tracker.observe(4, "https://castle.test", start);
    const result = tracker.observe(4, "https://castle.test", "r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1");
    expect(result.transition).toBe("single-move");
    expect(result.lastMoveUci).toBe("e1g1");
    expect(result.session.currentFen).toContain(" b kq ");
  });

  it("keeps games isolated by tab and origin", () => {
    const tracker = new ExternalGameTracker();
    const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    tracker.observe(1, "https://one.test", fen);
    expect(tracker.get(1, "https://two.test")).toBeNull();
    expect(tracker.get(2, "https://one.test")).toBeNull();
  });

  it("resumes tracking from a manually confirmed resynchronization point", () => {
    const tracker = new ExternalGameTracker();
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    tracker.observe(9, "https://confirm.test", start);
    const uncertain = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w - - 0 1";
    const reset = tracker.observe(9, "https://confirm.test", uncertain);
    expect(reset.transition).toBe("resync");
    const confirmedFen = uncertain.replace(" w ", " b ");
    const confirmed = tracker.confirmPosition(9, "https://confirm.test", confirmedFen);
    expect(confirmed.status).toBe("tracking");
    expect(confirmed.historyUci).toEqual([]);
    const next = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w - e6 0 2";
    const move = tracker.observe(9, "https://confirm.test", next);
    expect(move.transition).toBe("single-move");
    expect(move.lastMoveUci).toBe("e7e5");
  });

  it("resets history when multiple moves or an unexpected position are observed", () => {
    const tracker = new ExternalGameTracker();
    tracker.observe(1, "https://example.test", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    const result = tracker.observe(1, "https://example.test", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2");
    expect(result.transition).toBe("resync");
    expect(result.session.historyUci).toEqual([]);
  });
});
