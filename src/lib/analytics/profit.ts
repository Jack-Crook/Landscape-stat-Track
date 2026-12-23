/** Profit statistics over finished jobs. Pure; amounts in cents. */
import { histogram, linearRegression, mean, meanInterval, quantile, stdDev, type LinearFit } from "./stats";

export type JobStat = {
  id: string;
  name: string;
  category: string;
  date: Date;
  revenue: number;
  profit: number;
  hours: number | null;
};

export type CategoryStats = {
  category: string;
  n: number;
  totalProfit: number;
  meanProfit: number;
  medianProfit: number;
  sdProfit: number | null;
  /** 95% interval for the average profit of a job of this kind. */
  profitLow: number | null;
  profitHigh: number | null;
  p10: number;
  p90: number;
  meanMargin: number | null;
  marginLow: number | null;
  marginHigh: number | null;
  perHour: number | null;
  perHourLow: number | null;
  perHourHigh: number | null;
  lossRate: number;
};

export function categoryStats(jobs: JobStat[]): CategoryStats[] {
  const by = new Map<string, JobStat[]>();
  for (const j of jobs) by.set(j.category, [...(by.get(j.category) ?? []), j]);
  return [...by]
    .map(([category, js]) => {
      const profits = js.map((j) => j.profit);
      const margins = js.filter((j) => j.revenue > 0).map((j) => (j.profit / j.revenue) * 100);
      const perHour = js.filter((j) => (j.hours ?? 0) > 0).map((j) => j.profit / j.hours!);
      const pci = meanInterval(profits);
      const mci = meanInterval(margins);
      const hci = meanInterval(perHour);
      return {
        category,
        n: js.length,
        totalProfit: profits.reduce((a, b) => a + b, 0),
        meanProfit: Math.round(mean(profits) ?? 0),
        medianProfit: Math.round(quantile(profits, 0.5) ?? 0),
        sdProfit: stdDev(profits),
        profitLow: pci ? Math.round(pci.low) : null,
        profitHigh: pci ? Math.round(pci.high) : null,
        p10: Math.round(quantile(profits, 0.1) ?? 0),
        p90: Math.round(quantile(profits, 0.9) ?? 0),
        meanMargin: mean(margins),
        marginLow: mci?.low ?? null,
        marginHigh: mci?.high ?? null,
        perHour: perHour.length ? Math.round(mean(perHour)!) : null,
        perHourLow: hci ? Math.round(hci.low) : null,
        perHourHigh: hci ? Math.round(hci.high) : null,
        lossRate: (js.filter((j) => j.profit < 0).length / js.length) * 100,
      };
    })
    .sort((a, b) => b.totalProfit - a.totalProfit);
}

export type MonthPoint = { key: string; label: string; profit: number; revenue: number; jobs: number };

/** Profit per calendar month for the last `months` months (including the current one). */
export function monthlyProfit(jobs: JobStat[], now: Date, months = 15): MonthPoint[] {
  const out: MonthPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({
      key: `${d.getFullYear()}-${d.getMonth()}`,
      label: d.toLocaleDateString("en-AU", { month: "short", year: "2-digit" }),
      profit: 0,
      revenue: 0,
      jobs: 0,
    });
  }
  const idx = new Map(out.map((p, i) => [p.key, i]));
  for (const j of jobs) {
    const i = idx.get(`${j.date.getFullYear()}-${j.date.getMonth()}`);
    if (i == null) continue;
    out[i].profit += j.profit;
    out[i].revenue += j.revenue;
    out[i].jobs++;
  }
  return out;
}

/**
 * Trend over complete months only (the current month is partial). Slope is
 * cents per month. Months before the first job are dropped so a new business
 * doesn't look like explosive growth.
 */
export function profitTrend(series: MonthPoint[]): (LinearFit & { months: number }) | null {
  const complete = series.slice(0, -1);
  const first = complete.findIndex((p) => p.jobs > 0);
  if (first < 0) return null;
  const used = complete.slice(first);
  const fit = linearRegression(used.map((_, i) => i), used.map((p) => p.profit));
  return fit ? { ...fit, months: used.length } : null;
}

export function marginHistogram(jobs: JobStat[]) {
  const margins = jobs.filter((j) => j.revenue > 0).map((j) => (j.profit / j.revenue) * 100);
  return histogram(margins, -20, 100, 12).map((b, i, all) => ({
    label: i === 0 ? `<${b.to.toFixed(0)}%` : i === all.length - 1 ? `${b.from.toFixed(0)}%+` : `${b.from.toFixed(0)}–${b.to.toFixed(0)}%`,
    count: b.count,
  }));
}
