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
