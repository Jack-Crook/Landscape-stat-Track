import { describe, expect, it } from "vitest";
import { linearRegression, meanInterval, percentileRanks, quantile, tCritical95, tTestPValue, wilson } from "@/lib/analytics/stats";
import { auc, buildEncoder, encode, fitLogistic, OTHER, predictRow, UNKNOWN } from "@/lib/analytics/logistic";
import { trainWinModel } from "@/lib/analytics/win-model";
import { gradeFor, paymentScore, scoreCustomers } from "@/lib/analytics/customers";
import { areaOf, parseAuAddress } from "@/lib/analytics/area";
import { categoryStats, monthlyProfit, profitTrend } from "@/lib/analytics/profit";

describe("stats", () => {
  it("quantile interpolates", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([5], 0.9)).toBe(5);
    expect(quantile([], 0.5)).toBeNull();
  });

  it("wilson interval matches the textbook value", () => {
    const ci = wilson(8, 10)!;
    expect(ci.rate).toBe(0.8);
    expect(ci.low).toBeCloseTo(0.4902, 3);
    expect(ci.high).toBeCloseTo(0.9433, 3);
    expect(wilson(0, 0)).toBeNull();
  });

  it("t distribution critical values and p-values", () => {
    expect(tCritical95(10)).toBeCloseTo(2.228, 2);
    expect(tCritical95(1000)).toBeCloseTo(1.962, 2);
    expect(tTestPValue(2.228, 10)).toBeCloseTo(0.05, 3);
    expect(tTestPValue(0, 5)).toBeCloseTo(1, 6);
  });

  it("mean interval widens with spread", () => {
    const ci = meanInterval([10, 12, 14, 16, 18])!;
    expect(ci.mean).toBe(14);
    expect(ci.low).toBeCloseTo(14 - 2.776 * (Math.sqrt(10) / Math.sqrt(5)), 2);
  });

  it("linear regression recovers a perfect line", () => {
    const fit = linearRegression([0, 1, 2, 3, 4], [1, 3, 5, 7, 9])!;
    expect(fit.slope).toBeCloseTo(2);
    expect(fit.intercept).toBeCloseTo(1);
    expect(fit.r2).toBeCloseTo(1);
    expect(fit.pValue).toBeLessThan(0.001);
  });

  it("no trend in noise gives a high p-value", () => {
    const fit = linearRegression([0, 1, 2, 3, 4, 5], [5, 1, 5, 1, 5, 1].map((v, i) => v + (i % 2 ? 0.1 : 0)))!;
    expect(fit.pValue!).toBeGreaterThan(0.3);
  });

  it("percentile ranks share ties", () => {
    expect(percentileRanks([10, 20, 20, 30])).toEqual([0, 0.5, 0.5, 1]);
  });
});

describe("logistic regression", () => {
  it("learns a clear signal and ranks perfectly", () => {
    const X: number[][] = [];
    const y: number[] = [];
    for (let i = 0; i < 60; i++) {
      const x = i / 10 - 3;
      X.push([1, x]);
      y.push(x + (i % 7 === 0 ? -1.5 : 0) > 0 ? 1 : 0);
    }
    const w = fitLogistic(X, y, 0.1);
    expect(w[1]).toBeGreaterThan(1);
    expect(predictRow(w, [1, 3])).toBeGreaterThan(0.9);
    expect(predictRow(w, [1, -3])).toBeLessThan(0.1);
  });

  it("auc handles ties and degenerate input", () => {
    expect(auc([0.1, 0.4, 0.35, 0.8], [0, 0, 1, 1])).toBeCloseTo(0.75);
    expect(auc([0.5, 0.5], [0, 1])).toBeCloseTo(0.5);
    expect(auc([0.5], [1])).toBeNull();
  });

  it("encoder pools rare levels and handles unknowns", () => {
    const ex = [
      ...Array.from({ length: 5 }, () => ({ features: { src: "google" }, won: true })),
      { features: { src: "flyer" }, won: false },
      { features: { src: null }, won: false },
    ];
    const enc = buildEncoder([{ key: "src", label: "Source", kind: "category" }], ex);
    const levels = enc.columns.map((c) => (c.kind === "category" ? c.level : ""));
    expect(levels).toContain("google");
    expect(levels).toContain(OTHER);
    expect(levels).toContain(UNKNOWN);
    expect(levels).not.toContain("flyer");
    expect(encode(enc, { src: "never-seen" })).toEqual([1, ...levels.map((l) => (l === OTHER ? 1 : 0))]);
  });
});

describe("win model", () => {
  const make = (n: number) => {
    let s = 3;
    const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    return Array.from({ length: n }, () => {
      const referral = rand() < 0.4;
      const price = 200 + rand() * 8000;
      const p = (referral ? 0.85 : 0.35) * (price > 4000 ? 0.6 : 1);
      return { features: { leadSource: referral ? "referral" : "google", logPrice: Math.log10(price) }, won: rand() < p };
    });
  };
  const specs = [
    { key: "leadSource", label: "Source", kind: "category" as const },
    { key: "logPrice", label: "Quote size", kind: "number" as const },
  ];

  it("refuses to fit without enough data", () => {
    const r = trainWinModel(make(10), specs);
    expect(r.ok).toBe(false);
  });

  it("finds that referrals win more and big quotes win less", () => {
    const r = trainWinModel(make(200), specs);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = r.model;
    const referral = m.effects.find((e) => e.level === "referral")!;
    const google = m.effects.find((e) => e.level === "google")!;
    expect(referral.oddsMultiplier).toBeGreaterThan(google.oddsMultiplier);
    expect(m.numericEffects[0].multiplier).toBeLessThan(1);
    expect(m.metrics.auc!).toBeGreaterThan(0.65);
    expect(m.metrics.skill).toBeGreaterThan(0);
    const hi = m.predict({ leadSource: "referral", logPrice: Math.log10(500) });
    const lo = m.predict({ leadSource: "google", logPrice: Math.log10(7000) });
    expect(hi.probability).toBeGreaterThan(lo.probability);
    expect(hi.drivers[0].points).toBeGreaterThan(0);
  });
});

describe("customer scoring", () => {
  const now = new Date(2026, 11, 1);
  const d = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000);
  const job = (daysAgo: number, profit = 20_000) => ({ date: d(daysAgo), revenue: 50_000, profit, hours: 4 });

  it("grades and payment score", () => {
    expect(gradeFor(80)).toBe("A");
    expect(gradeFor(34)).toBe("D");
    expect(paymentScore(7, 0)).toBe(100);
    expect(paymentScore(45, 0)).toBe(0);
    expect(paymentScore(7, 100)).toBe(70);
    expect(paymentScore(null, 0)).toBe(60);
  });

  it("ranks a loyal fast payer above a one-off slow payer and spots lapsed regulars", () => {
    const fortnightly = Array.from({ length: 20 }, (_, i) => job(14 * i + 3));
    const lapsed = Array.from({ length: 6 }, (_, i) => job(200 + 14 * i));
    const scores = scoreCustomers(
      [
        { id: "a", name: "Loyal", jobs: fortnightly, invoices: [{ issueDate: d(10), paidAt: d(8), dueDate: d(-4), total: 1, paid: true }], quotes: [{ won: true }], referralsMade: 2 },
        { id: "b", name: "Once", jobs: [job(300, 5_000)], invoices: [{ issueDate: d(300), paidAt: d(250), dueDate: d(286), total: 1, paid: true }], quotes: [{ won: false }, { won: true }], referralsMade: 0 },
        { id: "c", name: "Gone", jobs: lapsed, invoices: [], quotes: [], referralsMade: 0 },
        { id: "d", name: "Lead", jobs: [], invoices: [], quotes: [], referralsMade: 0 },
      ],
      now
    );
    const by = Object.fromEntries(scores.map((s) => [s.id, s]));
    expect(by.a.status).toBe("regular");
    expect(by.b.status).toBe("one_off");
    expect(by.c.status).toBe("lapsed");
    expect(by.d.status).toBe("prospect");
    expect(by.d.score).toBeNull();
    expect(by.a.score!).toBeGreaterThan(by.b.score!);
    expect(by.b.tags).toContain("Slow payer");
    expect(by.a.tags).toContain("Referred 2");
    expect(by.c.projected12m).toBe(0);
    expect(scores[0].id).toBe("a");
  });
});

describe("areas", () => {
  it("parses suburb and postcode from AU addresses", () => {
    expect(parseAuAddress("14 Banksia Ct, Mudgeeraba QLD 4213")).toEqual({ suburb: "Mudgeeraba", state: "QLD", postcode: "4213" });
    expect(parseAuAddress("27 Wattle Rd Nerang qld 4211")?.suburb).toBe("Nerang");
    expect(parseAuAddress("120 Main St, Tamborine Mountain QLD 4272")?.suburb).toBe("Tamborine Mountain");
    expect(parseAuAddress("somewhere")).toBeNull();
    expect(areaOf({ suburb: " burleigh heads ", address: "x" })).toBe("Burleigh Heads");
  });
});

describe("profit stats", () => {
  const now = new Date(2026, 5, 15);
  const jobs = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    name: "j",
    category: i % 2 ? "Paving" : "Mowing",
    date: new Date(2026, i % 6, 10),
    revenue: 100_000,
    profit: i % 2 ? 40_000 + i * 1000 : 10_000,
    hours: 5,
  }));

  it("summarises per category with intervals", () => {
    const stats = categoryStats(jobs);
    const paving = stats.find((s) => s.category === "Paving")!;
    expect(paving.n).toBe(6);
    expect(paving.profitLow!).toBeLessThan(paving.meanProfit);
    expect(paving.profitHigh!).toBeGreaterThan(paving.meanProfit);
    expect(stats.find((s) => s.category === "Mowing")!.sdProfit).toBe(0);
    expect(stats[0].category).toBe("Paving");
  });

  it("monthly series and trend skip the current partial month", () => {
    const series = monthlyProfit(jobs, now, 6);
    expect(series).toHaveLength(6);
    expect(series.reduce((s, p) => s + p.jobs, 0)).toBe(12);
    const trend = profitTrend(series)!;
    expect(trend.months).toBe(5);
  });
});
