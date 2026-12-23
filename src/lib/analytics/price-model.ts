/**
 * What does he usually charge for work like this?
 *
 * Ridge regression on log(price), trained on his own past quotes. Logs because prices scale
 * (hard access adds 20%, not $500) and because the size slope then reads as "twice the wall
 * costs 1.8 times as much". Ridge because he has dozens of quotes, not thousands: a material
 * seen twice is pulled back towards the average instead of being believed outright.
 *
 * Every accuracy figure and range comes from leave-one-out predictions (each quote priced by a
 * model that never saw it), which ridge gives exactly from one fit.
 *
 * Pure functions, dollars ex GST. Runs on the server and live in the quote form.
 */
import { dot, invertSpd, matVec, normalEquations } from "./linalg";
import { mean as meanOf, quantile as quantileOf } from "./stats";

export type Work = {
  category: string | null;
  /** How big, in `unit` (12 m of wall, 40 m2 of paving). */
  size: number | null;
  unit: string | null;
  /** Metres, for walls and the like. */
  height: number | null;
  material: string | null;
  /** easy | normal | hard */
  access: string | null;
};

export type PriceRow = Work & {
  id: string;
  /** Dollars, ex GST. */
  price: number;
  /** ms since epoch. */
  date: number;
};

export const MIN_PRICE_ROWS = 8;
export const MIN_CATEGORY_ROWS = 3;
/** A category's own spread is used for its range once it has this many quotes. */
const OWN_SPREAD_ROWS = 15;
const LAMBDAS = [0.03, 0.1, 0.3, 1, 3, 10];
const YEAR = 365.25 * 86_400_000;

const key = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const positive = (n: number | null | undefined): n is number => n != null && Number.isFinite(n) && n > 0;
const mean = (v: number[]) => meanOf(v) ?? 0;
const quantile = (v: number[], q: number) => quantileOf(v, q) ?? 0;
const median = (v: number[]) => quantile(v, 0.5);

type Uses = { size: boolean; height: boolean; material: boolean; access: boolean };
const EVERYTHING: Uses = { size: true, height: true, material: true, access: true };

/** What's known about a piece of work. A model is fitted for each combination actually asked for. */
export function usesOf(w: Work): Uses {
  return { size: positive(w.size) && !!key(w.unit), height: positive(w.height), material: !!key(w.material), access: !!key(w.access) };
}

type Feature = { name: string; penalty: number; value: (w: Work, date: number) => number };

function countBy<T>(rows: T[], by: (r: T) => string) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(by(r), (m.get(by(r)) ?? 0) + 1);
  return m;
}

function buildFeatures(rows: PriceRow[], uses: Uses, now: number): Feature[] {
  const f: Feature[] = [
    { name: "base", penalty: 0, value: () => 1 },
    // Prices drift up. A new quote is priced as of now (0).
    { name: "years", penalty: 1, value: (_w, date) => Math.min(0, (date - now) / YEAR) },
  ];
  for (const [c, n] of countBy(rows, (r) => key(r.category))) {
    if (c && n >= 2) f.push({ name: `category:${c}`, penalty: 0.3, value: (w) => (key(w.category) === c ? 1 : 0) });
  }

  if (uses.size) {
    // Sizes are centred within "category in this unit", so m2 are never compared with metres and
    // a quote with no size counts as an average one.
    const group = (w: Work) => `${key(w.category)}|${key(w.unit)}`;
    const sized = rows.filter((r) => usesOf(r).size);
    const centre = new Map<string, number>();
    for (const g of countBy(sized, group).keys()) centre.set(g, mean(sized.filter((r) => group(r) === g).map((r) => Math.log(r.size!))));
    const value = (w: Work) => {
      const c = usesOf(w).size ? centre.get(group(w)) : undefined;
      return c === undefined ? 0 : Math.log(w.size!) - c;
    };
    if (sized.length >= 4) f.push({ name: "size", penalty: 0.1, value });
    for (const [c, n] of countBy(sized, (r) => key(r.category))) {
      if (n >= 5) f.push({ name: `size:${c}`, penalty: 1, value: (w) => (key(w.category) === c ? value(w) : 0) });
    }
    for (const [g, n] of countBy(sized, group)) {
      if (n >= 2) f.push({ name: `unit:${g}`, penalty: 1, value: (w) => (usesOf(w).size && group(w) === g ? 1 : 0) });
    }
  }
  if (uses.height) {
    const tall = rows.filter((r) => positive(r.height));
    const centre = new Map<string, number>();
    for (const c of countBy(tall, (r) => key(r.category)).keys()) centre.set(c, mean(tall.filter((r) => key(r.category) === c).map((r) => Math.log(r.height!))));
    if (tall.length >= 4) {
      f.push({
        name: "height",
        penalty: 0.3,
        value: (w) => (positive(w.height) && centre.has(key(w.category)) ? Math.log(w.height) - centre.get(key(w.category))! : 0),
      });
    }
  }
  if (uses.material) {
    const group = (w: Work) => (key(w.material) ? `${key(w.category)}|${key(w.material)}` : "");
    for (const [m, n] of countBy(rows, group)) {
      if (m && n >= 2) f.push({ name: `material:${m}`, penalty: 1, value: (w) => (group(w) === m ? 1 : 0) });
    }
  }
  if (uses.access && rows.filter((r) => ["easy", "hard"].includes(key(r.access))).length >= 4) {
    f.push({ name: "access", penalty: 1, value: (w) => (key(w.access) === "hard" ? 1 : key(w.access) === "easy" ? -1 : 0) });
  }
  return f;
}

function fitRidge(x: number[][], y: number[], penalties: number[]) {
  let best: { lambda: number; beta: number[]; loo: number[]; error: number } | null = null;
  for (const lambda of LAMBDAS) {
    const { a, b } = normalEquations(x, y, penalties.map((p) => p * lambda));
    const inverse = invertSpd(a);
    const beta = matVec(inverse, b);
    // Exact leave-one-out: residual / (1 - leverage).
    const loo = x.map((row, i) => {
      const on = row.flatMap((v, j) => (v === 0 ? [] : [j]));
      let h = 0;
      for (const j of on) for (const k of on) h += row[j] * inverse[j][k] * row[k];
      const leverage = Math.min(0.99, h);
      return y[i] - (y[i] - dot(row, beta)) / (1 - leverage);
    });
    const error = mean(loo.map((p, i) => (y[i] - p) ** 2));
    if (!best || error < best.error) best = { lambda, beta, loo, error };
  }
  return best!;
}

export type PriceEstimate = {
  /** The typical price, dollars ex GST. */
  price: number;
  /** Four in five similar quotes land between these. */
  low: number;
  high: number;
  /** Typical miss for this kind of work, as a share (0.12 = 12%). */
  typicalError: number;
  /** Quotes in this category. */
  similar: number;
  /** Set when the size is well outside anything he's quoted in this unit. */
  stretch: boolean;
  /** Things typed in that no past quote can speak to ("size", "material"). */
  ignored: string[];
};

export type PriceModel = {
  rows: PriceRow[];
  /** Leave-one-out log price for each row, in order. */
  loo: number[];
  /** Median miss, as a share of the price. */
  typicalError: number;
  /** The same for "the median of that category", the guess to beat. */
  baselineError: number;
  /** Share of quotes that fell inside their own 80% range. */
  coverage: number;
  byCategory: { category: string; quotes: number; sized: number; typicalError: number }[];
  /** How much price changes when size doubles, as a multiple. Null without sizes. */
  doubling: number | null;
  /** Yearly drift, as a share. */
  yearly: number;
  /** Percentage effect of each material against that category's average. */
  materials: { category: string; material: string; effect: number; quotes: number }[];
  /** Hard access against normal, as a share. Null without enough access notes. */
  hardAccess: number | null;
  estimate: (w: Work) => PriceEstimate | null;
};

/**
 * Fits on the rows, using only what `uses` says is known. Null until there are enough quotes.
 * With sizes in use, quotes that don't say theirs are left out: they can't be told apart from
 * odd prices, and would blur everything the others teach.
 */
export function fitPriceModel(input: PriceRow[], now: number, uses: Uses = EVERYTHING): PriceModel | null {
  const rows = input.filter((r) => positive(r.price) && key(r.category) && (!uses.size || usesOf(r).size));
  if (rows.length < MIN_PRICE_ROWS) return null;

  const features = buildFeatures(rows, uses, now);
  const encode = (w: Work, date: number) => features.map((f) => f.value(w, date));
  const y = rows.map((r) => Math.log(r.price));
  const fit = fitRidge(rows.map((r) => encode(r, r.date)), y, features.map((f) => f.penalty));
  const residual = y.map((v, i) => v - fit.loo[i]);
  const miss = residual.map((r) => Math.abs(1 - Math.exp(-r)));
  const has = (name: string) => features.some((f) => f.name === name);
  const coef = (name: string) => fit.beta[features.findIndex((f) => f.name === name)] ?? 0;

  const inCategory = new Map<string, number[]>();
  rows.forEach((r, i) => inCategory.set(key(r.category), [...(inCategory.get(key(r.category)) ?? []), i]));

  // The range is what the leave-one-out misses actually looked like.
  const spread = (category: string) => {
    const own = inCategory.get(category) ?? [];
    const r = own.length >= OWN_SPREAD_ROWS ? own.map((i) => residual[i]) : residual;
    // Widened a touch for small samples: the worst cases haven't been seen yet.
    const edge = Math.max(0, 0.1 - 0.5 / r.length);
    return { low: Math.min(0, quantile(r, edge)), high: Math.max(0, quantile(r, 1 - edge)) };
  };

  const baseline = rows.map((r, i) => {
    const others = (inCategory.get(key(r.category)) ?? []).filter((j) => j !== i);
    const guess = median((others.length ? others : rows.map((_, j) => j).filter((j) => j !== i)).map((j) => rows[j].price));
    return Math.abs(guess - r.price) / r.price;
  });

  const label = new Map(rows.map((r) => [key(r.category), r.category!.trim()]));
  const materialLabel = new Map(rows.filter((r) => key(r.material)).map((r) => [`${key(r.category)}|${key(r.material)}`, r.material!.trim()]));

  return {
    rows,
    loo: fit.loo,
    typicalError: median(miss),
    baselineError: median(baseline),
    coverage: mean(rows.map((r, i) => (residual[i] >= spread(key(r.category)).low && residual[i] <= spread(key(r.category)).high ? 1 : 0))),
    byCategory: [...inCategory]
      .map(([c, idx]) => ({ category: label.get(c)!, quotes: idx.length, sized: idx.filter((i) => usesOf(rows[i]).size).length, typicalError: median(idx.map((i) => miss[i])) }))
      .sort((a, b) => b.quotes - a.quotes),
    doubling: has("size") ? 2 ** coef("size") : null,
    yearly: Math.exp(coef("years")) - 1,
    materials: features
      .filter((f) => f.name.startsWith("material:"))
      .map((f) => {
        const group = f.name.slice("material:".length);
        return {
          category: label.get(group.split("|")[0])!,
          material: materialLabel.get(group)!,
          effect: Math.exp(coef(f.name)) - 1,
          quotes: rows.filter((r) => `${key(r.category)}|${key(r.material)}` === group).length,
        };
      })
      .sort((a, b) => b.effect - a.effect),
    hardAccess: has("access") ? Math.exp(coef("access")) - 1 : null,
    estimate(w) {
      const category = key(w.category);
      const own = inCategory.get(category) ?? [];
      if (own.length < MIN_CATEGORY_ROWS) return null;
      const price = Math.exp(dot(encode(w, now), fit.beta));
      const range = spread(category);
      const known = usesOf(w);
      const sizes = own.map((i) => rows[i]).filter((r) => usesOf(r).size && key(r.unit) === key(w.unit)).map((r) => r.size!);
      const ignored: string[] = [];
      if (known.size && (sizes.length === 0 || !has("size"))) ignored.push("size");
      if (known.height && !(has("height") && own.some((i) => positive(rows[i].height)))) ignored.push("height");
      if (known.material && !has(`material:${category}|${key(w.material)}`)) ignored.push("material");
      if (known.access && key(w.access) !== "normal" && !has("access")) ignored.push("access");
      return {
        price,
        low: price * Math.exp(range.low),
        high: price * Math.exp(range.high),
        typicalError: median((own.length >= OWN_SPREAD_ROWS ? own : rows.map((_, i) => i)).map((i) => miss[i])),
        similar: own.length,
        stretch: known.size && sizes.length > 0 && (w.size! > Math.max(...sizes) * 1.5 || w.size! < Math.min(...sizes) / 1.5),
        ignored,
      };
    },
  };
}

/** Past quotes most like this one, closest first: the evidence to show beside a price. */
export function mostSimilar<T extends PriceRow>(rows: T[], w: Work, now: number, limit = 3): T[] {
  const known = usesOf(w);
  return rows
    .filter((r) => key(r.category) && key(r.category) === key(w.category))
    .map((r) => {
      let distance = Math.max(0, now - r.date) / YEAR / 4;
      if (known.size) distance += usesOf(r).size && key(r.unit) === key(w.unit) ? Math.abs(Math.log(r.size! / w.size!)) : 1.5;
      if (known.height) distance += positive(r.height) ? Math.abs(Math.log(r.height / w.height!)) : 0.7;
      if (known.material) distance += key(r.material) === key(w.material) ? 0 : 0.6;
      if (known.access) distance += key(r.access || "normal") === key(w.access) ? 0 : 0.2;
      return { r, distance };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit)
    .map((x) => x.r);
}

/**
 * The price with the best expected profit: chance of winning x (price - cost), searched only
 * between prices he has actually tried. Null when dearer quotes haven't been lost more often:
 * a model that thinks price does nothing would always say "charge more".
 */
export function bestPrice(input: { low: number; high: number; cost: number; chanceAt: (price: number) => number }) {
  const { low, high, cost, chanceAt } = input;
  if (!(cost > 0) || !(high > low) || !(high > cost)) return null;
  if (chanceAt(low) - chanceAt(high) < 0.05) return null;
  let best = { price: 0, chance: 0, expected: -Infinity };
  for (let i = 0; i <= 60; i++) {
    const price = low * (high / low) ** (i / 60);
    const chance = chanceAt(price);
    const expected = chance * (price - cost);
    if (expected > best.expected) best = { price, chance, expected };
  }
  return best.expected > 0 ? best : null;
}

/** Suggestions are round numbers: a model that's 10% out has no business saying $4,317.42. */
export function roundPrice(n: number) {
  const step = n < 500 ? 5 : n < 5000 ? 10 : 50;
  return Math.round(n / step) * step;
}
