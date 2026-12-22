import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { applyMoveToClock, chooseThinkBudget, createClock, restoreClockAfterUndo, TIME_CONTROLS } from "../src/clock";
import { chooseHumanMove, emptyProfile } from "../src/human";
import { identifyOpening } from "../src/openings";
import { archiveGame, emptyMemory, normalizeMemory, normalizeSettings } from "../src/memory";
import { identifyStrategicPlans, scorePlanMove } from "../src/plans";
import { derivePersonality } from "../src/personality";

describe("humanized chess foundations", () => {
  it("keeps the adaptive search budget inside a practical clock range", () => {
    const clock = createClock(TIME_CONTROLS.rapid);
    clock.active = "b";
    const budget = chooseThinkBudget(new Chess().fen(), clock, "b", 1);
    expect(budget).toBeGreaterThanOrEqual(250);
    expect(budget).toBeLessThanOrEqual(25_000);
  });

  it("does not award increment after flag fall", () => {
    const clock=createClock({ initialMs:1_000, incrementMs:2_000 });
    const next=applyMoveToClock(clock,"w",1_000);
    expect(next.whiteMs).toBe(0);
    expect(next.active).toBeNull();
  });

  it("never allocates more think time than the remaining clock", () => {
    const clock=createClock({ initialMs:100, incrementMs:0 });
    expect(chooseThinkBudget(new Chess().fen(),clock,"w",1)).toBeLessThanOrEqual(100);
    clock.whiteMs=0;
    expect(chooseThinkBudget(new Chess().fen(),clock,"w",1)).toBe(0);
  });

  it("restores the clock snapshot from before an undone full turn", () => {
    const beforeHuman={whiteMs:55_000,blackMs:60_000,incrementMs:2_000,active:"w" as const};
    const beforeAi={whiteMs:57_000,blackMs:48_000,incrementMs:2_000,active:"b" as const};
    const history=[beforeHuman,beforeAi];
    const restored=restoreClockAfterUndo(history,2,TIME_CONTROLS.blitz,"w");
    expect(restored).toEqual(beforeHuman);
    expect(history).toHaveLength(0);
  });

  it("keeps analysis clocks stopped when undoing an imported game", () => {
    const restored=restoreClockAfterUndo([],1,TIME_CONTROLS.rapid,null);
    expect(restored.active).toBeNull();
  });

  it("applies increment and switches the active clock after a move", () => {
    const clock=createClock({ initialMs:60_000, incrementMs:2_000 });
    const next=applyMoveToClock(clock,"w",5_000);
    expect(next.whiteMs).toBe(57_000);
    expect(next.active).toBe("b");
  });

  it("recognizes strategic plans in the starting position", () => {
    const kinds=identifyStrategicPlans(new Chess().fen()).map(plan=>plan.kind);
    expect(kinds).toContain("development");
    expect(kinds).toContain("king-safety");
    expect(kinds).toContain("central-control");
  });

  it("gives a small strategic prior to a natural developing move", () => {
    const fen=new Chess().fen();
    const plans=identifyStrategicPlans(fen);
    expect(scorePlanMove(fen,"g1f3",plans)).toBeGreaterThan(scorePlanMove(fen,"a2a4",plans));
  });

  it("does not mistake blocked starting pawns for passed pawns", () => {
    expect(identifyStrategicPlans(new Chess().fen()).some(plan=>plan.kind==="passed-pawn")).toBe(false);
  });

  it("recognizes a genuinely unopposed passed pawn", () => {
    const plans=identifyStrategicPlans("4k3/8/8/8/8/8/P7/4K3 w - - 0 1");
    expect(plans.some(plan=>plan.kind==="passed-pawn"&&plan.target==="a2")).toBe(true);
  });

  it("starts with a coherent universal adaptive identity", () => {
    expect(derivePersonality(emptyProfile(),"adaptive").style).toBe("universal");
  });

  it("uses learned style weights when adaptive identity is selected", () => {
    const profile={...emptyProfile(),styleWeights:{attacking:0.1,positional:0.7,technical:0.1,universal:0.1}};
    expect(derivePersonality(profile,"adaptive").style).toBe("positional");
  });

  it("never chooses a candidate outside the safety tolerance", () => {
    const lines = [
      { multipv: 1, score: 0, mate: 3, pv: ["e2e4"] },
      { multipv: 2, score: 350, mate: null, pv: ["d2d4"] }
    ];
    expect(chooseHumanMove(lines, "adaptive", emptyProfile(), new Chess().fen())).toBe("e2e4");
  });

  it("does not discard the best delay when every line is a forced loss", () => {
    const lines=[
      { multipv:1, score:-100000, mate:-3, pv:["e2e4"] },
      { multipv:2, score:-250, mate:null, pv:["d2d4"] }
    ];
    expect(chooseHumanMove(lines,"adaptive",emptyProfile(),new Chess().fen())).toBe("e2e4");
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

  it("does not train or count the profile from an abandoned game", () => {
    const memory=archiveGame(emptyMemory(),{
      id:"abandoned",playedAt:"2026-01-01T00:00:00.000Z",pgn:"",result:"*",aiScore:0,
      engineTargetElo:1800,humanSide:"w",timeControl:"rapid",style:"adaptive",opening:"Italian Game",plies:8,notes:[]
    });
    expect(memory.games).toHaveLength(1);
    expect(memory.profile.games).toBe(0);
    expect(memory.profile.recentResults).toHaveLength(0);
    expect(memory.profile.preferredOpenings).toEqual({});
  });

  it("rejects prototype keys in persisted settings and clamps ratings", () => {
    const settings=normalizeSettings({timeControlName:"__proto__",style:"constructor",elo:9999,opponentElo:1,humanSide:"x"});
    expect(settings.timeControlName).toBe("rapid");
    expect(settings.style).toBe("adaptive");
    expect(settings.elo).toBe(2200);
    expect(settings.opponentElo).toBe(600);
    expect(settings.humanSide).toBe("w");
    expect(normalizeSettings({opponentElo:null}).opponentElo).toBe(1800);
  });

  it("recovers malformed local memory without crashing or trusting invalid fields", () => {
    const recovered=normalizeMemory({version:1,profile:{aggression:"bad",recentResults:"bad",styleWeights:{attacking:0}},games:[null,{id:"ok",result:"1-0",aiScore:1,engineTargetElo:1900,humanSide:"b",timeControl:"blitz",style:"attacking",opening:"Test",plies:12,pgn:"",notes:[]}],calibrationGames:"bad",openingRepertoire:[null],openingTraps:[]});
    expect(recovered.profile.aggression).toBe(50);
    expect(recovered.profile.recentResults).toEqual([]);
    expect(recovered.games).toHaveLength(1);
    expect(recovered.games[0].id).toBe("ok");
    expect(recovered.calibrationGames).toEqual([]);
    expect(recovered.openingRepertoire).toEqual([]);
  });

  it("archives completed games without exceeding the memory model", () => {
    const memory = archiveGame(emptyMemory(), {
      id: "test-game",
      playedAt: "2026-01-01T00:00:00.000Z",
      pgn: "",
      result: "1-0",
      aiScore: 0,
      engineTargetElo: 1800,
      humanSide:"w",
      timeControl:"rapid",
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
