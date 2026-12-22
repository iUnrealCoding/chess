import { describe, expect, it } from "vitest";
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
  });

  it("keeps games isolated by tab and origin", () => {
    const tracker = new ExternalGameTracker();
    const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    tracker.observe(1, "https://one.test", fen);
    expect(tracker.get(1, "https://two.test")).toBeNull();
    expect(tracker.get(2, "https://one.test")).toBeNull();
  });

  it("resets history when multiple moves or an unexpected position are observed", () => {
    const tracker = new ExternalGameTracker();
    tracker.observe(1, "https://example.test", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    const result = tracker.observe(1, "https://example.test", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2");
    expect(result.transition).toBe("resync");
    expect(result.session.historyUci).toEqual([]);
  });
});
