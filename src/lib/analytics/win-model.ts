/**
 * "Will they say yes?" model: logistic regression over decided quotes.
 * Pure: the data loader (src/lib/data/analytics.ts) turns quotes into Examples.
 */
import {
  buildEncoder,
  encode,
  fitLogistic,
  predictRow,
  auc,
  brier,
  seededShuffle,
  OTHER,
  UNKNOWN,
  type Encoder,
  type Example,
  type FeatureSpec,
  type Features,
} from "./logistic";
import { wilson } from "./stats";

export const MIN_EXAMPLES = 20;
export const MIN_EACH_OUTCOME = 5;
const LAMBDAS = [0.3, 1, 3, 10];
const FOLDS = 5;

export type LevelEffect = {
  group: string;
  groupLabel: string;
  level: string;
  levelLabel: string;
  n: number;
  won: number;
  rate: number;
  low: number;
  high: number;
  /** Odds of winning compared with an average quote; 1 = no effect. */
  oddsMultiplier: number;
};

export type Driver = { group: string; label: string; points: number };

export type WinModel = {
  n: number;
  wins: number;
  baseRate: number;
  lambda: number;
  metrics: { auc: number | null; brier: number; baselineBrier: number; skill: number; accuracy: number };
  calibration: { label: string; predicted: number; actual: number; n: number }[];
  /** Factors ranked by how much they move predictions (std dev of contribution, in log-odds). */
  importance: { group: string; label: string; weight: number }[];
  effects: LevelEffect[];
  /** Effect of a numeric feature: odds multiplier per doubling (price) or per +10 (percent). */
  numericEffects: { group: string; label: string; multiplier: number; per: string }[];
  predict: (f: Features) => { probability: number; drivers: Driver[] };
};

export type TrainResult = { ok: true; model: WinModel } | { ok: false; n: number; wins: number; reason: string };

function levelLabel(spec: FeatureSpec, level: string) {
  if (level === OTHER) return "Other (rare)";
  if (level === UNKNOWN) return "Not recorded";
  return spec.levelLabel ? spec.levelLabel(level) : level;
}

function fit(examples: Example[], specs: FeatureSpec[], lambda: number) {
  const enc = buildEncoder(specs, examples);
  const X = examples.map((e) => encode(enc, e.features));
  const y = examples.map((e) => (e.won ? 1 : 0));
  return { enc, w: fitLogistic(X, y, lambda), X };
}

function crossValidate(examples: Example[], specs: FeatureSpec[], lambda: number) {
  const shuffled = seededShuffle(examples);
  const probs: number[] = [];
  const labels: number[] = [];
  const baseProbs: number[] = [];
  for (let k = 0; k < FOLDS; k++) {
    const test = shuffled.filter((_, i) => i % FOLDS === k);
    const train = shuffled.filter((_, i) => i % FOLDS !== k);
    if (!test.length || !train.some((e) => e.won) || !train.some((e) => !e.won)) continue;
    const { enc, w } = fit(train, specs, lambda);
    const trainRate = train.filter((e) => e.won).length / train.length;
    for (const e of test) {
      probs.push(predictRow(w, encode(enc, e.features)));
      baseProbs.push(trainRate);
      labels.push(e.won ? 1 : 0);
    }
  }
  const logLoss = -probs.reduce((s, p, i) => s + (labels[i] ? Math.log(Math.max(p, 1e-9)) : Math.log(Math.max(1 - p, 1e-9))), 0) / Math.max(1, probs.length);
  return { probs, labels, baseProbs, logLoss };
}

/** Sum of w·x for one feature group's columns. */
function groupContribution(enc: Encoder, w: number[], row: number[], group: string) {
  let s = 0;
  enc.columns.forEach((col, j) => {
    if (col.group === group) s += w[j + 1] * row[j + 1];
  });
  return s;
}

export function trainWinModel(examples: Example[], specs: FeatureSpec[]): TrainResult {
  const wins = examples.filter((e) => e.won).length;
  const n = examples.length;
  if (n < MIN_EXAMPLES) return { ok: false, n, wins, reason: `Needs at least ${MIN_EXAMPLES} quotes with an outcome (has ${n}).` };
  if (wins < MIN_EACH_OUTCOME || n - wins < MIN_EACH_OUTCOME) {
    return { ok: false, n, wins, reason: `Needs at least ${MIN_EACH_OUTCOME} won and ${MIN_EACH_OUTCOME} lost quotes to learn the difference.` };
  }

  // Pick the regularisation strength by cross-validated log loss.
  const runs = LAMBDAS.map((lambda) => ({ lambda, cv: crossValidate(examples, specs, lambda) }));
  const best = runs.sort((a, b) => a.cv.logLoss - b.cv.logLoss)[0];
  const { probs, labels, baseProbs } = best.cv;

  const brierModel = brier(probs, labels);
  const brierBase = brier(baseProbs, labels);
  const metrics = {
    auc: auc(probs, labels),
    brier: brierModel,
    baselineBrier: brierBase,
    skill: brierBase > 0 ? 1 - brierModel / brierBase : 0,
    accuracy: probs.filter((p, i) => (p >= 0.5 ? 1 : 0) === labels[i]).length / Math.max(1, probs.length),
  };

  // Calibration: out-of-fold predictions in four bands.
  const bands = [
    { label: "Under 25%", lo: 0, hi: 0.25 },
    { label: "25–50%", lo: 0.25, hi: 0.5 },
    { label: "50–75%", lo: 0.5, hi: 0.75 },
    { label: "75%+", lo: 0.75, hi: 1.01 },
  ];
  const calibration = bands
    .map((b) => {
      const idx = probs.map((p, i) => (p >= b.lo && p < b.hi ? i : -1)).filter((i) => i >= 0);
      return {
        label: b.label,
        n: idx.length,
        predicted: idx.length ? idx.reduce((s, i) => s + probs[i], 0) / idx.length : 0,
        actual: idx.length ? idx.reduce((s, i) => s + labels[i], 0) / idx.length : 0,
      };
    })
    .filter((b) => b.n > 0);

  // Final model on all data.
  const { enc, w, X } = fit(examples, specs, best.lambda);
  const specOf = new Map(specs.map((s) => [s.key, s]));
  const avgContribution = new Map<string, number>();
  const importance: WinModel["importance"] = [];
  for (const spec of specs) {
    const cs = X.map((row) => groupContribution(enc, w, row, spec.key));
    const m = cs.reduce((a, b) => a + b, 0) / cs.length;
    avgContribution.set(spec.key, m);
    importance.push({ group: spec.key, label: spec.label, weight: Math.sqrt(cs.reduce((a, c) => a + (c - m) ** 2, 0) / cs.length) });
  }
  importance.sort((a, b) => b.weight - a.weight);

  const effects: LevelEffect[] = [];
  const numericEffects: WinModel["numericEffects"] = [];
  enc.columns.forEach((col, j) => {
    const spec = specOf.get(col.group)!;
    if (col.kind === "number") {
      const perUnit = w[j + 1] / col.sd;
      if (spec.key === "logPrice") numericEffects.push({ group: spec.key, label: spec.label, multiplier: Math.exp(perUnit * Math.log10(2)), per: "each time the price doubles" });
      else if (spec.key === "relPrice") numericEffects.push({ group: spec.key, label: spec.label, multiplier: Math.exp(perUnit * 10), per: "for each 10% above your usual price" });
      else numericEffects.push({ group: spec.key, label: spec.label, multiplier: Math.exp(perUnit * 10), per: "per 10 points" });
      return;
    }
    const members = examples.filter((e, i) => X[i][j + 1] === 1);
    const won = members.filter((e) => e.won).length;
    const ci = wilson(won, members.length);
    effects.push({
      group: col.group,
      groupLabel: spec.label,
      level: col.level,
      levelLabel: levelLabel(spec, col.level),
      n: members.length,
      won,
      rate: ci?.rate ?? 0,
      low: ci?.low ?? 0,
      high: ci?.high ?? 0,
      oddsMultiplier: Math.exp(w[j + 1] - avgContribution.get(col.group)!),
    });
  });

  const predict = (f: Features) => {
    const row = encode(enc, f);
    const probability = predictRow(w, row);
    const z = Math.log(probability / (1 - probability));
    const drivers: Driver[] = specs.map((spec) => {
      const delta = groupContribution(enc, w, row, spec.key) - avgContribution.get(spec.key)!;
      const withoutIt = 1 / (1 + Math.exp(-(z - delta)));
      let label = spec.label;
      if (spec.kind === "category") label = `${spec.label}: ${levelLabel(spec, encLevel(enc, spec.key, row) ?? UNKNOWN)}`;
      return { group: spec.key, label, points: (probability - withoutIt) * 100 };
    });
    drivers.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
    return { probability, drivers };
  };

  return {
    ok: true,
    model: { n, wins, baseRate: wins / n, lambda: best.lambda, metrics, calibration, importance, effects, numericEffects, predict },
  };
}

/** The level an encoded row has switched on for a group. */
function encLevel(enc: Encoder, group: string, row: number[]): string | null {
  for (let j = 0; j < enc.columns.length; j++) {
    const col = enc.columns[j];
    if (col.group === group && col.kind === "category" && row[j + 1] === 1) return col.level;
  }
  return null;
}
