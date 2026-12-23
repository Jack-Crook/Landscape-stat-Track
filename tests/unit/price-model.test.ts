import { describe, expect, it } from "vitest";
import { invertSpd } from "@/lib/analytics/linalg";
import { bestPrice, fitPriceModel, mostSimilar, usesOf, type PriceRow, type Work } from "@/lib/analytics/price-model";

const NOW = new Date(2026, 11, 1).getTime();
const DAY = 86_400_000;

function random(seed: number) {
  let s = seed;
  const next = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, normal };
}

const wall = (over: Partial<Work> = {}): Work => ({ category: "Retaining walls", size: 12, unit: "m", height: 0.8, material: "Sleeper", access: "normal", ...over });

/** Prices made from a known rule, so the model can be marked against it. */
function truth(w: Work) {
  const base = w.category === "Retaining walls" ? 420 : 110;
  const slope = 0.85;
  const material = w.material === "Sandstone" ? 1.5 : w.material === "Travertine" ? 1.35 : 1;
  return base * w.size! ** slope * (w.height ? (w.height / 0.8) ** 0.7 : 1) * material * (w.access === "hard" ? 1.2 : 1);
}

function history(n: number, noise: number, seed = 7): PriceRow[] {
  const r = random(seed);
  return Array.from({ length: n }, (_, i) => {
    const isWall = r.next() < 0.5;
    const w: Work = isWall
      ? { category: "Retaining walls", size: 4 + r.next() * 26, unit: "m", height: 0.4 + r.next(), material: r.next() < 0.4 ? "Sandstone" : "Sleeper", access: r.next() < 0.3 ? "hard" : "normal" }
      : { category: "Paving", size: 10 + r.next() * 90, unit: "m2", height: null, material: r.next() < 0.4 ? "Travertine" : "Concrete", access: r.next() < 0.3 ? "hard" : "normal" };
    const markup = r.normal() * noise;
    return { ...w, id: `q${i}`, price: truth(w) * Math.exp(markup), date: NOW - (n - i) * 5 * DAY };
  });
}

describe("linalg", () => {
  it("inverts", () => {
    const inv = invertSpd([[4, 1], [1, 3]]);
    expect(inv[0][0]).toBeCloseTo(3 / 11);
    expect(inv[0][1]).toBeCloseTo(-1 / 11);
    expect(() => invertSpd([[1, 2], [2, 1]])).toThrow();
  });
});

describe("price model", () => {
  const rows = history(80, 0.08);
  const model = fitPriceModel(rows, NOW)!;

  it("learns size, height, material and access", () => {
    for (const w of [wall(), wall({ size: 25 }), wall({ material: "Sandstone", height: 1.2 }), wall({ access: "hard" }), { category: "Paving", size: 40, unit: "m2", height: null, material: "Travertine", access: "normal" }]) {
      const e = model.estimate(w)!;
      expect(Math.abs(e.price / truth(w) - 1), JSON.stringify(w)).toBeLessThan(0.12);
      expect(e.low).toBeLessThan(e.price);
      expect(e.high).toBeGreaterThan(e.price);
      expect(e.ignored).toEqual([]);
    }
    expect(model.doubling).toBeCloseTo(2 ** 0.85, 0);
    expect(model.typicalError).toBeLessThan(0.1);
    expect(model.typicalError).toBeLessThan(model.baselineError / 2);
  });

  it("gives ranges that hold for quotes it hasn't seen", () => {
    const unseen = history(300, 0.08, 99);
    const inside = unseen.filter((q) => {
      const e = model.estimate(q)!;
      return q.price >= e.low && q.price <= e.high;
    }).length;
    expect(inside / unseen.length).toBeGreaterThan(0.72);
    expect(inside / unseen.length).toBeLessThan(0.95);
  });

  it("its leave-one-out shortcut matches really leaving one out", () => {
    // Same penalty and features either way, so use a row that doesn't change which features exist.
    const i = 40;
    const without = fitPriceModel(rows.filter((_, j) => j !== i), NOW)!;
    const w = { ...rows[i] };
    const direct = Math.log(without.estimate(w)!.price);
    expect(Math.abs(direct - model.loo[i])).toBeLessThan(0.03);
  });

  it("ignores spelling differences and works from the category alone", () => {
    expect(model.estimate(wall({ category: " retaining  WALLS ", material: "sleeper" }))!.price).toBeCloseTo(model.estimate(wall())!.price);
    const vague: Work = { category: "Paving", size: null, unit: null, height: null, material: null, access: null };
    const e = fitPriceModel(rows, NOW, usesOf(vague))!.estimate(vague)!;
    expect(e.high / e.low).toBeGreaterThan(model.estimate(wall())!.high / model.estimate(wall())!.low);
  });

  it("says what it can't use, and when it's stretching", () => {
    const odd = model.estimate(wall({ unit: "m3", material: "Glass" }))!;
    expect(odd.ignored).toEqual(["size", "material"]);
    expect(model.estimate(wall({ size: 200 }))!.stretch).toBe(true);
    expect(model.estimate(wall())!.stretch).toBe(false);
  });

  it("won't guess without enough quotes", () => {
    expect(fitPriceModel(rows.slice(0, 7), NOW)).toBeNull();
    expect(model.estimate(wall({ category: "Ponds" }))).toBeNull();
    expect(model.estimate(wall({ category: null }))).toBeNull();
  });

  it("copes with identical prices, zero prices and no sizes at all", () => {
    const flat: PriceRow[] = Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, category: "Lawn mowing", size: null, unit: null, height: null, material: null, access: null, price: i === 11 ? 0 : 80, date: NOW - i * DAY }));
    const e = fitPriceModel(flat, NOW, usesOf(flat[0]))!;
    expect(fitPriceModel(flat, NOW)).toBeNull(); // nothing to learn about size from
    expect(e.rows).toHaveLength(11);
    expect(e.doubling).toBeNull();
    expect(e.estimate({ ...flat[0] })!.price).toBeCloseTo(80, 0);
  });

  it("finds the closest past quotes", () => {
    const close = mostSimilar(rows, wall({ material: "Sandstone" }), NOW);
    expect(close).toHaveLength(3);
    expect(close.every((r) => r.category === "Retaining walls" && r.material === "Sandstone")).toBe(true);
  });
});

describe("best price", () => {
  // Every $100 above $3,000 costs two points of chance.
  const chanceAt = (p: number) => Math.max(0, Math.min(1, 0.6 - (p - 3000) / 5000));
  const at = (cost: number) => bestPrice({ low: 2400, high: 4200, cost, chanceAt });

  it("balances the chance against the profit", () => {
    // The top of (0.6 - (p - 3000) / 5000) x (p - 1500) is at p = 3,750.
    expect(at(1500)!.price).toBeCloseTo(3750, -2);
    expect(at(1500)!.chance).toBeCloseTo(0.45, 1);
    expect(at(2200)!.price).toBeGreaterThan(at(1500)!.price);
  });

  it("stays quiet without a cost, or when price hasn't mattered", () => {
    expect(at(0)).toBeNull();
    expect(at(5000)).toBeNull();
    expect(bestPrice({ low: 2400, high: 4200, cost: 1500, chanceAt: () => 0.5 })).toBeNull();
    expect(bestPrice({ low: 2400, high: 4200, cost: 1500, chanceAt: (p) => p / 5000 })).toBeNull();
  });
});
