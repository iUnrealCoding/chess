import { describe, expect, it } from "vitest";
import { isClearlyResignable, shouldAcceptDrawOffer, sampleHumanCandidate, scrambleBudget, thinkTimeDistribution, type MoveContext } from "../src/behavioral";

const context:MoveContext={historyUci:[],ratings:{white:2100,black:2050},clock:{whiteMs:60_000,blackMs:45_000,incrementMs:2_000,baseMs:180_000},thinkTimesMs:[],fullMove:1,timeControl:"blitz",personality:"positional-technician",tiltMovesRemaining:0,fatigue:0};

describe("behavioral runtime primitives",()=>{
  it("allocates a complete normalized whole-second distribution including zero",()=>{
    const p=thinkTimeDistribution(context);
    expect(p).toHaveLength(61);
    expect(p[0]).toBeGreaterThanOrEqual(0);
    expect(p.reduce((a,b)=>a+b,0)).toBeCloseTo(1,8);
  });
  it("respects the remaining clock when a longer neural distribution is supplied",()=>{
    const p=thinkTimeDistribution(context,{policy:[],wdl:{win:.3,draw:.4,loss:.3},thinkTimeSeconds:Array(3601).fill(1)});
    expect(p).toHaveLength(61);
    expect(p.reduce((a,b)=>a+b,0)).toBeCloseTo(1,8);
  });
  it("never chooses a candidate outside a strict evaluation-loss ceiling when a safe move exists",()=>{
    const move=sampleHumanCandidate([{uci:"e2e4",policy:.5,naturalness:1,valueCp:0},{uci:"a2a4",policy:.5,naturalness:9,valueCp:-300}],.8,80);
    expect(move).toBe("e2e4");
  });
  it("uses a proportional scramble budget rather than a fixed delay",()=>{
    expect(scrambleBudget(20_000,0,"blitz")).toBe(3_200);
    expect(scrambleBudget(10_000,0,"blitz")).toBe(1_600);
  });
  it("accepts a draw only when the Maia estimate is strongly drawish and balanced",()=>{
    expect(shouldAcceptDrawOffer({win:.20,draw:.62,loss:.18})).toBe(true);
    expect(shouldAcceptDrawOffer({win:.55,draw:.60,loss:.05})).toBe(false);
    expect(shouldAcceptDrawOffer({win:.10,draw:.45,loss:.45})).toBe(false);
  });
  it("does not resign with counterplay or a large clock advantage",()=>{
    expect(isClearlyResignable({win:.001,draw:.001,loss:.998},true,60_000)).toBe(false);
    expect(isClearlyResignable({win:.001,draw:.001,loss:.998},false,5_000)).toBe(false);
    expect(isClearlyResignable({win:.001,draw:.001,loss:.998},false,60_000)).toBe(true);
  });
});
