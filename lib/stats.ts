// Robust summaries used by the value model. All inputs are plain numbers from the snapshot.

export function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** Linear quantile on a sorted array (the R-7 / "inclusive" interpolation). */
export function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) throw new Error('quantile of an empty sample');
  if (sorted.length === 1) return sorted[0]!;
  const x = (sorted.length - 1) * p;
  const i = Math.floor(x);
  const f = x - i;
  const lo = sorted[i]!;
  const hi = sorted[Math.min(sorted.length - 1, i + 1)]!;
  return lo * (1 - f) + hi * f;
}

/**
 * Drop the outer 10% (at least one observation each side) when the sample has
 * at least 8 points. Smaller samples are returned unchanged: the median is
 * already the robust summary, and trimming them would leave almost nothing.
 */
export function trimTails(sorted: number[]): number[] {
  const n = sorted.length;
  if (n < 8) return sorted;
  const k = Math.max(1, Math.floor(n * 0.1));
  return sorted.slice(k, n - k);
}

export interface Quartiles {
  n: number;
  used: number;
  p25: number;
  p50: number;
  p75: number;
}

export function robustQuartiles(values: number[]): Quartiles {
  const sorted = values.slice().sort((a, b) => a - b);
  const used = trimTails(sorted);
  return {
    n: sorted.length,
    used: used.length,
    p25: quantile(used, 0.25),
    p50: quantile(used, 0.5),
    p75: quantile(used, 0.75),
  };
}

/** Ordinary least squares of y on x. Slope is in y-units per x-unit. */
export function ols(xs: number[], ys: number[]): { a: number; b: number } | null {
  const n = xs.length;
  if (n < 3 || ys.length !== n) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i]!;
    sy += ys[i]!;
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i]! - mx;
    num += a * (ys[i]! - my);
    den += a * a;
  }
  if (den === 0) return null;
  const b = num / den;
  return { a: my - b * mx, b };
}

/** Average ranks for ties, then Pearson's correlation of the ranks. */
export function spearman(xs: number[], ys: number[]): number | null {
  if (xs.length !== ys.length || xs.length < 3) return null;
  const rank = (values: number[]): number[] => {
    const order = values.map((v, i) => ({ v, i })).sort((p, q) => p.v - q.v || p.i - q.i);
    const out = new Array<number>(values.length);
    let i = 0;
    while (i < order.length) {
      let j = i;
      while (j + 1 < order.length && order[j + 1]!.v === order[i]!.v) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) out[order[k]!.i] = avg;
      i = j + 1;
    }
    return out;
  };
  const fit = pearson(rank(xs), rank(ys));
  return fit ? fit.r : null;
}

export function median(values: number[]): number {
  if (values.length === 0) throw new Error('median of an empty sample');
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Median absolute deviation from the median. */
export function mad(values: number[]): number {
  if (values.length === 0) return 0;
  const center = median(values);
  return median(values.map((v) => Math.abs(v - center)));
}

function dot(x: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < b.length; i++) s += x[i]! * b[i]!;
  return s;
}

/** Gaussian elimination on a p × (p+1) augmented matrix. Returns null if a pivot vanishes. */
function solveAugmented(A: number[][]): number[] | null {
  const p = A.length;
  for (let col = 0; col < p; col++) {
    let piv = col;
    for (let r = col + 1; r < p; r++) if (Math.abs(A[r]![col]!) > Math.abs(A[piv]![col]!)) piv = r;
    if (Math.abs(A[piv]![col]!) < 1e-12) return null;
    if (piv !== col) {
      const tmp = A[piv]!;
      A[piv] = A[col]!;
      A[col] = tmp;
    }
    const div = A[col]![col]!;
    for (let c = col; c <= p; c++) A[col]![c]! /= div;
    for (let r = 0; r < p; r++) {
      if (r === col) continue;
      const f = A[r]![col]!;
      for (let c = col; c <= p; c++) A[r]![c]! -= f * A[col]![c]!;
    }
  }
  return A.map((row) => row[p]!);
}

export function olsMulti(X: number[][], y: number[]): number[] | null {
  const n = X.length;
  if (n < 3 || y.length !== n) return null;
  const p = X[0]!.length;
  if (n < p + 1) return null;
  const A = Array.from({ length: p }, () => new Array<number>(p + 1).fill(0));
  for (let i = 0; i < n; i++) {
    const row = X[i]!;
    for (let c = 0; c < p; c++) {
      for (let r = 0; r < p; r++) A[r]![c]! += row[r]! * row[c]!;
      A[c]![p]! += row[c]! * y[i]!;
    }
  }
  return solveAugmented(A);
}

function wlsMulti(X: number[][], y: number[], w: number[]): number[] | null {
  const n = X.length;
  const p = X[0]!.length;
  const A = Array.from({ length: p }, () => new Array<number>(p + 1).fill(0));
  for (let i = 0; i < n; i++) {
    const row = X[i]!;
    const wi = w[i]!;
    for (let c = 0; c < p; c++) {
      for (let r = 0; r < p; r++) A[r]![c]! += wi * row[r]! * row[c]!;
      A[c]![p]! += wi * row[c]! * y[i]!;
    }
  }
  return solveAugmented(A);
}

/**
 * Huber IRLS. Starts at OLS. Scale is 1.4826 × MAD of residuals.
 * k = 1.345 is the usual efficiency constant. Returns null if OLS has no pivot.
 */
export function huberFit(X: number[][], y: number[], k = 1.345, iters = 30): number[] | null {
  let beta = olsMulti(X, y);
  if (!beta) return null;
  const p = beta.length;
  for (let t = 0; t < iters; t++) {
    const resid = y.map((yi, i) => yi - dot(X[i]!, beta!));
    const s = mad(resid) * 1.4826;
    if (!(s > 1e-9)) break;
    const thr = k * s;
    const w = resid.map((ri) => (Math.abs(ri) <= thr ? 1 : thr / Math.abs(ri)));
    const next = wlsMulti(X, y, w);
    if (!next) break;
    let shift = 0;
    for (let j = 0; j < p; j++) shift += Math.abs(next[j]! - beta[j]!);
    beta = next;
    if (shift < 1e-9) break;
  }
  return beta;
}

/** Mann–Whitney AUC. Ties count half. */
export function auc(scores: number[], labels: number[]): number | null {
  let n1 = 0;
  for (const y of labels) if (y) n1++;
  const n0 = labels.length - n1;
  if (n1 === 0 || n0 === 0) return null;
  const order = scores.map((s, i) => ({ s, y: labels[i]! })).sort((a, b) => a.s - b.s || a.y - b.y);
  let rankSum = 0;
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]!.s === order[i]!.s) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (order[k]!.y) rankSum += avg;
    i = j + 1;
  }
  return (rankSum - (n1 * (n1 + 1)) / 2) / (n1 * n0);
}

export function brier(probs: number[], labels: number[]): number {
  let s = 0;
  for (let i = 0; i < labels.length; i++) {
    const d = probs[i]! - labels[i]!;
    s += d * d;
  }
  return s / labels.length;
}

/**
 * L2-penalized logistic regression by IRLS. `pen[j]` is the ridge added to the
 * normal equations for coefficient j (use 0 on the intercept).
 */
export function logisticFit(X: number[][], y: number[], pen: number[], iters = 35): number[] | null {
  const n = X.length;
  if (n < 8 || y.length !== n) return null;
  const p = X[0]!.length;
  let beta = new Array<number>(p).fill(0);
  for (let it = 0; it < iters; it++) {
    const mu = X.map((row) => sigmoid(dot(row, beta)));
    const z = mu.map((m, i) => {
      const h = Math.min(1 - 1e-6, Math.max(1e-6, m));
      return Math.log(h / (1 - h)) + (y[i]! - h) / (h * (1 - h));
    });
    const w = mu.map((m) => {
      const h = Math.min(1 - 1e-6, Math.max(1e-6, m));
      return h * (1 - h);
    });
    const A = Array.from({ length: p }, () => new Array<number>(p + 1).fill(0));
    for (let i = 0; i < n; i++) {
      const row = X[i]!;
      for (let c = 0; c < p; c++) {
        for (let r = 0; r < p; r++) A[r]![c]! += w[i]! * row[r]! * row[c]!;
        A[c]![p]! += w[i]! * row[c]! * z[i]!;
      }
    }
    for (let c = 0; c < p; c++) A[c]![c]! += pen[c] ?? 0;
    const next = solveAugmented(A);
    if (!next) return beta;
    let shift = 0;
    for (let j = 0; j < p; j++) shift += Math.abs(next[j]! - beta[j]!);
    beta = next;
    if (shift < 1e-8) break;
  }
  return beta;
}

export function sigmoid(z: number): number {
  if (z > 30) return 1;
  if (z < -30) return 0;
  return 1 / (1 + Math.exp(-z));
}

export function pearson(xs: number[], ys: number[]): { r: number; slope: number } | null {
  const n = xs.length;
  if (n < 3 || ys.length !== n) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i]!;
    sy += ys[i]!;
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i]! - mx;
    const b = ys[i]! - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  if (dx === 0 || dy === 0) return null;
  return { r: num / Math.sqrt(dx * dy), slope: num / dx };
}
