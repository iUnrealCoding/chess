import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { chooseThinkBudget, createClock, TIME_CONTROLS } from "../src/clock";
import { chooseHumanMove, emptyProfile } from "../src/human";
import { identifyOpening } from "../src/openings";
import { archiveGame, emptyMemory } from "../src/memory";

describe("humanized chess foundations", () => {
  it("keeps the adaptive search budget inside a practical clock range", () => {
    const clock = createClock(TIME_CONTROLS.rapid);
    clock.active = "b";
    const budget = chooseThinkBudget(new Chess().fen(), clock, "b", 1);
    expect(budget).toBeGreaterThanOrEqual(250);
    expect(budget).toBeLessThanOrEqual(25_000);
  });

  it("never chooses a candidate outside the safety tolerance", () => {
    const lines = [
      { multipv: 1, score: 0, mate: 3, pv: ["e2e4"] },
      { multipv: 2, score: 350, mate: null, pv: ["d2d4"] }
    ];
    expect(chooseHumanMove(lines, "adaptive", emptyProfile(), new Chess().fen())).toBe("e2e4");
  });

  it("chooses only among legal, near-equal candidates", () => {
    const fen = new Chess().fen();
    const lines = [
      { multipv: 1, score: 0, mate: null, pv: ["e2e4"] },
      { multipv: 2, score: -8, mate: null, pv: ["d2d4"] },
      { multipv: 3, score: -250, mate: null, pv: ["a2a4"] }
    ];
    const selected = chooseHumanMove(lines, "universal", emptyProfile(), fen);
    expect(["e2e4", "d2d4"]).toContain(selected);
  });

  it("recognizes a familiar opening sequence", () => {
    const chess = new Chess();
    chess.move("e4"); chess.move("e5"); chess.move("Nf3"); chess.move("Nc6"); chess.move("Bc4");
    expect(identifyOpening(chess.pgn()).name).toBe("Italian Game");
  });

  it("archives completed games without exceeding the memory model", () => {
    const memory = archiveGame(emptyMemory(), {
      id: "test-game",
      playedAt: "2026-01-01T00:00:00.000Z",
      pgn: "",
      result: "1-0",
      aiScore: 0,
      opponentElo: 1800,
      style: "adaptive",
      opening: "Italian Game",
      plies: 20,
      notes: []
    });
    expect(memory.games).toHaveLength(1);
    expect(memory.profile.games).toBe(1);
    expect(memory.profile.preferredOpenings["Italian Game"]).toBe(1);
  });
});
