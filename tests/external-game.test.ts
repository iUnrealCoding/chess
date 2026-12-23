import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { ExternalGameTracker } from "../src/external-game";

describe("ExternalGameTracker", () => {
  it("reconstructs one legal move and preserves the full FEN metadata", () => {
    const tracker = new ExternalGameTracker();
    const board = new Chess();
    tracker.observe(7, "https://chess.example", board.fen());
    board.move("e4");
    const result = tracker.observe(7, "https://chess.example", board.fen());
    expect(result.transition).toBe("single-move");
    expect(result.lastMoveUci).toBe("e2e4");
    expect(result.session.historyUci).toEqual(["e2e4"]);
    expect(result.session.currentFen).toBe(board.fen());
  });

  it("preserves en-passant targets and castling rights across observed moves", () => {
    const tracker = new ExternalGameTracker();
    const board = new Chess();
    tracker.observe(2, "https://chess.example", board.fen());
    for (const san of ["e4", "a6", "e5", "d5"]) {
      board.move(san);
      const observation = tracker.observe(2, "https://chess.example", board.fen());
      expect(observation.transition).toBe("single-move");
    }
    expect(tracker.get(2, "https://chess.example")?.currentFen).toBe(board.fen());
    board.move("exd6");
    const capture = tracker.observe(2, "https://chess.example", board.fen());
    expect(capture.lastMoveUci).toBe("e5d6");
    expect(capture.session.currentFen).toBe(board.fen());

    const castleTracker = new ExternalGameTracker();
    const castleBoard = new Chess();
    castleTracker.observe(3, "https://chess.example", castleBoard.fen());
    for (const san of ["Nf3", "Nf6", "g3", "g6", "Bg2", "Bg7", "O-O"]) {
      castleBoard.move(san);
      const observation = castleTracker.observe(3, "https://chess.example", castleBoard.fen());
      expect(observation.transition).toBe("single-move");
    }
    expect(castleTracker.get(3, "https://chess.example")?.currentFen).toBe(castleBoard.fen());
  });

  it("isolates sessions by tab and origin", () => {
    const tracker = new ExternalGameTracker();
    const board = new Chess();
    tracker.observe(1, "https://one.example", board.fen());
    expect(tracker.get(1, "https://one.example")).not.toBeNull();
    expect(tracker.get(2, "https://one.example")).toBeNull();
    expect(tracker.get(1, "https://two.example")).toBeNull();
  });

  it("resets uncertain history after multiple missed moves", () => {
    const tracker = new ExternalGameTracker();
    const board = new Chess();
    tracker.observe(4, "https://chess.example", board.fen());
    board.move("e4");
    board.move("e5");
    const result = tracker.observe(4, "https://chess.example", board.fen());
    expect(result.transition).toBe("resync");
    expect(result.session.historyUci).toEqual([]);
    expect(result.session.status).toBe("resync-required");
    expect(result.session.historyComplete).toBe(false);
  });

  it("requires a fresh explicit confirmation after an ambiguous transition", () => {
    const tracker = new ExternalGameTracker();
    const board = new Chess();
    tracker.observe(5, "https://chess.example", board.fen());
    board.move("d4");
    board.move("d5");
    tracker.observe(5, "https://chess.example", board.fen());
    const confirmed = tracker.confirmPosition(5, "https://chess.example", board.fen());
    expect(confirmed.status).toBe("tracking");
    expect(confirmed.historyUci).toEqual([]);
    expect(confirmed.historyComplete).toBe(false);
    expect(confirmed.message).toContain("manually confirmed");
  });
});
