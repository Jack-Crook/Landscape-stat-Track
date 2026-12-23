/**
 * Customer scorecard: how good is each client to have? Pure; amounts in cents.
 *
 * Score (0–100) is a weighted blend of five parts, each 0–100:
 *   value   35%  profit per year, ranked against the other clients
 *   payment 20%  how fast they pay (7 days or less = 100, 45+ = 0), overdue costs 30
 *   loyalty 20%  jobs per year, ranked; lapsed regulars lose half
 *   margin  15%  profit margin, ranked
 *   yes-rate 10% share of your quotes they accept (smoothed, 50 with none)
 */
import { median } from "@/lib/finance";
import { percentileRanks } from "./stats";

const DAY = 86_400_000;

export type CustomerInput = {
  id: string;
  name: string;
  jobs: { date: Date; revenue: number; profit: number; hours: number | null }[];
  invoices: { issueDate: Date; paidAt: Date | null; dueDate: Date | null; total: number; paid: boolean }[];
  quotes: { won: boolean }[];
  /** Other clients who named this one as their referrer. */
  referralsMade: number;
};

export type CustomerStatus = "prospect" | "new" | "regular" | "occasional" | "one_off" | "at_risk" | "lapsed";

export const CUSTOMER_STATUS_LABELS: Record<CustomerStatus, string> = {
  prospect: "Prospect",
  new: "New",
  regular: "Regular",
  occasional: "Occasional",
  one_off: "One-off",
  at_risk: "Overdue for a visit",
  lapsed: "Lapsed",
};

export type CustomerScore = {
  id: string;
  name: string;
  jobs: number;
  revenue: number;
  profit: number;
  margin: number | null;
  profitPerHour: number | null;
  medianDaysToPay: number | null;
  overdue: number;
  quotesDecided: number;
  winRate: number | null;
  firstJob: Date | null;
  lastJob: Date | null;
  daysSinceLast: number | null;
  typicalGapDays: number | null;
  jobsPerYear: number;
  profitPerYear: number;
  /** Rough expected profit over the next 12 months if they keep their pattern. */
  projected12m: number;
  referralsMade: number;
  status: CustomerStatus;
  score: number | null;
  grade: "A" | "B" | "C" | "D" | null;
  parts: { value: number; payment: number; loyalty: number; margin: number; winRate: number } | null;
  tags: string[];
};

const clamp = (x: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, x));

export function gradeFor(score: number): "A" | "B" | "C" | "D" {
  return score >= 75 ? "A" : score >= 55 ? "B" : score >= 35 ? "C" : "D";
}

export function paymentScore(medianDays: number | null, overdue: number): number {
  const base = medianDays == null ? 60 : clamp(100 - ((medianDays - 7) / (45 - 7)) * 100);
  return clamp(base - (overdue > 0 ? 30 : 0));
}

function statusFor(jobs: number, firstJob: Date | null, daysSinceLast: number | null, gap: number | null, jobsPerYear: number, now: Date): CustomerStatus {
  if (!jobs || !firstJob || daysSinceLast == null) return "prospect";
  if (jobs >= 3 && gap != null) {
    if (daysSinceLast > Math.max(2.5 * gap, gap + 60)) return "lapsed";
    if (daysSinceLast > 1.5 * gap + 14) return "at_risk";
  }
  if ((now.getTime() - firstJob.getTime()) / DAY < 90) return "new";
  if (jobs >= 3 && jobsPerYear >= 4) return "regular";
  if (jobs === 1) return "one_off";
  return "occasional";
}

export function scoreCustomers(inputs: CustomerInput[], now = new Date()): CustomerScore[] {
  const base = inputs.map((c) => {
    const jobs = [...c.jobs].sort((a, b) => a.date.getTime() - b.date.getTime());
    const revenue = jobs.reduce((s, j) => s + j.revenue, 0);
    const profit = jobs.reduce((s, j) => s + j.profit, 0);
    const hoursJobs = jobs.filter((j) => (j.hours ?? 0) > 0);
    const hours = hoursJobs.reduce((s, j) => s + (j.hours ?? 0), 0);
    const firstJob = jobs[0]?.date ?? null;
    const lastJob = jobs.at(-1)?.date ?? null;
    const gaps = jobs.slice(1).map((j, i) => (j.date.getTime() - jobs[i].date.getTime()) / DAY);
    const typicalGapDays = median(gaps);
    const tenureYears = firstJob ? Math.max(1, (now.getTime() - firstJob.getTime()) / DAY / 365) : 1;
    const jobsPerYear = jobs.length / tenureYears;
    const daysSinceLast = lastJob ? Math.max(0, Math.round((now.getTime() - lastJob.getTime()) / DAY)) : null;

    const paid = c.invoices.filter((i) => i.paid && i.paidAt);
    const medianDaysToPay = median(paid.map((i) => (i.paidAt!.getTime() - i.issueDate.getTime()) / DAY));
    const overdue = c.invoices.filter((i) => !i.paid && i.dueDate && i.dueDate < now).reduce((s, i) => s + i.total, 0);
    const won = c.quotes.filter((q) => q.won).length;

    const status = statusFor(jobs.length, firstJob, daysSinceLast, typicalGapDays, jobsPerYear, now);
    const avgProfit = jobs.length ? profit / jobs.length : 0;
    const projected12m = Math.round(
      status === "lapsed" || status === "prospect" ? 0 : avgProfit * (status === "one_off" ? 0.3 : jobsPerYear) * (status === "at_risk" ? 0.5 : 1)
    );

    return {
      id: c.id,
      name: c.name,
      jobs: jobs.length,
      revenue,
      profit,
      margin: revenue > 0 ? (profit / revenue) * 100 : null,
      profitPerHour: hours > 0 ? Math.round(hoursJobs.reduce((s, j) => s + j.profit, 0) / hours) : null,
      medianDaysToPay,
      overdue,
      quotesDecided: c.quotes.length,
      winRate: c.quotes.length ? (won / c.quotes.length) * 100 : null,
      firstJob,
      lastJob,
      daysSinceLast,
      typicalGapDays,
      jobsPerYear,
      profitPerYear: Math.round(profit / tenureYears),
      projected12m,
      referralsMade: c.referralsMade,
      status,
      score: null as number | null,
      grade: null as CustomerScore["grade"],
      parts: null as CustomerScore["parts"],
      tags: [] as string[],
      _won: won,
    };
  });

  // Rank only clients with finished work against each other.
  const scored = base.filter((c) => c.jobs > 0);
  const valueRank = percentileRanks(scored.map((c) => c.profitPerYear));
  const marginRank = percentileRanks(scored.map((c) => c.margin ?? 0));
  const loyaltyRank = percentileRanks(scored.map((c) => c.jobsPerYear));
  const valueCutoff = [...scored].sort((a, b) => b.profitPerYear - a.profitPerYear)[Math.max(0, Math.ceil(scored.length * 0.1) - 1)]?.profitPerYear;

  scored.forEach((c, i) => {
    const parts = {
      value: valueRank[i] * 100,
      payment: paymentScore(c.medianDaysToPay, c.overdue),
      loyalty: loyaltyRank[i] * 100 * (c.status === "lapsed" ? 0.5 : 1),
      margin: marginRank[i] * 100,
      winRate: ((c._won + 1) / (c.quotesDecided + 2)) * 100,
    };
    const score = Math.round(parts.value * 0.35 + parts.payment * 0.2 + parts.loyalty * 0.2 + parts.margin * 0.15 + parts.winRate * 0.1);
    c.parts = parts;
    c.score = score;
    c.grade = gradeFor(score);
    if (valueCutoff != null && c.profitPerYear >= valueCutoff && scored.length >= 5) c.tags.push("Top 10% value");
    if ((c.medianDaysToPay ?? 0) > 21) c.tags.push("Slow payer");
    if (c.overdue > 0) c.tags.push("Overdue invoice");
    if (c.margin != null && c.margin < 20) c.tags.push("Thin margin");
    if (c.profit < 0) c.tags.push("Losing money");
  });
  for (const c of base) if (c.referralsMade > 0) c.tags.push(`Referred ${c.referralsMade}`);

  return base
    .map((c) => {
      const { _won, ...rest } = c;
      void _won;
      return rest;
    })
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.profit - a.profit);
}
