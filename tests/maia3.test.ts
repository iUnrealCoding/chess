import {describe,expect,it} from "vitest";
import {Chess} from "chess.js";
import {encodeModelHistory,legalMaiaCandidates,maiaMoveIndex,tokenizeBoard,buildThinkTimeDistribution,normalizedPolicyEntropy} from "../src/maia3-core";
import {assertFreeOnlyAction,isFreeOnlyHost,FREE_ONLY_RULES} from "../src/free-only";
import {emptyMemory,recordOpeningChoice,recordOpeningTrap} from "../src/memory";
import {identifyOpening} from "../src/openings";
describe("Maia3 model encoding",()=>{
 it("encodes eight board snapshots in the 64x96 model input",()=>{const x=encodeModelHistory(["e2e4","e7e5","g1f3"]);expect(x.board.fen()).toContain("b KQkq");expect(x.tokens).toHaveLength(6144);expect(x.currentTokens).toHaveLength(768);expect(tokenizeBoard(new Chess())).toHaveLength(768);expect(x.tokens.some(v=>v===1)).toBe(true);});
 it("orders the retained eight history positions oldest first and current last",()=>{const x=encodeModelHistory(["e2e4","e7e5","g1f3","b8c6","f1b5","a7a6","b5a4","g8f6"]);expect(x.tokens[36*96+0*12+6]).toBe(1);expect(x.tokens[21*96+7*12+1]).toBe(1);expect(x.tokens[21*96+0*12+1]).toBe(0);});
 it("uses the source-destination policy index",()=>{const b=new Chess(),m=b.moves({verbose:true}).find(x=>x.from==="e2"&&x.to==="e4")!;expect(maiaMoveIndex(m,"w")).toBe(796);});
 it("mirrors black moves to the normalized white perspective",()=>{const b=new Chess();b.move("e4");const m=b.moves({verbose:true}).find(x=>x.from==="e7"&&x.to==="e5")!;expect(maiaMoveIndex(m,"b")).toBe(796);});
 it("maps promotions into the final 256 logits",()=>{const b=new Chess("7k/P7/8/8/8/8/8/7K w - - 0 1"),m=b.moves({verbose:true}).find(x=>x.from==="a7"&&x.to==="a8"&&x.promotion==="q")!;expect(maiaMoveIndex(m,"w")).toBe(4096);});
 it("assigns distinct queen, rook, bishop and knight promotion logits for both colours",()=>{const white=new Chess("7k/P7/8/8/8/8/8/7K w - - 0 1");for(const [promotion,offset] of [["q",0],["r",1],["b",2],["n",3]] as const){const move=white.moves({verbose:true}).find(x=>x.from==="a7"&&x.to==="a8"&&x.promotion===promotion)!;expect(maiaMoveIndex(move,"w")).toBe(4096+offset);}const black=new Chess("7k/8/8/8/8/8/p7/7K b - - 0 1");for(const [promotion,offset] of [["q",0],["r",1],["b",2],["n",3]] as const){const move=black.moves({verbose:true}).find(x=>x.from==="a2"&&x.to==="a1"&&x.promotion===promotion)!;expect(maiaMoveIndex(move,"b")).toBe(4096+offset);}});
 it("masks non-legal moves and normalizes policy probabilities",()=>{const b=new Chess(),logits=new Float32Array(4352);logits.fill(-20);logits[796]=8;const c=legalMaiaCandidates(b,logits);const legal=new Set(b.moves({verbose:true}).map(m=>m.from+m.to+(m.promotion??"")));expect(c.every(x=>legal.has(x.uci))).toBe(true);expect(c[0].uci).toBe("e2e4");expect(c.reduce((a,x)=>a+x.probability,0)).toBeCloseTo(1,8);expect(normalizedPolicyEntropy(c)).toBeGreaterThanOrEqual(0);});
});
describe("free-only gate and clock policy",()=>{
 it("allows only allowlisted public zero-cost model downloads",()=>{expect(FREE_ONLY_RULES.paidActionsAllowed).toBe(false);expect(isFreeOnlyHost("cas-bridge.xethub.hf.co")).toBe(true);const ok={kind:"public-static-model-download" as const,host:"huggingface.co",estimatedCostUsd:0,requiresPayment:false,paidProvider:false,publicUngated:true,usageWithinFreeTier:true};expect(()=>assertFreeOnlyAction(ok)).not.toThrow();expect(()=>assertFreeOnlyAction({...ok,estimatedCostUsd:1,requiresPayment:true,paidProvider:true,usageWithinFreeTier:false})).toThrow();expect(()=>assertFreeOnlyAction({...ok,host:"example.com"})).toThrow();});
 it("returns a normalized non-uniform distribution within the remaining clock",()=>{const p=buildThinkTimeDistribution({timeControl:"blitz",baseTimeMs:180000,remainingMs:20000,opponentRemainingMs:12000,incrementMs:2000,fullMove:22,policyEntropy:.8,topProbability:.2,legalMoves:34,inCheck:false,openingKnown:false,previousThinkMs:[1200,4200],fatigue:0,tiltMovesRemaining:0});expect(p).toHaveLength(21);expect(p.reduce((a,b)=>a+b,0)).toBeCloseTo(1,8);expect(new Set(p.map(x=>x.toFixed(7))).size).toBeGreaterThan(2);});
});

describe("persistent opening repertoire and trap memory",()=>{
 it("remembers successful opening choices and repeated losing sidelines",()=>{
  let memory=emptyMemory();
  memory=recordOpeningChoice(memory,{prefix:"e2e4 e7e5",move:"g1f3",opening:"Open Game",score:1});
  memory=recordOpeningChoice(memory,{prefix:"e2e4 e7e5",move:"g1f3",opening:"Open Game",score:.5});
  expect(memory.openingRepertoire[0].games).toBe(2);
  expect(memory.openingRepertoire[0].points).toBe(1.5);
  memory=recordOpeningTrap(memory,{prefix:"e2e4 e7e5",move:"f1c4",opening:"Open Game"});
  memory=recordOpeningTrap(memory,{prefix:"e2e4 e7e5",move:"f1c4",opening:"Open Game"});
  expect(memory.openingTraps[0].count).toBe(2);
 });
});

describe("deeper human opening repertoire recognition",()=>{
 it("recognizes the Najdorf mainline through move five",()=>{
  const game=new Chess();
  for(const san of ["e4","c5","Nf3","d6","d4","cxd4","Nxd4","Nf6","Nc3","a6","Be3","e6","f3","b5","Qd2","Nbd7"])game.move(san);
  expect(identifyOpening(game.pgn()).name).toContain("Najdorf");
 });
 it("recognizes a 10-ply Catalan mainline",()=>{
  const game=new Chess();
  for(const san of ["d4","Nf6","c4","e6","g3","d5","Bg2","Be7","Nf3","O-O","O-O","dxc4","Qc2","a6","a4","c5"])game.move(san);
  expect(identifyOpening(game.pgn()).name).toContain("Catalan");
 });
});
