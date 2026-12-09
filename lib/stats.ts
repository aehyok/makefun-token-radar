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
