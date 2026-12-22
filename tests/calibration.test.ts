import { describe, expect, it } from "vitest";
import { clampStrengthTarget, estimateStrength, performanceDifference } from "../src/calibration";

describe("strength calibration", () => {
  it("maps a 50 percent score to equal performance", () => {
    expect(performanceDifference(0.5)).toBe(0);
  });

  it("clamps configuration targets to 1400–2200 in 50 point steps", () => {
    expect(clampStrengthTarget(2400)).toBe(2200);
    expect(clampStrengthTarget(1210)).toBe(1400);
    expect(clampStrengthTarget(1876)).toBe(1900);
  });

  it("returns an uncertain estimate for a small sample", () => {
    const estimate = estimateStrength(Array.from({ length: 8 }, () => ({
      opponentElo: 1800,
      result: "draw" as const
    })));
    expect(estimate?.estimatedElo).toBe(1800);
    expect(estimate?.reliable).toBe(false);
    expect(estimate?.lower95).toBeLessThan(1800);
    expect(estimate?.upper95).toBeGreaterThan(1800);
  });

  it("marks larger samples as a usable preliminary signal", () => {
    const estimate = estimateStrength(Array.from({ length: 120 }, (_, index) => ({
      opponentElo: 1800,
      aiColor: index % 2 === 0 ? "w" as const : "b" as const,
      result: index < 60 ? "win" as const : "loss" as const
    })));
    expect(estimate?.reliable).toBe(true);
    expect(estimate?.scoreRate).toBe(0.5);
  });

  it("filters calibration by time control", () => {
    const estimate=estimateStrength([
      ...Array.from({length:100},(_,i)=>({opponentElo:1800,result:"win" as const,timeControl:"rapid",aiColor:i%2===0?"w" as const:"b" as const})),
      ...Array.from({length:100},(_,i)=>({opponentElo:2200,result:"loss" as const,timeControl:"blitz",aiColor:i%2===0?"w" as const:"b" as const}))
    ],"rapid");
    expect(estimate?.estimatedElo).toBeGreaterThan(1800);
    expect(estimate?.games).toBe(100);
  });

  it("does not call an unbalanced sample reliable", () => {
    const estimate=estimateStrength(Array.from({length:100},()=>({
      opponentElo:1800,result:"draw" as const,aiColor:"w" as const
    })));
    expect(estimate?.reliable).toBe(false);
    expect(estimate?.colorBalanced).toBe(false);
  });

  it("keeps a finite uncertainty interval for a perfect finite sample", () => {
    const estimate=estimateStrength(Array.from({length:100},(_,index)=>({
      opponentElo:1800,aiColor:index%2===0?"w" as const:"b" as const,result:"win" as const
    })));
    expect(Number.isFinite(estimate?.standardError)).toBe(true);
    expect(estimate?.standardError).toBeGreaterThan(0);
    expect(Number.isFinite(estimate?.lower95)).toBe(true);
    expect(Number.isFinite(estimate?.upper95)).toBe(true);
  });

  it("ignores invalid rating records", () => {
    const estimate = estimateStrength([
      { opponentElo: 1800, result: "win" },
      { opponentElo: 9000, result: "loss" }
    ]);
    expect(estimate?.games).toBe(1);
    expect(estimate?.estimatedElo).toBeGreaterThan(1800);
  });
});
