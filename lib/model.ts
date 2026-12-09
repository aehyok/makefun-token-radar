// Implied value for protocols that record no token.
//
//   value = TVL × shrunk category mcap/TVL × growth × durability × breadth
//
// The multiple is calibrated on this snapshot: protocols with a market cap,
// excluding CEX and wrapper categories, winsorized, then summarized with
// trimmed quartiles. A thin category is shrunk toward the all-category
// quartile. Nothing in the rank is a list of protocol names.

import { buildFarm } from './farm.ts';
import { median, ols, pearson, quantile, robustQuartiles, round6, spearman } from './stats.ts';
import type { FarmPart, Protocol, Snapshot } from './types.ts';

export const MODEL_VERSION = 'unissued-3';

/** How many hypothetical comps sit at the global quartile when a category is thin. */
export const PRIOR_K = 10;
/** Breadth residuals are shrunk harder: the comp cross-section slope on chain count is about zero. */
export const BREADTH_PRIOR = 12;
export const BREADTH_MIN = 0.95;
export const BREADTH_MAX = 1.05;

export const GROWTH_LO = -30;
export const GROWTH_HI = 40;
export const GROWTH_AMP = 0.125;
export const GROWTH_DIV = 20;

export const MATURITY_FLOOR = 0.94;
export const MATURITY_SPAN = 0.12;
export const MATURITY_TAU = 450;

/**
 * Live tokens with more TVL trade at a lower mcap/TVL. The slope is fitted on
 * the comps; the factor applied to a row is (TVL / median comp TVL) ^ slope,
 * then clamped so one giant book cannot be marked at a few cents on the dollar.
 */
export const SIZE_MIN = 0.8;
export const SIZE_MAX = 1.2;

/** Wrapper and venue categories. Their mcap/TVL is a different object from an operating protocol's token. */
export const WRAPPER_CATEGORIES = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'] as const;

const WRAPPERS = new Set<string>(WRAPPER_CATEGORIES);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAP_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

const DAY_MS = 86_400_000;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

/** The watchlist's product filter, applied to fields the snapshot actually carries. */
export function isWrappedProduct(p: Protocol): boolean {
  if (p.category !== null && WRAPPERS.has(p.category)) return true;
  if (VERSIONED.test(p.name)) return true;
  if (WRAP_WORD.test(p.name)) return true;
  if (EXCHANGE.test(p.name)) return true;
  return false;
}

export function isEligible(p: Protocol, watchlist: ReadonlySet<string>): boolean {
  if (watchlist.has(p.slug)) return true;
  return isPreToken(p) && !isWrappedProduct(p);
}

export interface QuartileSet {
  n: number;
  used: number;
  p25: number;
  p50: number;
  p75: number;
}

export interface CategoryFit {
  n: number;
  used: number;
  weight: number;
  raw: { p25: number; p50: number; p75: number } | null;
  shrunk: { p25: number; p50: number; p75: number };
}

export interface BreadthBucket {
  id: string;
  n: number;
  residual_median: number | null;
  factor: number;
}

export interface CompRecord {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  multiple: number;
  winsorized: number;
}

export interface LiveRecord {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  multiple: number;
  in_model: boolean;
  exclude_reason: string | null;
}

export interface NearestComp {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
  same_category: boolean;
}

export interface FactorSet {
  multiple: number;
  multiple_low: number;
  multiple_high: number;
  multiple_raw: number | null;
  multiple_global: number;
  global_p25: number;
  global_p75: number;
  weight: number;
  comp_n: number;
  growth_raw: number | null;
  growth_used: number | null;
  growth_factor: number;
  maturity_factor: number;
  breadth_bucket: string;
  breadth_factor: number;
  chain_count: number;
  size_factor: number;
  size_raw: number;
}

export interface BoardRow {
  rank: number;
  tvl_rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  watchlist: boolean;
  token_status: 'pre-token';
  age_days: number;
  age_imputed: boolean;
  implied_value_usd: number;
  formula_usd: number;
  low_usd: number;
  high_usd: number;
  floor_usd: number;
  ceiling_usd: number;
  clamp: 'floor' | 'ceiling' | null;
  verdict: 'FARM' | 'WATCH' | 'SKIP';
  verdict_why: string;
  model: FactorSet;
  nearest: NearestComp[];
  farm: FarmPart[];
  farm_steps: string[];
}

export interface ModelMeta {
  version: string;
  prior_k: number;
  breadth_prior: number;
  breadth_clamp: [number, number];
  winsor: { p10: number; p90: number };
  excluded_categories: string[];
  global: QuartileSet;
  growth: {
    lo: number;
    hi: number;
    amp: number;
    div: number;
    pearson: number | null;
    slope_per_point: number | null;
  };
  maturity: {
    floor: number;
    span: number;
    tau_days: number;
    unknown_days: number;
    pearson: number | null;
    slope_per_year: number | null;
  };
  breadth: {
    pearson: number | null;
    slope_per_chain: number | null;
    buckets: BreadthBucket[];
  };
  categories: Record<string, CategoryFit>;
  comps: CompRecord[];
  token_no_mcap: number;
  size: {
    slope: number;
    ref_tvl: number;
    min: number;
    max: number;
    spearman: number | null;
  };
  validation: {
    n: number;
    spearman: number | null;
    spearman_tvl: number | null;
    mdape: number | null;
    mdape_baseline: number | null;
    median_factor: number | null;
    band_coverage: number | null;
  };
  bounds: {
    growth: [number, number];
    maturity: [number, number];
    breadth: [number, number];
    size: [number, number];
  };
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  watchlist_size: number;
  protocol_count: number;
  model: ModelMeta;
  rows: BoardRow[];
  live: LiveRecord[];
}

export function breadthBucket(n: number): string {
  if (n <= 1) return '1';
  if (n <= 3) return '2-3';
  if (n <= 8) return '4-8';
  return '9+';
}

export function growthFactor(change: number | null): { raw: number | null; used: number | null; factor: number } {
  if (change === null || !Number.isFinite(change)) return { raw: null, used: null, factor: 1 };
  const used = Math.min(GROWTH_HI, Math.max(GROWTH_LO, change));
  const factor = round6(1 + GROWTH_AMP * Math.tanh(used / GROWTH_DIV));
  return { raw: change, used, factor };
}

export function maturityFactor(days: number): number {
  const d = Math.max(0, days);
  return round6(MATURITY_FLOOR + MATURITY_SPAN * (1 - Math.exp(-d / MATURITY_TAU)));
}

export function growthBounds(): [number, number] {
  return [growthFactor(GROWTH_LO).factor, growthFactor(GROWTH_HI).factor];
}

export function maturityBounds(): [number, number] {
  return [maturityFactor(0), round6(MATURITY_FLOOR + MATURITY_SPAN)];
}

/** (tvl / ref) ^ slope, clamped. Raw is the unclamped power. */
export function sizeFactor(tvl: number, ref: number, slope: number): { raw: number; factor: number } {
  const base = Math.max(1, tvl);
  const pivot = Math.max(1, ref);
  const raw = Math.exp(slope * Math.log(base / pivot));
  const factor = Math.min(SIZE_MAX, Math.max(SIZE_MIN, raw));
  return { raw: round6(raw), factor: round6(factor) };
}

function dollars(tvl: number, multiple: number, size: number, growth: number, maturity: number, breadth: number): number {
  const v = Math.round(tvl * multiple * size * growth * maturity * breadth);
  if (!Number.isSafeInteger(v) || v > 100_000_000_000_000) {
    throw new Error(`implied value out of range for tvl ${tvl}`);
  }
  return Math.max(1, v);
}

export interface Call {
  call: 'FARM' | 'WATCH' | 'SKIP';
  why: string;
}

/** A probe call from the row's own age, 7-day change, TVL and comp count. No name is special. */
export function farmCall(ageDays: number, imputed: boolean, change: number | null, tvl: number, compN: number): Call {
  const why: string[] = [];
  const falling = change !== null && change <= -15;
  const young = imputed || ageDays < 90;
  const thin = tvl < 10_000_000;
  if (imputed) why.push('DefiLlama reports no listed_at, so age is estimated');
  else if (ageDays < 90) why.push(`listed ${ageDays} days`);
  if (falling) why.push(`7-day TVL ${change}%`);
  if (thin) why.push('TVL under $10M');
  if (young || falling || thin) return { call: 'SKIP', why: why.join('; ') };
  const seasoned = ageDays >= 365;
  const steady = change === null || change > -10;
  const backed = compN >= 1;
  if (seasoned && steady && backed) {
    const bits = [`listed ${ageDays} days`, `${compN} category comp${compN === 1 ? '' : 's'}`];
    if (change !== null) bits.push(`7-day ${change}%`);
    return { call: 'FARM', why: bits.join('; ') };
  }
  if (!seasoned) why.push(`listed ${ageDays} days, under a year`);
  if (!steady && change !== null) why.push(`7-day ${change}%`);
  if (!backed) why.push('no live comp in the category; the multiple is the global one');
  return { call: 'WATCH', why: why.join('; ') || 'mixed signals, so the probe waits' };
}

function blend(n: number, raw: number | null, global: number): { weight: number; value: number } {
  if (n <= 0 || raw === null || !Number.isFinite(raw)) return { weight: 0, value: round6(global) };
  const weight = round6(n / (n + PRIOR_K));
  return { weight, value: round6(weight * raw + (1 - weight) * global) };
}

function bySlug<T extends { slug: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((r) => [r.slug, r]));
}

interface Scored {
  protocol: Protocol;
  age: number | null;
  ageUsed: number;
  imputed: boolean;
  factors: FactorSet;
  formula: number;
  rankBase: number;
  low: number;
  high: number;
  floor: number;
  ceiling: number;
  clamp: 'floor' | 'ceiling' | null;
  nearest: NearestComp[];
}

interface LoRow {
  category: string;
  tvl: number;
  mcap: number;
  raw: number;
}

/**
 * Each live token is predicted from the other live tokens only: refit the
 * winsor fences, the trimmed quartiles, the category shrinkage and the size
 * slope with that token removed. Predicted cap = TVL × shrunk median × size factor.
 */
function leaveOneOut(rows: LoRow[]): ModelMeta['validation'] {
  const preds: number[] = [];
  const bases: number[] = [];
  const actuals: number[] = [];
  const tvls: number[] = [];
  const apes: number[] = [];
  const baseApes: number[] = [];
  const factors: number[] = [];
  let inside = 0;
  for (let i = 0; i < rows.length; i++) {
    const held = rows[i]!;
    const rest = rows.filter((_, j) => j !== i);
    const sorted = rest.map((r) => r.raw).sort((a, b) => a - b);
    const lo = quantile(sorted, 0.1);
    const hi = quantile(sorted, 0.9);
    const win = (x: number): number => Math.min(hi, Math.max(lo, x));
    const wins = rest.map((r) => win(r.raw));
    const gq = robustQuartiles(wins);
    const catVals = rest.filter((r) => r.category === held.category).map((r) => win(r.raw));
    let p25 = gq.p25;
    let p50 = gq.p50;
    let p75 = gq.p75;
    if (catVals.length > 0) {
      const q = robustQuartiles(catVals);
      const w = catVals.length / (catVals.length + PRIOR_K);
      p25 = w * q.p25 + (1 - w) * gq.p25;
      p50 = w * q.p50 + (1 - w) * gq.p50;
      p75 = w * q.p75 + (1 - w) * gq.p75;
    }
    const fit = ols(rest.map((r) => Math.log(r.tvl)), wins.map((v) => Math.log(Math.max(v, 1e-9))));
    const ref = median(rest.map((r) => r.tvl));
    const size = fit ? sizeFactor(held.tvl, ref, fit.b).factor : 1;
    const pred = held.tvl * p50 * size;
    const base = held.tvl * gq.p50;
    const low = held.tvl * p25 * size;
    const high = held.tvl * p75 * size;
    preds.push(pred);
    bases.push(base);
    actuals.push(held.mcap);
    tvls.push(held.tvl);
    apes.push(Math.abs(pred - held.mcap) / held.mcap);
    baseApes.push(Math.abs(base - held.mcap) / held.mcap);
    factors.push(Math.max(pred / held.mcap, held.mcap / pred));
    if (held.mcap >= Math.min(low, high) && held.mcap <= Math.max(low, high)) inside++;
  }
  const n = rows.length;
  const rho = spearman(preds, actuals);
  const rhoTvl = spearman(tvls, actuals);
  return {
    n,
    spearman: rho === null ? null : round6(rho),
    spearman_tvl: rhoTvl === null ? null : round6(rhoTvl),
    mdape: round6(median(apes) * 100),
    mdape_baseline: round6(median(baseApes) * 100),
    median_factor: round6(median(factors)),
    band_coverage: round6(inside / n),
  };
}

function nearestComps(p: Protocol, comps: CompRecord[]): NearestComp[] {
  const same = comps.filter((c) => c.category === p.category);
  const dist = (c: CompRecord): number => Math.abs(Math.log(c.tvl_usd) - Math.log(Math.max(1, p.tvl_usd)));
  const order = (a: CompRecord, b: CompRecord): number => dist(a) - dist(b) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
  const sameSorted = same.slice().sort(order);
  const rest = comps.filter((c) => c.category !== p.category).sort(order);
  const picked = sameSorted.length >= 4 ? sameSorted.slice(0, 4) : [...sameSorted, ...rest].slice(0, 4);
  return picked.map((c) => ({
    slug: c.slug,
    name: c.name,
    category: c.category,
    tvl_usd: c.tvl_usd,
    mcap_usd: c.mcap_usd,
    multiple: round6(c.multiple),
    same_category: c.category === p.category,
  }));
}

function fitModel(snapshot: Snapshot, eligible: Protocol[]): { meta: ModelMeta; score: (p: Protocol) => Omit<Scored, 'protocol'> } {
  const liveAll = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const compsIn = liveAll.filter((p) => p.category === null || !WRAPPERS.has(p.category));
  const ratios = compsIn.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b);
  if (ratios.length < 8) throw new SnapshotError(`only ${ratios.length} comps; the multiple needs a real cross-section`);
  // p10/p90, not p05/p95. One prediction-market print is about 400× TVL; the 95th
  // percentile still sits near 7.6× and, with a single comp, that cap becomes the
  // category median before shrinkage. The 90th percentile (about 3×) is the tighter
  // fence. Trimming still drops the outer 10%, so the global quartiles are the
  // central mass either way.
  const p10 = quantile(ratios, 0.1);
  const p90 = quantile(ratios, 0.9);
  const winsor = (x: number): number => Math.min(p90, Math.max(p10, x));

  const compRecords: CompRecord[] = compsIn
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      multiple: p.mcap_usd! / p.tvl_usd,
      winsorized: winsor(p.mcap_usd! / p.tvl_usd),
    }))
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

  const globalQ = robustQuartiles(compRecords.map((c) => c.winsorized));
  const global: QuartileSet = {
    n: globalQ.n,
    used: globalQ.used,
    p25: round6(globalQ.p25),
    p50: round6(globalQ.p50),
    p75: round6(globalQ.p75),
  };

  const byCat = new Map<string, number[]>();
  for (const c of compRecords) {
    const key = c.category ?? 'Uncategorized';
    const list = byCat.get(key);
    if (list) list.push(c.winsorized);
    else byCat.set(key, [c.winsorized]);
  }

  const categories: Record<string, CategoryFit> = {};
  const catMedian = new Map<string, number>();
  for (const [cat, values] of [...byCat.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const q = robustQuartiles(values);
    const weight = round6(values.length / (values.length + PRIOR_K));
    const shrunk = {
      p25: blend(values.length, q.p25, global.p25).value,
      p50: blend(values.length, q.p50, global.p50).value,
      p75: blend(values.length, q.p75, global.p75).value,
    };
    categories[cat] = {
      n: values.length,
      used: q.used,
      weight,
      raw: { p25: round6(q.p25), p50: round6(q.p50), p75: round6(q.p75) },
      shrunk,
    };
    catMedian.set(cat, q.p50);
  }

  const residuals = new Map<string, number[]>();
  for (const c of compRecords) {
    const med = catMedian.get(c.category ?? 'Uncategorized');
    if (med === undefined || med <= 0) continue;
    const bucket = breadthBucket(c.chains.length);
    const list = residuals.get(bucket);
    const r = c.winsorized / med;
    if (list) list.push(r);
    else residuals.set(bucket, [r]);
  }
  const bucketIds = ['1', '2-3', '4-8', '9+'];
  const breadthFactors = new Map<string, number>();
  const buckets: BreadthBucket[] = bucketIds.map((id) => {
    const sample = (residuals.get(id) ?? []).slice().sort((a, b) => a - b);
    if (sample.length === 0) {
      breadthFactors.set(id, 1);
      return { id, n: 0, residual_median: null, factor: 1 };
    }
    const med = quantile(sample, 0.5);
    const w = sample.length / (sample.length + BREADTH_PRIOR);
    const shrunk = w * med + (1 - w) * 1;
    const factor = round6(Math.min(BREADTH_MAX, Math.max(BREADTH_MIN, shrunk)));
    breadthFactors.set(id, factor);
    return { id, n: sample.length, residual_median: round6(med), factor };
  });

  const gXs: number[] = [];
  const gYs: number[] = [];
  const aXs: number[] = [];
  const aYs: number[] = [];
  const cXs: number[] = [];
  const cYs: number[] = [];
  for (const c of compRecords) {
    const y = Math.log(Math.max(c.winsorized, 1e-9));
    cXs.push(c.chains.length);
    cYs.push(y);
    if (c.change_7d !== null) {
      gXs.push(Math.min(GROWTH_HI, Math.max(GROWTH_LO, c.change_7d)));
      gYs.push(y);
    }
    const age = ageDays(snapshot.as_of, c.listed_at);
    if (age !== null) {
      aXs.push(age);
      aYs.push(y);
    }
  }
  const gFit = pearson(gXs, gYs);
  const aFit = pearson(aXs, aYs);
  const cFit = pearson(cXs, cYs);

  const knownAges = eligible
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((d): d is number => d !== null)
    .sort((a, b) => a - b);
  const unknownDays = knownAges.length > 0 ? Math.round(quantile(knownAges, 0.5)) : 365;

  const sizeOls = ols(
    compRecords.map((c) => Math.log(c.tvl_usd)),
    compRecords.map((c) => Math.log(Math.max(c.winsorized, 1e-9))),
  );
  if (sizeOls === null) throw new SnapshotError('the size slope needs a real cross-section');
  const refTvl = median(compRecords.map((c) => c.tvl_usd));
  const sizeSpearman = spearman(
    compRecords.map((c) => Math.log(c.tvl_usd)),
    compRecords.map((c) => Math.log(Math.max(c.winsorized, 1e-9))),
  );
  const validation = leaveOneOut(compRecords.map((c) => ({
    category: c.category ?? 'Uncategorized',
    tvl: c.tvl_usd,
    mcap: c.mcap_usd,
    raw: c.multiple,
  })));
  const [gMin, gMax] = growthBounds();
  const [mMin, mMax] = maturityBounds();

  const meta: ModelMeta = {
    version: MODEL_VERSION,
    prior_k: PRIOR_K,
    breadth_prior: BREADTH_PRIOR,
    breadth_clamp: [BREADTH_MIN, BREADTH_MAX],
    winsor: { p10: round6(p10), p90: round6(p90) },
    excluded_categories: [...WRAPPER_CATEGORIES],
    global,
    growth: {
      lo: GROWTH_LO,
      hi: GROWTH_HI,
      amp: GROWTH_AMP,
      div: GROWTH_DIV,
      pearson: gFit ? round6(gFit.r) : null,
      slope_per_point: gFit ? round6(gFit.slope) : null,
    },
    maturity: {
      floor: MATURITY_FLOOR,
      span: MATURITY_SPAN,
      tau_days: MATURITY_TAU,
      unknown_days: unknownDays,
      pearson: aFit ? round6(aFit.r) : null,
      slope_per_year: aFit ? round6(aFit.slope * 365) : null,
    },
    breadth: {
      pearson: cFit ? round6(cFit.r) : null,
      slope_per_chain: cFit ? round6(cFit.slope) : null,
      buckets,
    },
    categories,
    comps: compRecords,
    token_no_mcap: snapshot.protocols.filter((p) => (p.gecko_id !== null || p.symbol !== null) && (p.mcap_usd === null || p.mcap_usd <= 0)).length,
    size: {
      slope: round6(sizeOls.b),
      ref_tvl: Math.round(refTvl),
      min: SIZE_MIN,
      max: SIZE_MAX,
      spearman: sizeSpearman === null ? null : round6(sizeSpearman),
    },
    validation,
    bounds: {
      growth: [gMin, gMax],
      maturity: [mMin, mMax],
      breadth: [BREADTH_MIN, BREADTH_MAX],
      size: [SIZE_MIN, SIZE_MAX],
    },
  };

  const score = (p: Protocol): Omit<Scored, 'protocol'> => {
    const cat = p.category ?? 'Uncategorized';
    const fit = categories[cat];
    const weight = fit ? fit.weight : 0;
    const compN = fit ? fit.n : 0;
    const multiple = fit ? fit.shrunk.p50 : global.p50;
    const multipleLow = fit ? fit.shrunk.p25 : global.p25;
    const multipleHigh = fit ? fit.shrunk.p75 : global.p75;
    const g = growthFactor(p.change_7d);
    const age = ageDays(snapshot.as_of, p.listed_at);
    const imputed = age === null;
    const ageUsed = age ?? unknownDays;
    const mat = maturityFactor(ageUsed);
    const bucket = breadthBucket(p.chains.length);
    const breadth = breadthFactors.get(bucket) ?? 1;
    const sized = sizeFactor(p.tvl_usd, refTvl, sizeOls.b);
    const factors: FactorSet = {
      multiple,
      multiple_low: multipleLow,
      multiple_high: multipleHigh,
      multiple_raw: fit?.raw ? fit.raw.p50 : null,
      multiple_global: global.p50,
      global_p25: global.p25,
      global_p75: global.p75,
      weight,
      comp_n: compN,
      growth_raw: g.raw,
      growth_used: g.used,
      growth_factor: g.factor,
      maturity_factor: mat,
      breadth_bucket: bucket,
      breadth_factor: breadth,
      chain_count: p.chains.length,
      size_factor: sized.factor,
      size_raw: sized.raw,
    };
    const formula = dollars(p.tvl_usd, multiple, sized.factor, g.factor, mat, breadth);
    const low = dollars(p.tvl_usd, multipleLow, sized.factor, g.factor, mat, breadth);
    const high = dollars(p.tvl_usd, multipleHigh, sized.factor, g.factor, mat, breadth);
    const floor = dollars(p.tvl_usd, global.p25, SIZE_MIN, gMin, mMin, BREADTH_MIN);
    const ceiling = dollars(p.tvl_usd, global.p75, SIZE_MAX, gMax, mMax, BREADTH_MAX);
    let clamp: 'floor' | 'ceiling' | null = null;
    let rankBase = formula;
    if (rankBase < floor) {
      rankBase = floor;
      clamp = 'floor';
    } else if (rankBase > ceiling) {
      rankBase = ceiling;
      clamp = 'ceiling';
    }
    return {
      age,
      ageUsed,
      imputed,
      factors,
      formula,
      rankBase,
      low: Math.min(low, rankBase),
      high: Math.max(high, rankBase),
      floor,
      ceiling,
      clamp,
      nearest: nearestComps(p, compRecords),
    };
  };

  return { meta, score };
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const watch = new Set(snapshot.watchlist);
  const eligible = snapshot.protocols.filter((p) => isEligible(p, watch));
  const { meta, score } = fitModel(snapshot, eligible);

  const tvlOrder = eligible
    .slice()
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const tvlRank = new Map<string, number>();
  tvlOrder.forEach((p, i) => tvlRank.set(p.slug, i + 1));

  const scored: Scored[] = eligible.map((protocol) => ({ protocol, ...score(protocol) }));
  scored.sort((a, b) => b.rankBase - a.rankBase || b.formula - a.formula || b.protocol.tvl_usd - a.protocol.tvl_usd || (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0));

  let prev = Number.POSITIVE_INFINITY;
  const board: BoardRow[] = scored.map((s, i) => {
    let implied = s.rankBase;
    if (implied >= prev) implied = prev - 1;
    if (implied < 1) throw new Error(`tie-break exhausted the dollar range at ${s.protocol.slug}`);
    prev = implied;
    const call = farmCall(s.ageUsed, s.imputed, s.protocol.change_7d, s.protocol.tvl_usd, s.factors.comp_n);
    const farm = buildFarm(s.protocol, s.age, snapshot.as_of);
    const row: BoardRow = {
      rank: i + 1,
      tvl_rank: tvlRank.get(s.protocol.slug) ?? i + 1,
      slug: s.protocol.slug,
      name: s.protocol.name,
      category: s.protocol.category,
      chains: s.protocol.chains,
      tvl_usd: s.protocol.tvl_usd,
      change_7d: s.protocol.change_7d,
      mcap_usd: s.protocol.mcap_usd,
      listed_at: s.protocol.listed_at,
      gecko_id: s.protocol.gecko_id,
      symbol: s.protocol.symbol,
      watchlist: watch.has(s.protocol.slug),
      token_status: 'pre-token',
      age_days: s.ageUsed,
      age_imputed: s.imputed,
      implied_value_usd: implied,
      formula_usd: s.formula,
      low_usd: s.low,
      high_usd: s.high,
      floor_usd: s.floor,
      ceiling_usd: s.ceiling,
      clamp: s.clamp,
      verdict: call.call,
      verdict_why: call.why,
      model: s.factors,
      nearest: s.nearest,
      farm: farm.parts,
      farm_steps: farm.steps,
    };
    return row;
  });

  const live: LiveRecord[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => {
      const wrapped = p.category !== null && WRAPPERS.has(p.category);
      const reason = p.category === 'CEX' ? 'CEX' : wrapped ? 'wrapper category' : null;
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd!,
        change_7d: p.change_7d,
        multiple: round6(p.mcap_usd! / p.tvl_usd),
        in_model: reason === null,
        exclude_reason: reason,
      };
    })
    .sort((a, b) => b.mcap_usd - a.mcap_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    protocol_count: snapshot.protocols.length,
    model: meta,
    rows: board,
    live,
  };
  return { board, radar };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const slugs = new Set<string>();
  const known = bySlug(snapshot.protocols);
  const watch = new Set(snapshot.watchlist);
  for (const slug of snapshot.watchlist) {
    if (!board.some((r) => r.slug === slug)) return `missing watchlist slug ${slug}`;
  }
  for (const p of snapshot.protocols) {
    if (isEligible(p, watch) && !board.some((r) => r.slug === p.slug)) return `missing eligible slug ${p.slug}`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i}`;
    if (board[i]!.implied_value_usd === board[i - 1]!.implied_value_usd) return `rows ${i} and ${i + 1} share an implied value`;
  }
  for (const r of board) {
    if (slugs.has(r.slug)) return `duplicate slug ${r.slug}`;
    slugs.add(r.slug);
    if (!known.has(r.slug)) return `unknown slug ${r.slug}`;
    if (r.name !== known.get(r.slug)!.name) return `name mismatch ${r.slug}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} implied ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} steps`;
    for (const step of r.farm_steps) {
      const n = step.trim().length;
      if (n < 20 || n > 600) return `${r.slug} step length ${n}`;
      if (/has no token/i.test(step)) return `${r.slug} says a protocol has no token`;
    }
    const again = Math.max(1, Math.round(r.tvl_usd * r.model.multiple * r.model.size_factor * r.model.growth_factor * r.model.maturity_factor * r.model.breadth_factor));
    if (again !== r.formula_usd) return `${r.slug} formula ${r.formula_usd} != recomputed ${again}`;
    if (r.low_usd > r.high_usd) return `${r.slug} low above high`;
    if (r.clamp === null && (r.low_usd > r.formula_usd || r.formula_usd > r.high_usd)) return `${r.slug} range does not contain the base`;
    if (r.formula_usd < r.floor_usd && r.clamp !== 'floor') return `${r.slug} sits under the floor without a clamp`;
    if (r.formula_usd > r.ceiling_usd && r.clamp !== 'ceiling') return `${r.slug} sits over the ceiling without a clamp`;
  }
  return null;
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || p.slug.length === 0 || typeof p.name !== 'string' || p.name.length === 0) {
      throw new SnapshotError(`protocol ${i} lacks a slug or a name`);
    }
    if (typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) throw new SnapshotError(`protocol ${i} lacks a TVL`);
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
