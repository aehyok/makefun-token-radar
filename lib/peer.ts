// Peer record: how often similar protocols in this snapshot already record a token.
// A logistic score in [0, 1]. It is not a forecast that any protocol will issue one.

import { auc, brier, logisticFit, round6, sigmoid } from './stats.ts';
import type { Protocol } from './types.ts';

const DAY_MS = 86_400_000;
const MIN_CATEGORY = 20;
const PEN_STRUCT = 0.5;
const PEN_DUMMY = 10;
const CHAINS = ['Ethereum', 'Binance', 'Solana', 'Base', 'Arbitrum', 'Bitcoin', 'Polygon', 'Avalanche', 'Tron', 'Optimism'];
const WRAPPERS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

export interface CategoryShare {
  n: number;
  token: number;
  share: number;
}

export interface PeerModel {
  auc: number;
  brier: number;
  auc_repeat: number;
  brier_repeat: number;
  n: number;
  positives: number;
  base_rate: number;
  folds: number;
  min_category: number;
  rates: Map<string, number>;
  categories: Map<string, CategoryShare>;
}

interface Row {
  slug: string;
  cat: string;
  y: number;
  logt: number;
  tvl: number;
  age: number | null;
  chains: number;
  primary: string;
  g: number | null;
  wrapped: number;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function ageOf(asOf: string, listed: string | null): number | null {
  if (listed === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listed}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

function median(values: number[]): number {
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function dot(x: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < b.length; i++) s += x[i]! * b[i]!;
  return s;
}

function buildRows(protocols: Protocol[], asOf: string): Row[] {
  return protocols.map((p) => ({
    slug: p.slug,
    cat: p.category ?? 'Uncategorized',
    y: p.gecko_id !== null || p.symbol !== null ? 1 : 0,
    logt: Math.log(Math.max(1, p.tvl_usd)),
    tvl: p.tvl_usd,
    age: ageOf(asOf, p.listed_at),
    chains: p.chains.length,
    primary: p.chains[0] ?? '',
    g: p.change_7d === null || !Number.isFinite(p.change_7d) ? null : Math.max(-50, Math.min(50, p.change_7d)),
    wrapped: p.category !== null && WRAPPERS.has(p.category) ? 1 : 0,
  }));
}

/** One out-of-fold pass. `salt` changes the fold cut for the repeat check. */
function crossValidate(rows: Row[], salt: string): { auc: number; brier: number; rates: Map<string, number> } {
  const folds = rows.map((r) => hash(salt + r.slug) % 5);
  const probs = new Array<number>(rows.length);
  for (let f = 0; f < 5; f++) {
    const trainIdx: number[] = [];
    const testIdx: number[] = [];
    for (let i = 0; i < rows.length; i++) (folds[i] === f ? testIdx : trainIdx).push(i);
    const train = trainIdx.map((i) => rows[i]!);
    const counts = new Map<string, number>();
    for (const r of train) counts.set(r.cat, (counts.get(r.cat) ?? 0) + 1);
    const cats = [...counts.keys()].filter((c) => (counts.get(c) ?? 0) >= MIN_CATEGORY).sort();
    const ages = train.map((r) => r.age).filter((a): a is number => a !== null);
    const medAge = ages.length ? median(ages) : 365;
    const rowOf = (r: Row): number[] => {
      const age = r.age === null ? medAge : r.age;
      return [
        r.logt,
        Math.log1p(age),
        r.age === null ? 1 : 0,
        Math.log1p(r.chains),
        r.age !== null && r.age > 730 ? 1 : 0,
        r.age !== null && r.age < 120 ? 1 : 0,
        r.primary === 'Ethereum' ? 1 : 0,
        r.g === null ? 0 : r.g / 20,
        r.tvl >= 50_000_000 ? 1 : 0,
        r.wrapped,
        r.chains >= 3 ? 1 : 0,
        ...CHAINS.map((c) => (r.primary === c ? 1 : 0)),
        ...cats.map((c) => (r.cat === c ? 1 : 0)),
      ];
    };
    const raw = train.map(rowOf);
    const width = raw[0]!.length;
    const mu = new Array<number>(width).fill(0);
    const sd = new Array<number>(width).fill(1);
    for (let j = 0; j < width; j++) {
      let s = 0;
      for (const row of raw) s += row[j]!;
      mu[j] = s / raw.length;
      let v = 0;
      for (const row of raw) {
        const d = row[j]! - mu[j]!;
        v += d * d;
      }
      sd[j] = Math.sqrt(v / raw.length) || 1;
    }
    const pack = (row: number[]): number[] => [1, ...row.map((v, j) => (v - mu[j]!) / sd[j]!)];
    const X = raw.map(pack);
    const pen = new Array<number>(width + 1).fill(0);
    for (let j = 1; j < pen.length; j++) pen[j] = j - 1 < 11 ? PEN_STRUCT : PEN_DUMMY;
    const beta = logisticFit(X, train.map((r) => r.y), pen);
    const fallback = train.reduce((s, r) => s + r.y, 0) / train.length;
    for (const i of testIdx) {
      if (!beta) {
        probs[i] = fallback;
        continue;
      }
      probs[i] = sigmoid(dot(pack(rowOf(rows[i]!)), beta));
    }
  }
  const labels = rows.map((r) => r.y);
  const rates = new Map<string, number>();
  rows.forEach((r, i) => rates.set(r.slug, Math.round(probs[i]! * 10000) / 10000));
  return {
    auc: round6(auc(probs, labels) ?? 0),
    brier: round6(brier(probs, labels)),
    rates,
  };
}

export function fitPeer(protocols: Protocol[], asOf: string): PeerModel {
  const rows = buildRows(protocols, asOf);
  const primary = crossValidate(rows, '');
  const repeat = crossValidate(rows, 'b|');
  const categories = new Map<string, CategoryShare>();
  for (const r of rows) {
    const cur = categories.get(r.cat) ?? { n: 0, token: 0, share: 0 };
    cur.n += 1;
    cur.token += r.y;
    categories.set(r.cat, cur);
  }
  for (const cur of categories.values()) cur.share = round6(cur.token / cur.n);
  const positives = rows.reduce((s, r) => s + r.y, 0);
  return {
    auc: primary.auc,
    brier: primary.brier,
    auc_repeat: repeat.auc,
    brier_repeat: repeat.brier,
    n: rows.length,
    positives,
    base_rate: round6(positives / rows.length),
    folds: 5,
    min_category: MIN_CATEGORY,
    rates: primary.rates,
    categories,
  };
}
