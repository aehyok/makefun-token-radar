// Implied value for protocols that record no token.
//
//   log(value) = a + b·log(TVL) + shrunk sector offset
//
// Huber fit on live caps, excluding wrapper and CEX categories. Sector offsets
// are mean log-residuals shrunk toward 0 with prior k = 12. Growth, age and
// chain-count were tested on the same two holdouts and kept only when both
// improved; on this snapshot they do not, so those multipliers are 1.
// Peer record is a separate 0–1 score. It is not multiplied into the value.

import { buildFarm } from './farm.ts';
import { fitPeer } from './peer.ts';
import { huberFit, quantile, round6, spearman } from './stats.ts';
import type { FarmPart, Protocol, Snapshot } from './types.ts';

export const MODEL_VERSION = 'curve-1';
export const SECTOR_PRIOR = 12;

export const WRAPPER_CATEGORIES = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'] as const;

const WRAPPERS = new Set<string>(WRAPPER_CATEGORIES);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAP_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const DAY_MS = 86_400_000;
const SECTORS = ['credit', 'markets', 'yield', 'asset', 'other'] as const;
type Sector = (typeof SECTORS)[number];

const SECTOR_OF: Record<string, Sector> = {
  Lending: 'credit',
  CDP: 'credit',
  RWA: 'credit',
  'Uncollateralized Lending': 'credit',
  Dexs: 'markets',
  Derivatives: 'markets',
  Options: 'markets',
  'Basis Trading': 'markets',
  'Prediction Market': 'markets',
  'NFT Marketplace': 'markets',
  Yield: 'yield',
  'Yield Aggregator': 'yield',
  'Leveraged Farming': 'yield',
  Farm: 'yield',
  'Liquidity Manager': 'yield',
  Indexes: 'asset',
  'Dual-Token Stablecoin': 'asset',
  'Staking Pool': 'asset',
  Restaking: 'asset',
  'Token Locker': 'asset',
};

const SECTOR_LABEL: Record<Sector, string> = {
  credit: 'Credit',
  markets: 'Markets',
  yield: 'Yield',
  asset: 'Asset books',
  other: 'Other',
};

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

export function sectorOf(category: string | null): Sector {
  if (category === null) return 'other';
  return SECTOR_OF[category] ?? 'other';
}

export function isPreToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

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

type Extra = 'none' | 'growth' | 'age' | 'chains';

interface Comp {
  slug: string;
  name: string;
  cat: string;
  tvl: number;
  mcap: number;
  logt: number;
  logm: number;
  g: number | null;
  age: number | null;
  chains: number;
}

interface CurveFit {
  a: number;
  b: number;
  d: number;
  eff: Record<Sector, number>;
}

export interface SectorRow {
  id: Sector;
  label: string;
  n: number;
  mean_log: number | null;
  shrunk_log: number;
  factor: number;
}

export interface Holdout {
  n: number;
  loo_spearman: number;
  loo_spearman_tvl: number;
  loo_lift: number;
  loo_mdape: number;
  loo_mdape_baseline: number;
  split_spearman: number;
  split_spearman_tvl: number;
  split_lift: number;
  split_mdape: number;
}

export interface ExtraTest {
  loo_spearman: number;
  split_spearman: number;
  loo_lift_vs_curve: number;
  split_lift_vs_curve: number;
  kept: boolean;
}

export interface Band {
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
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

export interface CurveInputs {
  a: number;
  b: number;
  sector_log: number;
  p10: number;
  p25: number;
  p75: number;
  p90: number;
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
  listed_at: string | null;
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
  sector: Sector;
  sector_log: number;
  sector_factor: number;
  peer_rate: number;
  category_n: number;
  category_token: number;
  category_share: number;
  verdict: 'FARM' | 'WATCH' | 'SKIP';
  verdict_why: string;
  line: string;
  probe_usd: number;
  fee_usd: number;
  gas_usd: number;
  slip_usd: number;
  setup_min: number;
  exit_min: number;
  hold_days: number;
  net_probe_usd: number;
  probe_bps: number;
  rank_p10: number;
  rank_p90: number;
  curve: CurveInputs;
  nearest: NearestComp[];
  farm: FarmPart[];
  farm_steps: string[];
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

export interface ModelMeta {
  version: string;
  estimator: 'huber';
  prior_k: number;
  fit: { a: number; b: number; n: number };
  sectors: SectorRow[];
  residual: Band;
  sanity: { multiple_p05: number; multiple_p95: number; clamped: number };
  validation: Holdout;
  extras: { growth: ExtraTest; age: ExtraTest; breadth: ExtraTest };
  peer: {
    auc: number;
    brier: number;
    auc_repeat: number;
    brier_repeat: number;
    n: number;
    positives: number;
    base_rate: number;
    folds: number;
    min_category: number;
  };
  excluded_categories: string[];
  counts: {
    protocols: number;
    ranked: number;
    watchlist: number;
    watchlist_hit: number;
    comps: number;
    live_mcap: number;
    token_recorded: number;
    pre_token: number;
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

function feat(row: Comp, extra: Extra): number {
  if (extra === 'growth') {
    if (row.g === null) return 0;
    return Math.tanh(Math.max(-40, Math.min(40, row.g)) / 20);
  }
  if (extra === 'age') return row.age === null ? 0 : Math.log1p(row.age);
  if (extra === 'chains') return Math.log(Math.max(1, row.chains));
  return 0;
}

function fitCurve(rows: Comp[], extra: Extra): CurveFit {
  const use = extra !== 'none';
  const X = rows.map((r) => (use ? [1, r.logt, feat(r, extra)] : [1, r.logt]));
  const y = rows.map((r) => r.logm);
  const beta = huberFit(X, y);
  if (!beta) throw new SnapshotError('the size curve needs a real cross-section');
  const a = beta[0]!;
  const b = beta[1]!;
  const d = use ? beta[2]! : 0;
  const groups: Record<Sector, number[]> = { credit: [], markets: [], yield: [], asset: [], other: [] };
  for (const r of rows) {
    const fitted = a + b * r.logt + (use ? d * feat(r, extra) : 0);
    groups[sectorOf(r.cat)].push(r.logm - fitted);
  }
  const eff = {} as Record<Sector, number>;
  for (const s of SECTORS) {
    const arr = groups[s];
    if (arr.length === 0) {
      eff[s] = 0;
      continue;
    }
    const mean = arr.reduce((sum, v) => sum + v, 0) / arr.length;
    eff[s] = (arr.length / (arr.length + SECTOR_PRIOR)) * mean;
  }
  return { a, b, d, eff };
}

function predict(row: Comp, fit: CurveFit, extra: Extra): number {
  const extraTerm = extra === 'none' ? 0 : fit.d * feat(row, extra);
  return Math.exp(fit.a + fit.b * row.logt + extraTerm + (fit.eff[sectorOf(row.cat)] ?? 0));
}

function mdape(preds: number[], acts: number[]): number {
  const apes = preds.map((p, i) => Math.abs(p - acts[i]!) / acts[i]!);
  const s = apes.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const med = s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  return med * 100;
}

function holdout(rows: Comp[], extra: Extra): Holdout {
  const preds: number[] = [];
  const bases: number[] = [];
  const acts: number[] = [];
  const tvls: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const train = rows.filter((_, j) => j !== i);
    const fit = fitCurve(train, extra);
    const held = rows[i]!;
    preds.push(predict(held, fit, extra));
    const ratios = train.map((r) => r.mcap / r.tvl).sort((a, b) => a - b);
    bases.push(held.tvl * quantile(ratios, 0.5));
    acts.push(held.mcap);
    tvls.push(held.tvl);
  }
  const loo = spearman(preds, acts)!;
  const looTvl = spearman(tvls, acts)!;
  const ordered = rows.slice().sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const left = ordered.filter((_, i) => i % 2 === 0);
  const right = ordered.filter((_, i) => i % 2 === 1);
  const halves: { sp: number; tvl: number; md: number }[] = [];
  for (const [train, test] of [[left, right], [right, left]] as const) {
    const fit = fitCurve(train, extra);
    const hp = test.map((r) => predict(r, fit, extra));
    halves.push({
      sp: spearman(hp, test.map((r) => r.mcap))!,
      tvl: spearman(test.map((r) => r.tvl), test.map((r) => r.mcap))!,
      md: mdape(hp, test.map((r) => r.mcap)),
    });
  }
  const split = (halves[0]!.sp + halves[1]!.sp) / 2;
  const splitTvl = (halves[0]!.tvl + halves[1]!.tvl) / 2;
  return {
    n: rows.length,
    loo_spearman: round6(loo),
    loo_spearman_tvl: round6(looTvl),
    loo_lift: round6(loo - looTvl),
    loo_mdape: round6(mdape(preds, acts)),
    loo_mdape_baseline: round6(mdape(bases, acts)),
    split_spearman: round6(split),
    split_spearman_tvl: round6(splitTvl),
    split_lift: round6(split - splitTvl),
    split_mdape: round6((halves[0]!.md + halves[1]!.md) / 2),
  };
}

function sectorTable(rows: Comp[], fit: CurveFit): SectorRow[] {
  const groups: Record<Sector, number[]> = { credit: [], markets: [], yield: [], asset: [], other: [] };
  for (const r of rows) {
    groups[sectorOf(r.cat)].push(r.logm - (fit.a + fit.b * r.logt));
  }
  return SECTORS.map((id) => {
    const arr = groups[id];
    const mean = arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null;
    const shrunk = fit.eff[id];
    return {
      id,
      label: SECTOR_LABEL[id],
      n: arr.length,
      mean_log: mean === null ? null : round6(mean),
      shrunk_log: round6(shrunk),
      factor: round6(Math.exp(shrunk)),
    };
  });
}

function residualBand(rows: Comp[], fit: CurveFit): Band {
  const resid = rows
    .map((r) => r.logm - (fit.a + fit.b * r.logt + (fit.eff[sectorOf(r.cat)] ?? 0)))
    .sort((a, b) => a - b);
  return {
    p10: round6(quantile(resid, 0.1)),
    p25: round6(quantile(resid, 0.25)),
    p50: round6(quantile(resid, 0.5)),
    p75: round6(quantile(resid, 0.75)),
    p90: round6(quantile(resid, 0.9)),
  };
}

export interface Priced {
  formula: number;
  low: number;
  high: number;
  floor: number;
  ceiling: number;
  clamp: 'floor' | 'ceiling' | null;
}

/** The dollars the curve, the residual band and the comp-multiple envelope assign to one TVL. */
export function priceFromCurve(tvl: number, curve: CurveInputs, multipleP05: number, multipleP95: number): Priced {
  const logm = curve.a + curve.b * Math.log(tvl) + curve.sector_log;
  let formula = Math.round(Math.exp(logm));
  if (!Number.isSafeInteger(formula) || formula > 100_000_000_000_000) formula = 100_000_000_000_000;
  if (formula < 1) formula = 1;
  const lowRaw = Math.max(1, Math.round(Math.exp(logm + curve.p25)));
  const highRaw = Math.max(1, Math.round(Math.exp(logm + curve.p75)));
  let floor = Math.max(1, Math.round(tvl * multipleP05));
  let ceiling = Math.max(floor + 1, Math.round(tvl * multipleP95));
  if (ceiling > 100_000_000_000_000) ceiling = 100_000_000_000_000;
  let clamp: 'floor' | 'ceiling' | null = null;
  if (formula < floor) {
    formula = floor;
    clamp = 'floor';
  } else if (formula > ceiling) {
    formula = ceiling;
    clamp = 'ceiling';
  }
  const low = Math.min(formula, lowRaw);
  const high = Math.max(formula, highRaw);
  if (floor > formula) floor = formula;
  if (ceiling < formula) ceiling = formula;
  return { formula, low, high, floor, ceiling, clamp };
}

function nearestComps(p: Protocol, comps: Comp[]): NearestComp[] {
  const dist = (c: Comp): number => Math.abs(c.logt - Math.log(Math.max(1, p.tvl_usd)));
  const order = (a: Comp, b: Comp): number => dist(a) - dist(b) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
  const cat = p.category ?? 'Uncategorized';
  const same = comps.filter((c) => c.cat === cat).sort(order);
  const rest = comps.filter((c) => c.cat !== cat).sort(order);
  const picked = same.length >= 4 ? same.slice(0, 4) : [...same, ...rest].slice(0, 4);
  return picked.map((c) => ({
    slug: c.slug,
    name: c.name,
    category: c.cat,
    tvl_usd: c.tvl,
    mcap_usd: c.mcap,
    multiple: round6(c.mcap / c.tvl),
    same_category: c.cat === cat,
  }));
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ScoredProto {
  protocol: Protocol;
  sector: Sector;
  sectorLog: number;
  priced: Priced;
  age: number | null;
  ageUsed: number;
  imputed: boolean;
  peer: number;
  catN: number;
  catToken: number;
  catShare: number;
  nearest: NearestComp[];
}

function farmVerdict(input: {
  rank: number;
  n: number;
  peer: number;
  age: number;
  imputed: boolean;
  change: number | null;
  tvl: number;
  probe: number;
  fee: number;
}): { call: 'FARM' | 'WATCH' | 'SKIP'; why: string } {
  const young = input.imputed || input.age < 90;
  const falling = input.change !== null && input.change <= -15;
  const thin = input.tvl < 10_000_000;
  const feeRatio = input.probe > 0 ? input.fee / input.probe : 1;
  const costly = feeRatio > 0.45;
  const top = input.rank <= Math.max(12, Math.round(input.n * 0.2));
  const upper = input.rank <= Math.round(input.n * 0.45);
  const low = input.rank > Math.round(input.n * 0.7);
  const bits = [
    `value rank ${input.rank} of ${input.n}`,
    `peer record ${Math.round(input.peer * 100)}%`,
    `fees are ${(feeRatio * 100).toFixed(1)}% of the probe`,
  ];
  if (input.imputed) bits.push('listed_at missing');
  else if (young) bits.push(`listed ${input.age} days`);
  if (falling && input.change !== null) bits.push(`7-day ${input.change}%`);
  if (thin) bits.push('TVL under $10M');
  const why = bits.join('; ');
  if (young || falling || thin || (low && input.peer < 0.3) || (costly && !top)) return { call: 'SKIP', why };
  const seasoned = !input.imputed && input.age >= 365;
  if ((top && input.peer >= 0.42 && !costly) || (upper && input.peer >= 0.55 && !costly && seasoned)) {
    return { call: 'FARM', why };
  }
  return { call: 'WATCH', why };
}

function usdCompact(n: number): string {
  const v = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (v >= 1e9) return `${sign}$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `${sign}$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${sign}$${(v / 1e3).toFixed(1)}K`;
  if (v >= 10) return `${sign}$${Math.round(v)}`;
  return `${sign}$${v.toFixed(2)}`;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const watch = new Set(snapshot.watchlist);
  const comps: Comp[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    if (p.category !== null && WRAPPERS.has(p.category)) continue;
    comps.push({
      slug: p.slug,
      name: p.name,
      cat: p.category ?? 'Uncategorized',
      tvl: p.tvl_usd,
      mcap: p.mcap_usd,
      logt: Math.log(p.tvl_usd),
      logm: Math.log(p.mcap_usd),
      g: p.change_7d,
      age: ageDays(snapshot.as_of, p.listed_at),
      chains: Math.max(1, p.chains.length),
    });
  }
  if (comps.length < 30) throw new SnapshotError(`only ${comps.length} comps`);

  const baseHold = holdout(comps, 'none');
  const extraKinds: Extra[] = ['growth', 'age', 'chains'];
  const extraHolds: Record<string, Holdout> = {};
  for (const kind of extraKinds) extraHolds[kind] = holdout(comps, kind);
  const extraTest = (kind: Extra): ExtraTest => {
    const h = extraHolds[kind]!;
    const looLift = h.loo_spearman - baseHold.loo_spearman;
    const splitLift = h.split_spearman - baseHold.split_spearman;
    return {
      loo_spearman: h.loo_spearman,
      split_spearman: h.split_spearman,
      loo_lift_vs_curve: round6(looLift),
      split_lift_vs_curve: round6(splitLift),
      kept: looLift > 0.01 && splitLift > 0.01 && h.loo_lift > 0 && h.split_lift > 0,
    };
  };
  const extras = {
    growth: extraTest('growth'),
    age: extraTest('age'),
    breadth: extraTest('chains'),
  };
  // The published curve is size + sector. An extra enters only if both holdouts clear it.
  // On this snapshot none do; the branch is here so a later snapshot can keep one.
  let used: Extra = 'none';
  if (extras.growth.kept) used = 'growth';
  else if (extras.age.kept) used = 'age';
  else if (extras.breadth.kept) used = 'chains';
  if (used !== 'none') {
    throw new SnapshotError(`extra ${used} passed both holdouts; the pricing path only ships the size curve`);
  }

  const fit = fitCurve(comps, 'none');
  const band = residualBand(comps, fit);
  const sectors = sectorTable(comps, fit);
  const multiples = comps.map((c) => c.mcap / c.tvl).sort((a, b) => a - b);
  const multipleP05 = quantile(multiples, 0.05);
  const multipleP95 = quantile(multiples, 0.95);

  const peer = fitPeer(snapshot.protocols, snapshot.as_of);
  const eligible = snapshot.protocols.filter((p) => isEligible(p, watch));
  const knownAges = eligible.map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((d): d is number => d !== null).sort((a, b) => a - b);
  const unknownDays = knownAges.length ? Math.round(quantile(knownAges, 0.5)) : 365;

  const tvlOrder = eligible.slice().sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const tvlRank = new Map<string, number>();
  tvlOrder.forEach((p, i) => tvlRank.set(p.slug, i + 1));

  const q = { p10: band.p10, p25: band.p25, p75: band.p75, p90: band.p90 };
  const scored: ScoredProto[] = eligible.map((protocol) => {
    const sector = sectorOf(protocol.category);
    const sectorLog = fit.eff[sector] ?? 0;
    const curve: CurveInputs = { a: fit.a, b: fit.b, sector_log: sectorLog, ...q };
    const priced = priceFromCurve(protocol.tvl_usd, curve, multipleP05, multipleP95);
    const age = ageDays(snapshot.as_of, protocol.listed_at);
    const share = peer.categories.get(protocol.category ?? 'Uncategorized');
    return {
      protocol,
      sector,
      sectorLog,
      priced,
      age,
      ageUsed: age ?? unknownDays,
      imputed: age === null,
      peer: peer.rates.get(protocol.slug) ?? peer.base_rate,
      catN: share?.n ?? 0,
      catToken: share?.token ?? 0,
      catShare: share?.share ?? 0,
      nearest: nearestComps(protocol, comps),
    };
  });

  scored.sort((a, b) => b.priced.formula - a.priced.formula || b.protocol.tvl_usd - a.protocol.tvl_usd || (a.protocol.slug < b.protocol.slug ? -1 : 1));

  // Residual bootstrap of the comp curve. Ranks of the pre-token book under 24 resamples.
  const fitted = comps.map((r) => fit.a + fit.b * r.logt + (fit.eff[sectorOf(r.cat)] ?? 0));
  const resid = comps.map((r, i) => r.logm - fitted[i]!);
  const rng = mulberry32(20261114);
  const BOOT = 24;
  const rankSamples = new Map<string, number[]>();
  for (const s of scored) rankSamples.set(s.protocol.slug, []);
  for (let b = 0; b < BOOT; b++) {
    const pseudo = comps.map((r, i) => {
      const draw = resid[Math.floor(rng() * resid.length)]!;
      const logm = fitted[i]! + draw;
      return { ...r, logm, mcap: Math.exp(logm) };
    });
    let boot: CurveFit;
    try {
      boot = fitCurve(pseudo, 'none');
    } catch {
      continue;
    }
    const values = scored.map((s) => {
      const logm = boot.a + boot.b * Math.log(s.protocol.tvl_usd) + (boot.eff[s.sector] ?? 0);
      return Math.exp(logm);
    });
    const order = values.map((v, i) => ({ v, i })).sort((x, y) => y.v - x.v || (scored[x.i]!.protocol.slug < scored[y.i]!.protocol.slug ? -1 : 1));
    order.forEach((o, rank) => rankSamples.get(scored[o.i]!.protocol.slug)!.push(rank + 1));
  }

  let prev = Number.POSITIVE_INFINITY;
  let clamped = 0;
  const board: BoardRow[] = scored.map((s, i) => {
    const rank = i + 1;
    let implied = s.priced.formula;
    if (implied >= prev) implied = prev - 1;
    if (implied < 1) throw new SnapshotError(`tie-break exhausted the dollar range at ${s.protocol.slug}`);
    prev = implied;
    if (s.priced.clamp) clamped++;
    const farm = buildFarm(s.protocol, s.age, snapshot.as_of, implied);
    const call = farmVerdict({
      rank,
      n: scored.length,
      peer: s.peer,
      age: s.ageUsed,
      imputed: s.imputed,
      change: s.protocol.change_7d,
      tvl: s.protocol.tvl_usd,
      probe: farm.econ.probe_usd,
      fee: farm.econ.fee_usd,
    });
    const samples = (rankSamples.get(s.protocol.slug) ?? []).slice().sort((a, b) => a - b);
    const rankP10 = samples.length ? Math.round(quantile(samples, 0.1)) : rank;
    const rankP90 = samples.length ? Math.round(quantile(samples, 0.9)) : rank;
    const line = `${SECTOR_LABEL[s.sector]} · peer record ${Math.round(s.peer * 100)}% · ${call.call} · probe ${usdCompact(farm.econ.probe_usd)} / fees ${usdCompact(farm.econ.fee_usd)}`;
    const curve: CurveInputs = { a: fit.a, b: fit.b, sector_log: s.sectorLog, ...q };
    return {
      rank,
      tvl_rank: tvlRank.get(s.protocol.slug) ?? rank,
      slug: s.protocol.slug,
      name: s.protocol.name,
      category: s.protocol.category,
      chains: s.protocol.chains,
      tvl_usd: s.protocol.tvl_usd,
      change_7d: s.protocol.change_7d,
      listed_at: s.protocol.listed_at,
      watchlist: watch.has(s.protocol.slug),
      token_status: 'pre-token',
      age_days: s.ageUsed,
      age_imputed: s.imputed,
      implied_value_usd: implied,
      formula_usd: s.priced.formula,
      low_usd: s.priced.low,
      high_usd: s.priced.high,
      floor_usd: s.priced.floor,
      ceiling_usd: s.priced.ceiling,
      clamp: s.priced.clamp,
      sector: s.sector,
      sector_log: round6(s.sectorLog),
      sector_factor: round6(Math.exp(s.sectorLog)),
      peer_rate: s.peer,
      category_n: s.catN,
      category_token: s.catToken,
      category_share: s.catShare,
      verdict: call.call,
      verdict_why: call.why,
      line,
      probe_usd: farm.econ.probe_usd,
      fee_usd: farm.econ.fee_usd,
      gas_usd: farm.econ.gas_usd,
      slip_usd: farm.econ.slip_usd,
      setup_min: farm.econ.setup_min,
      exit_min: farm.econ.exit_min,
      hold_days: farm.econ.hold_days,
      net_probe_usd: farm.econ.net_probe_usd,
      probe_bps: farm.econ.probe_bps,
      rank_p10: Math.min(rankP10, rankP90),
      rank_p90: Math.max(rankP10, rankP90),
      curve,
      nearest: s.nearest,
      farm: farm.parts,
      farm_steps: farm.steps,
    };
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
    .sort((a, b) => b.mcap_usd - a.mcap_usd || (a.slug < b.slug ? -1 : 1));

  const tokenRecorded = snapshot.protocols.filter((p) => p.gecko_id !== null || p.symbol !== null).length;
  const preToken = snapshot.protocols.length - tokenRecorded;
  const validation = used === 'none' ? baseHold : extraHolds[used]!;
  const meta: ModelMeta = {
    version: MODEL_VERSION,
    estimator: 'huber',
    prior_k: SECTOR_PRIOR,
    fit: { a: round6(fit.a), b: round6(fit.b), n: comps.length },
    sectors,
    residual: band,
    sanity: { multiple_p05: round6(multipleP05), multiple_p95: round6(multipleP95), clamped },
    validation,
    extras,
    peer: {
      auc: peer.auc,
      brier: peer.brier,
      auc_repeat: peer.auc_repeat,
      brier_repeat: peer.brier_repeat,
      n: peer.n,
      positives: peer.positives,
      base_rate: peer.base_rate,
      folds: peer.folds,
      min_category: peer.min_category,
    },
    excluded_categories: [...WRAPPER_CATEGORIES],
    counts: {
      protocols: snapshot.protocols.length,
      ranked: board.length,
      watchlist: snapshot.watchlist.length,
      watchlist_hit: board.filter((r) => r.watchlist).length,
      comps: comps.length,
      live_mcap: live.length,
      token_recorded: tokenRecorded,
      pre_token: preToken,
    },
  };

  return {
    board,
    radar: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      watchlist_size: snapshot.watchlist.length,
      protocol_count: snapshot.protocols.length,
      model: meta,
      rows: board,
      live,
    },
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const known = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const seen = new Set<string>();
  for (const slug of snapshot.watchlist) {
    if (!board.some((r) => r.slug === slug)) return `missing watchlist slug ${slug}`;
  }
  for (const p of snapshot.protocols) {
    if (isEligible(p, watch) && !board.some((r) => r.slug === p.slug)) return `missing eligible slug ${p.slug}`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  // The comp multiple envelope is one pair for the whole board. Read it off row 1's dollars
  // only as a consistency check of priceFromCurve, which needs the global p05/p95.
  // Those live on no single row, so recompute the unclamped curve and require the stored
  // formula to equal it whenever the row is not clamped.
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    const src = known.get(r.slug);
    if (!src) return `unknown slug ${r.slug}`;
    if (r.name !== src.name) return `name mismatch ${r.slug}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} implied ${r.implied_value_usd}`;
    if (i > 0 && r.implied_value_usd >= board[i - 1]!.implied_value_usd) return `row ${i + 1} does not descend`;
    const logm = r.curve.a + r.curve.b * Math.log(r.tvl_usd) + r.curve.sector_log;
    const raw = Math.round(Math.exp(logm));
    if (r.clamp === null && raw !== r.formula_usd) return `${r.slug} formula ${r.formula_usd} != curve ${raw}`;
    if (r.clamp === 'floor' && r.formula_usd !== r.floor_usd) return `${r.slug} floor clamp mismatch`;
    if (r.clamp === 'ceiling' && r.formula_usd !== r.ceiling_usd) return `${r.slug} ceiling clamp mismatch`;
    if (r.low_usd > r.formula_usd || r.formula_usd > r.high_usd) return `${r.slug} band misses the base`;
    if (r.floor_usd > r.formula_usd || r.formula_usd > r.ceiling_usd) return `${r.slug} outside the envelope`;
    if (r.peer_rate < 0 || r.peer_rate > 1) return `${r.slug} peer rate ${r.peer_rate}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} steps`;
    for (const step of r.farm_steps) {
      const n = step.trim().length;
      if (n < 20 || n > 600) return `${r.slug} step length ${n}`;
      if (/has no token/i.test(step)) return `${r.slug} says a protocol has no token`;
    }
    if (r.verdict !== 'FARM' && r.verdict !== 'WATCH' && r.verdict !== 'SKIP') return `${r.slug} verdict`;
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
