/**
 * Logistic regression with L2 (ridge) regularisation, fitted by Newton's method
 * (IRLS). Small and exact: the business has hundreds of quotes, not millions,
 * so a closed-form-ish fit beats gradient descent and needs no ML library.
 *
 * Features are encoded by `buildEncoder`: categorical values become one column
 * per level (rare levels pooled into "Other", missing into "Unknown") and
 * numbers are standardised. The ridge penalty keeps the one-hot columns
 * identifiable without dropping a reference level, so every level gets its own
 * readable effect.
 */

export type FeatureValue = string | number | null | undefined;
export type Features = Record<string, FeatureValue>;
export type Example = { features: Features; won: boolean };

export type FeatureSpec = {
  key: string;
  label: string;
  kind: "category" | "number";
  /** Turns a raw level key into a readable label. */
  levelLabel?: (level: string) => string;
};

type Column =
  | { group: string; kind: "category"; level: string }
  | { group: string; kind: "number"; mean: number; sd: number };

export type Encoder = { specs: FeatureSpec[]; columns: Column[] };

export const OTHER = "__other";
export const UNKNOWN = "__unknown";

function categoryOf(v: FeatureValue): string {
  return v == null || v === "" ? UNKNOWN : String(v);
}

/** Builds the column layout from training data. Levels seen fewer than minCount times pool into Other. */
export function buildEncoder(specs: FeatureSpec[], examples: Example[], minCount = 3): Encoder {
  const columns: Column[] = [];
  for (const spec of specs) {
    if (spec.kind === "number") {
      const xs = examples.map((e) => e.features[spec.key]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const m = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
      const sd = xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)) : 1;
      columns.push({ group: spec.key, kind: "number", mean: m, sd: sd || 1 });
      continue;
    }
    const counts = new Map<string, number>();
    for (const e of examples) {
      const c = categoryOf(e.features[spec.key]);
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const kept = [...counts].filter(([level, n]) => n >= minCount || level === UNKNOWN).map(([level]) => level);
    const pooled = [...counts].some(([level, n]) => n < minCount && level !== UNKNOWN);
    for (const level of kept.sort()) columns.push({ group: spec.key, kind: "category", level });
    if (pooled) columns.push({ group: spec.key, kind: "category", level: OTHER });
  }
  return { specs, columns };
}

/** Maps a raw category value to the level the encoder knows (Other / Unknown for unseen). */
export function levelFor(enc: Encoder, group: string, value: FeatureValue): string {
  const c = categoryOf(value);
  const levels = enc.columns.filter((col) => col.group === group && col.kind === "category").map((col) => (col as { level: string }).level);
  if (levels.includes(c)) return c;
  if (c === UNKNOWN) return levels.includes(UNKNOWN) ? UNKNOWN : levels.includes(OTHER) ? OTHER : c;
  return levels.includes(OTHER) ? OTHER : c;
}

/** Encodes one example as a row with a leading 1 for the intercept. */
export function encode(enc: Encoder, f: Features): number[] {
  const row = [1];
  const levelCache = new Map<string, string>();
  for (const col of enc.columns) {
    if (col.kind === "number") {
      const v = f[col.group];
      row.push(typeof v === "number" && Number.isFinite(v) ? (v - col.mean) / col.sd : 0);
    } else {
      if (!levelCache.has(col.group)) levelCache.set(col.group, levelFor(enc, col.group, f[col.group]));
      row.push(levelCache.get(col.group) === col.level ? 1 : 0);
    }
  }
  return row;
}

export const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/** Solves A x = b by Gaussian elimination with partial pivoting. A is modified. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    [b[i], b[p]] = [b[p], b[i]];
    const d = A[i][i] || 1e-12;
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / d;
      if (f === 0) continue;
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
    x[i] = s / (A[i][i] || 1e-12);
  }
  return x;
}

/** Fits weights (index 0 = intercept, not penalised). */
export function fitLogistic(X: number[][], y: number[], lambda = 1, maxIter = 50): number[] {
  const p = X[0]?.length ?? 1;
  const w = new Array<number>(p).fill(0);
  const base = Math.min(0.99, Math.max(0.01, y.reduce((a, b) => a + b, 0) / Math.max(1, y.length)));
  w[0] = Math.log(base / (1 - base));
  for (let iter = 0; iter < maxIter; iter++) {
    const g = new Array<number>(p).fill(0);
    const H = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    for (let i = 0; i < X.length; i++) {
      const xi = X[i];
      let z = 0;
      for (let j = 0; j < p; j++) z += xi[j] * w[j];
      const mu = sigmoid(z);
      const r = y[i] - mu;
      const s = Math.max(mu * (1 - mu), 1e-9);
      for (let j = 0; j < p; j++) {
        if (xi[j] === 0) continue;
        g[j] += xi[j] * r;
        for (let k = j; k < p; k++) if (xi[k] !== 0) H[j][k] += s * xi[j] * xi[k];
      }
    }
    for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) H[j][k] = H[k][j];
    for (let j = 1; j < p; j++) {
      g[j] -= lambda * w[j];
      H[j][j] += lambda;
    }
    const step = solve(H, g);
    let change = 0;
    for (let j = 0; j < p; j++) {
      w[j] += step[j];
      change = Math.max(change, Math.abs(step[j]));
    }
    if (change < 1e-7) break;
  }
  return w;
}

export function predictRow(w: number[], row: number[]): number {
  let z = 0;
  for (let j = 0; j < w.length; j++) z += w[j] * row[j];
  return sigmoid(z);
}

// ─── Evaluation ───────────────────────────────────────────────────────────────

/** Area under the ROC curve (probability a random win scores above a random loss). */
export function auc(scores: number[], labels: number[]): number | null {
  const pos = scores.filter((_, i) => labels[i] === 1);
  const neg = scores.filter((_, i) => labels[i] === 0);
  if (!pos.length || !neg.length) return null;
  // Rank-based (Mann-Whitney U) with tie handling.
  const all = scores.map((s, i) => ({ s, l: labels[i] })).sort((a, b) => a.s - b.s);
  let rankSumPos = 0;
  let i = 0;
  while (i < all.length) {
    let j = i;
    while (j + 1 < all.length && all[j + 1].s === all[i].s) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (all[k].l === 1) rankSumPos += avg;
    i = j + 1;
  }
  return (rankSumPos - (pos.length * (pos.length + 1)) / 2) / (pos.length * neg.length);
}

export function brier(probs: number[], labels: number[]): number {
  return probs.reduce((s, p, i) => s + (p - labels[i]) ** 2, 0) / Math.max(1, probs.length);
}

/** Deterministic shuffle (LCG) so cross-validation numbers don't jump on every page load. */
export function seededShuffle<T>(xs: T[], seed = 7): T[] {
  const out = [...xs];
  let s = seed;
  const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
