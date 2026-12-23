import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { clients, invoices, jobs, mileageLogs, quotes, type Client, type Quote } from "@/db/schema";
import { toCents } from "@/lib/money";
import { AGE_BRACKET_LABELS, CLIENT_TYPE_LABELS, LEAD_SOURCE_LABELS } from "@/lib/constants";
import { areaOf } from "@/lib/analytics/area";
import { scoreCustomers, type CustomerScore } from "@/lib/analytics/customers";
import { trainWinModel } from "@/lib/analytics/win-model";
import type { Example, FeatureSpec, Features } from "@/lib/analytics/logistic";
import type { JobStat } from "@/lib/analytics/profit";
import { fitPriceModel, usesOf, type PriceEstimate, type PriceRow, type Work } from "@/lib/analytics/price-model";
import { wilson } from "@/lib/analytics/stats";

const FINISHED = ["completed", "invoiced", "paid"];
const DECIDED = ["accepted", "declined", "no_response"];

export const SEASONS: Record<number, string> = { 11: "Summer", 0: "Summer", 1: "Summer", 2: "Autumn", 3: "Autumn", 4: "Autumn", 5: "Winter", 6: "Winter", 7: "Winter", 8: "Spring", 9: "Spring", 10: "Spring" };

export const WIN_FEATURES: FeatureSpec[] = [
  { key: "category", label: "Kind of work", kind: "category" },
  { key: "logPrice", label: "Quote size", kind: "number" },
  { key: "relPrice", label: "Price against your usual", kind: "number" },
  { key: "marginPct", label: "Your margin on the quote", kind: "number" },
  { key: "leadSource", label: "Found you through", kind: "category", levelLabel: (l) => LEAD_SOURCE_LABELS[l] ?? l },
  { key: "clientType", label: "Client type", kind: "category", levelLabel: (l) => CLIENT_TYPE_LABELS[l] ?? l },
  { key: "ageBracket", label: "Age group", kind: "category", levelLabel: (l) => AGE_BRACKET_LABELS[l] ?? l },
  { key: "area", label: "Area", kind: "category" },
  { key: "returning", label: "Client history", kind: "category", levelLabel: (l) => (l === "yes" ? "Has had work done before" : "New client") },
  { key: "season", label: "Season", kind: "category" },
];

/** Dimensions for the "who are your customers" breakdowns. */
export const DIMENSIONS = [
  { key: "leadSource", label: "How they found you", labels: LEAD_SOURCE_LABELS },
  { key: "area", label: "Area", labels: {} as Record<string, string> },
  { key: "clientType", label: "Client type", labels: CLIENT_TYPE_LABELS },
  { key: "ageBracket", label: "Age group", labels: AGE_BRACKET_LABELS },
] as const;
export type DimensionKey = (typeof DIMENSIONS)[number]["key"];

function clientDims(c: Client | undefined): Record<DimensionKey, string | null> {
  return {
    leadSource: c?.leadSource ?? null,
    area: areaOf(c),
    clientType: c?.clientType ?? null,
    ageBracket: c?.ageBracket ?? null,
  };
}

type Quoted = Pick<Quote, "category" | "subtotal" | "estimatedCost" | "sentAt" | "createdAt">;

/**
 * `usual` is what he'd normally charge for this work (dollars), when its size is known. Then
 * "quote size" means the size of the job, and how dear it is sits in its own feature. Without a
 * size the two can't be told apart, so the price alone stands for both.
 */
export function quoteFeatures(q: Quoted, client: Client | undefined, hadPriorWork: boolean, usual: number | null = null): Features {
  const sub = toCents(q.subtotal);
  const est = q.estimatedCost != null ? toCents(q.estimatedCost) : null;
  const when = q.sentAt ?? q.createdAt;
  return {
    category: q.category,
    logPrice: usual ? Math.log10(usual) : sub > 0 ? Math.log10(sub / 100) : null,
    // Capped: beyond this it's a typo or a different job, not a price.
    relPrice: usual && sub > 0 ? Math.max(-60, Math.min(100, (sub / 100 / usual - 1) * 100)) : null,
    marginPct: est != null && sub > 0 ? ((sub - est) / sub) * 100 : null,
    ...clientDims(client),
    returning: client ? (hadPriorWork ? "yes" : "no") : null,
    season: SEASONS[when.getMonth()],
  };
}

/** Everything the analysis pages need, loaded once per request. */
export const loadAnalytics = cache(async (orgId: string) => {
  const [jobRows, quoteRows, clientRows, invoiceRows, miles] = await Promise.all([
    db.select().from(jobs).where(eq(jobs.orgId, orgId)),
    db.select().from(quotes).where(eq(quotes.orgId, orgId)),
    db.select().from(clients).where(eq(clients.orgId, orgId)),
    db.select().from(invoices).where(eq(invoices.orgId, orgId)),
    db.select({ jobId: mileageLogs.jobId, km: mileageLogs.km, total: mileageLogs.total }).from(mileageLogs).innerJoin(jobs, eq(jobs.id, mileageLogs.jobId)).where(eq(jobs.orgId, orgId)),
  ]);
  const now = new Date();
  const clientById = new Map(clientRows.map((c) => [c.id, c]));
  const jobDate = (j: (typeof jobRows)[number]) => j.completedAt ?? j.startDate ?? j.createdAt;

  const kmByJob = new Map<string, number>();
  for (const m of miles) kmByJob.set(m.jobId, (kmByJob.get(m.jobId) ?? 0) + Number(m.km));

  // ── Finished jobs ──
  const finished = jobRows.filter((j) => FINISHED.includes(j.status) && j.profit != null);
  const jobStats: (JobStat & { clientId: string | null; km: number })[] = finished.map((j) => ({
    id: j.id,
    name: j.name,
    category: j.category || "Uncategorised",
    date: jobDate(j),
    // Profit follows the invoices once there are any, so revenue has to as well.
    revenue: toCents(j.profit) + toCents(j.actualCost),
    profit: toCents(j.profit),
    hours: j.hoursWorked != null && Number(j.hoursWorked) > 0 ? Number(j.hoursWorked) : null,
    clientId: j.clientId,
    km: kmByJob.get(j.id) ?? 0,
  }));

  const decided = quoteRows.filter((q) => DECIDED.includes(q.status));
  const jobsByClient = new Map<string, (typeof jobRows)[number][]>();
  for (const j of jobRows) if (j.clientId) jobsByClient.set(j.clientId, [...(jobsByClient.get(j.clientId) ?? []), j]);

  // ── Customers ──
  const referrals = new Map<string, number>();
  for (const c of clientRows) {
    const r = c.referredBy?.trim().toLowerCase();
    if (r) referrals.set(r, (referrals.get(r) ?? 0) + 1);
  }
  const customers = scoreCustomers(
    clientRows.map((c) => ({
      id: c.id,
      name: c.name,
      jobs: jobStats.filter((j) => j.clientId === c.id),
      invoices: invoiceRows
        .filter((i) => i.clientId === c.id && i.status !== "void" && i.status !== "draft")
        .map((i) => ({ issueDate: i.issueDate, paidAt: i.paidAt, dueDate: i.dueDate, total: toCents(i.total), paid: i.status === "paid" })),
      quotes: decided.filter((q) => q.clientId === c.id).map((q) => ({ won: q.status === "accepted" })),
      referralsMade: referrals.get(c.name.trim().toLowerCase()) ?? 0,
    })),
    now
  );
  const customerById = new Map(customers.map((c) => [c.id, c]));

  // ── Breakdowns by lead source, area, client type, age ──
  const breakdown = (dim: DimensionKey, labels: Record<string, string>) => {
    type Acc = { key: string; label: string; clients: number; withJobs: number; repeat: number; quotes: number; won: number; jobs: number; revenue: number; profit: number; km: number; scores: number[]; lifetime: number };
    const acc = new Map<string, Acc>();
    const get = (raw: string | null) => {
      const key = raw ?? "__none";
      if (!acc.has(key)) {
        acc.set(key, { key, label: raw == null ? "Not recorded" : labels[raw] ?? raw, clients: 0, withJobs: 0, repeat: 0, quotes: 0, won: 0, jobs: 0, revenue: 0, profit: 0, km: 0, scores: [], lifetime: 0 });
      }
      return acc.get(key)!;
    };
    for (const c of clientRows) {
      const a = get(clientDims(c)[dim]);
      a.clients++;
      const s = customerById.get(c.id);
      if (s && s.jobs > 0) {
        a.withJobs++;
        a.lifetime += s.profit;
        if (s.jobs >= 2) a.repeat++;
        if (s.score != null) a.scores.push(s.score);
      }
    }
    for (const q of decided) {
      const a = get(clientDims(q.clientId ? clientById.get(q.clientId) : undefined)[dim]);
      a.quotes++;
      if (q.status === "accepted") a.won++;
    }
    for (const j of jobStats) {
      const a = get(clientDims(j.clientId ? clientById.get(j.clientId) : undefined)[dim]);
      a.jobs++;
      a.revenue += j.revenue;
      a.profit += j.profit;
      a.km += j.km;
    }
    return [...acc.values()]
      .map((a) => {
        const ci = wilson(a.won, a.quotes);
        return {
          key: a.key,
          label: a.label,
          clients: a.clients,
          quotes: a.quotes,
          won: a.won,
          winRate: ci ? ci.rate * 100 : null,
          winLow: ci ? ci.low * 100 : null,
          winHigh: ci ? ci.high * 100 : null,
          jobs: a.jobs,
          revenue: a.revenue,
          profit: a.profit,
          profitPerJob: a.jobs ? Math.round(a.profit / a.jobs) : null,
          margin: a.revenue > 0 ? (a.profit / a.revenue) * 100 : null,
          kmPerJob: a.jobs ? a.km / a.jobs : null,
          repeatRate: a.withJobs ? (a.repeat / a.withJobs) * 100 : null,
          lifetimePerClient: a.withJobs ? Math.round(a.lifetime / a.withJobs) : null,
          avgScore: a.scores.length ? a.scores.reduce((x, y) => x + y, 0) / a.scores.length : null,
        };
      })
      .sort((a, b) => b.profit - a.profit || b.clients - a.clients);
  };

  const recorded = {
    clients: clientRows.length,
    leadSource: clientRows.filter((c) => c.leadSource).length,
    clientType: clientRows.filter((c) => c.clientType).length,
    ageBracket: clientRows.filter((c) => c.ageBracket).length,
    area: clientRows.filter((c) => areaOf(c)).length,
  };

  return {
    now,
    jobStats,
    quoteRows,
    decided,
    clientById,
    jobsByClient,
    customers,
    customerById,
    breakdowns: Object.fromEntries(DIMENSIONS.map((d) => [d.key, breakdown(d.key, d.labels)])) as Record<DimensionKey, ReturnType<typeof breakdown>>,
    recorded,
  };
});

export type Analytics = Awaited<ReturnType<typeof loadAnalytics>>;

export const workOf = (q: Pick<Quote, "category" | "workSize" | "workUnit" | "workHeight" | "material" | "siteAccess">): Work => ({
  category: q.category,
  size: q.workSize == null ? null : Number(q.workSize),
  unit: q.workUnit,
  height: q.workHeight == null ? null : Number(q.workHeight),
  material: q.material,
  access: q.siteAccess,
});

/** The price model over every quote that has gone out, won or lost: both are prices he chose. */
export const loadPriceModel = cache(async (orgId: string) => {
  const { quoteRows, now } = await loadAnalytics(orgId);
  const rows: PriceRow[] = quoteRows
    .filter((q) => q.status !== "draft" && toCents(q.subtotal) > 0 && q.category?.trim())
    .map((q) => ({ ...workOf(q), id: q.id, price: toCents(q.subtotal) / 100, date: (q.sentAt ?? q.createdAt).getTime() }));
  /** Learned from quotes that say how big the work was. */
  const sized = fitPriceModel(rows, now.getTime());

  const fits = new Map<string, ReturnType<typeof fitPriceModel>>();
  /** Prices a piece of work from what's known about it, leaving out the quote being priced. */
  const estimate = (work: Work, exceptId?: string | null): PriceEstimate | null => {
    const uses = usesOf(work);
    const key = JSON.stringify([uses, exceptId ?? null]);
    if (!fits.has(key)) fits.set(key, fitPriceModel(exceptId ? rows.filter((r) => r.id !== exceptId) : rows, now.getTime(), uses));
    const answer = fits.get(key)?.estimate(work) ?? null;
    if (!uses.size || (answer && !answer.ignored.includes("size"))) return answer;
    // No past quote of this kind says how big it was in this unit, so go by the rest.
    const rough = estimate({ ...work, size: null }, exceptId);
    return rough && { ...rough, ignored: ["size", ...rough.ignored] };
  };
  /** His usual price, only when it's really about this work: the size is known and compared with others like it. */
  const usual = (work: Work, exceptId?: string | null) => {
    if (!usesOf(work).size) return null;
    const e = estimate(work, exceptId);
    return e && !e.ignored.includes("size") ? e.price : null;
  };
  return { rows, model: sized ?? fitPriceModel(rows, now.getTime(), { size: false, height: true, material: true, access: true }), estimate, usual };
});

/** Trains the win-chance model on decided quotes and scores the open ones. Separate so pages that don't need it skip the fit. */
export const loadWinModel = cache(async (orgId: string) => {
  const [{ quoteRows, decided, clientById, jobsByClient }, prices] = await Promise.all([loadAnalytics(orgId), loadPriceModel(orgId)]);
  const hadPriorWork = (clientId: string | null, when: number, jobId: string | null = null) =>
    !!clientId && (jobsByClient.get(clientId) ?? []).some((j) => j.id !== jobId && (j.startDate ?? j.createdAt).getTime() < when);
  // Decided quotes are measured against a prediction made without them, or each would drag its own benchmark along.
  const leftOut = new Map(prices.model?.rows.map((r, i) => [r.id, Math.exp(prices.model!.loo[i])]));
  const usualFor = (q: Quote) => (DECIDED.includes(q.status) ? (usesOf(workOf(q)).size ? leftOut.get(q.id) ?? null : null) : prices.usual(workOf(q), q.id));
  const featuresFor = (q: Quote) =>
    quoteFeatures(q, q.clientId ? clientById.get(q.clientId) : undefined, hadPriorWork(q.clientId, (q.sentAt ?? q.createdAt).getTime(), q.jobId), usualFor(q));
  const examples: Example[] = decided.map((q) => ({ features: featuresFor(q), won: q.status === "accepted" }));
  const win = trainWinModel(examples, WIN_FEATURES);

  const openQuotes = quoteRows
    .filter((q) => q.status === "sent" || q.status === "draft")
    .map((q) => ({ quote: q, client: q.clientId ? clientById.get(q.clientId) : undefined, prediction: win.ok ? win.model.predict(featuresFor(q)) : null }))
    .sort((a, b) => (b.prediction?.probability ?? 0) * toCents(b.quote.subtotal) - (a.prediction?.probability ?? 0) * toCents(a.quote.subtotal));

  return { win, openQuotes, featuresFor, examples, hadPriorWork };
});
export type { CustomerScore };
