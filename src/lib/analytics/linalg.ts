/** The little linear algebra the price model needs. Matrices are arrays of rows. */

/** Inverse of a symmetric positive-definite matrix, by Cholesky. */
export function invertSpd(a: number[][]): number[][] {
  const n = a.length;
  const l = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = a[i][j];
      for (let k = 0; k < j; k++) s -= l[i][k] * l[j][k];
      if (i === j) {
        if (s <= 1e-12) throw new Error("Matrix is not positive definite");
        l[i][i] = Math.sqrt(s);
      } else l[i][j] = s / l[j][j];
    }
  }
  // Invert L, then A^-1 = L^-T L^-1.
  const li = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let c = 0; c < n; c++) {
    for (let i = c; i < n; i++) {
      let s = i === c ? 1 : 0;
      for (let k = c; k < i; k++) s -= l[i][k] * li[k][c];
      li[i][c] = s / l[i][i];
    }
  }
  const out = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = 0;
      for (let k = i; k < n; k++) s += li[k][i] * li[k][j];
      out[i][j] = out[j][i] = s;
    }
  }
  return out;
}

export const dot = (a: number[], b: number[]) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

export const matVec = (m: number[][], v: number[]) => m.map((row) => dot(row, v));

/** X'X + diag(penalty) and X'y. Rows are mostly zeros (one-hots), so zeros are skipped. */
export function normalEquations(x: number[][], y: number[], penalty: number[]) {
  const p = penalty.length;
  const a = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  x.forEach((row, r) => {
    for (let i = 0; i < p; i++) {
      if (row[i] === 0) continue;
      const xi = row[i];
      b[i] += xi * y[r];
      for (let j = 0; j <= i; j++) if (row[j] !== 0) a[i][j] += xi * row[j];
    }
  });
  for (let i = 0; i < p; i++) {
    a[i][i] += penalty[i];
    for (let j = 0; j < i; j++) a[j][i] = a[i][j];
  }
  return { a, b };
}
