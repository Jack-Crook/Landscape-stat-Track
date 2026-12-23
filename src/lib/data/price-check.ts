import "server-only";
import { bestPrice, MIN_CATEGORY_ROWS, MIN_PRICE_ROWS, mostSimilar, roundPrice, usesOf, type PriceEstimate, type Work } from "@/lib/analytics/price-model";
import { quantile } from "@/lib/analytics/stats";
import type { Driver } from "@/lib/analytics/win-model";
import { loadAnalytics, loadPriceModel, loadWinModel, quoteFeatures } from "./analytics";

export type SimilarQuote = {
  id: string;
  title: string;
  date: string;
  price: number;
  size: number | null;
  unit: string | null;
  height: number | null;
  material: string | null;
  status: string;
  /** Margin the finished job really made, in percent. */
  margin: number | null;
};

/** Dollars, ex GST. */
export type PriceCheck = {
  estimate: PriceEstimate | null;
  /** Why there's no estimate yet, in words. */
  missing: string | null;
  similar: SimilarQuote[];
  /** Chance of a yes at the price given, or at the usual price when none is. */
  chance: { probability: number; atPrice: number; average: number; drivers: Driver[]; trusted: boolean } | null;
  best: { price: number; chance: number } | null;
};

export type PriceCheckInput = Work & { quoteId: string | null; clientId: string | null; price: number | null; cost: number | null };

export async function checkPrice(orgId: string, input: PriceCheckInput): Promise<PriceCheck> {
  const [{ clientById, quoteRows, jobStats, now }, prices, wins] = await Promise.all([loadAnalytics(orgId), loadPriceModel(orgId), loadWinModel(orgId)]);
  const category = input.category?.trim() ?? "";
  const estimate = prices.estimate(input, input.quoteId);
  const others = prices.rows.filter((r) => r.id !== input.quoteId);
  const inCategory = others.filter((r) => r.category!.trim().toLowerCase() === category.toLowerCase()).length;

  let missing: string | null = null;
  if (!estimate) {
    if (others.length < MIN_PRICE_ROWS) missing = `Prices start showing after ${MIN_PRICE_ROWS} sent quotes. ${others.length} so far.`;
    else if (!category) missing = "Pick a category to see what you usually charge.";
    else if (inCategory < MIN_CATEGORY_ROWS) missing = `Only ${inCategory} past quote${inCategory === 1 ? "" : "s"} for ${category}. ${MIN_CATEGORY_ROWS} are needed.`;
    else missing = "Not enough past quotes yet.";
  }

  const close = mostSimilar(others, input, now.getTime());
  const byId = new Map(quoteRows.map((q) => [q.id, q]));
  const finished = new Map(jobStats.map((j) => [j.id, j]));
  const similar = close.map((r): SimilarQuote => {
    const q = byId.get(r.id)!;
    const job = q.jobId ? finished.get(q.jobId) : undefined;
    return {
      id: r.id, title: q.title, date: new Date(r.date).toISOString(), price: r.price, size: r.size, unit: r.unit, height: r.height, material: r.material,
      status: q.status, margin: job && job.revenue > 0 ? (job.profit / job.revenue) * 100 : null,
    };
  });

  let chance: PriceCheck["chance"] = null;
  let best: PriceCheck["best"] = null;
  const atPrice = input.price ?? (estimate && roundPrice(estimate.price));
  if (wins.win.ok && atPrice) {
    const model = wins.win.model;
    const quote = input.quoteId ? byId.get(input.quoteId) : undefined;
    const when = quote?.sentAt ?? quote?.createdAt ?? now;
    const client = input.clientId ? clientById.get(input.clientId) : undefined;
    const usual = prices.usual(input, input.quoteId);
    const before = wins.hadPriorWork(input.clientId, when.getTime(), quote?.jobId);
    const predict = (price: number) =>
      model.predict(
        quoteFeatures({ category: input.category, subtotal: price.toFixed(2), estimatedCost: input.cost ? input.cost.toFixed(2) : null, sentAt: when, createdAt: when }, client, before, usual)
      );
    const p = predict(atPrice);
    const trusted = model.metrics.skill > 0.02;
    chance = { probability: p.probability, atPrice, average: model.baseRate, drivers: p.drivers, trusted };

    const tried = wins.examples.map((e) => e.features.relPrice).filter((v): v is number => typeof v === "number");
    if (trusted && usual && input.cost && usesOf(input).size && tried.length >= 20) {
      best = bestPrice({
        low: usual * (1 + quantile(tried, 0.05)! / 100),
        high: usual * (1 + quantile(tried, 0.95)! / 100),
        cost: input.cost,
        chanceAt: (price) => predict(price).probability,
      });
    }
  }
  return { estimate, missing, similar, chance, best };
}
