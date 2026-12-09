# Unissued

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/aehyok/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/aehyok/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entered in make.fun's [Build the best token launch radar](https://make.fun/bounty/token-radar-01) bounty ($1,325 in USDC).

A token-launch radar for the make.fun bounty `token-radar-01`. It reads one DefiLlama snapshot, ranks every eligible protocol that records no token, and writes a static dashboard plus the dossier the judge reads.

The board is not a TVL sort. Implied value is what that TVL would be worth at the market-cap multiples of tokens that already trade, adjusted by a small growth factor, a durability factor for how long the protocol has been listed while it records no token, and a tight chain-breadth factor. Nothing in the rank is a list of names. Protocols whose token already trades are the comp set, on a separate Live tokens view, not on the board.

## The model

```
implied value = TVL × shrunk category multiple × size × growth × durability × breadth
```

Rounded to a whole dollar. A product outside TVL × the global p25/p75 × the factor limits is clamped to that edge. If two rows still round to the same dollar, the lower one is stepped down by $1 so values are strictly decreasing.

- **Comps.** Protocols with a positive `mcap_usd` and `tvl_usd`, excluding Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, and CEX. Those categories' market cap over TVL is a different object.
- **Winsor and trim.** Each raw mcap/TVL ratio is capped at the snapshot's 10th and 90th percentiles, so one ~400× print cannot become a one-comp category median. Samples of 8 or more then drop the outer 10% (at least one point each side). Quartiles are taken on what remains.
- **Shrinkage.** A category's p25, median, and p75 are blended toward the all-category quartiles with prior k = 10: weight = n / (n + 10). A category with no comps uses the global quartiles alone. Low and high on each row are the same product with the shrunk p25 and p75.
- **Size.** On the comps, log mcap/TVL falls as log TVL rises. The factor is (TVL / median comp TVL) raised to that slope, clamped to 0.80–1.20. The raw power is shown when the clamp binds.
- **Leave-one-out.** Each live token is predicted from the others only: refit the fences, quartiles, shrinkage and size slope, then cap = TVL × shrunk median × size factor. The page reports Spearman and median absolute percentage error against the actual caps, next to the same figures for TVL alone.
- **Growth.** Clamp the 7-day TVL change to −30%…+40%, then `1 + 0.125 × tanh(clamped / 20)`. A missing change stays at 1. On this snapshot the comps' correlation with the log multiple is slightly negative, so the band is deliberately small.
- **Durability.** `0.94 + 0.12 × (1 − e^(−days / 450))`, with days = `as_of − listed_at`. A missing `listed_at` uses the median age of pre-token protocols that have one, and the row is marked estimated.
- **Breadth.** Comp residual (winsorized multiple / category median) by chain-count bucket (1, 2–3, 4–8, 9+), shrunk toward 1 with prior 12 and clamped to 0.95–1.05.

Eligibility follows the watchlist rule on the snapshot's own fields (no gecko id, no symbol, no market cap, and not a wrapped, staked, or bridged product), except that every watchlist slug is kept. The farm plan is 7 steps from the category and the first chain: capital, gas, slippage, hold, the on-chain footprint, and an exit. It says the protocol records no token. It does not say one will be issued.

## Run

Node 22.18 or newer. No packages.

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

`--input` may be the snapshot file or a directory that contains `snapshot.json`. Outside the grader, point it at the kit file. The program writes `board.json`, `data.js` (loaded by the page as `../data.js`), copies `dashboard/` and `screenshots/`, and writes `dossier.json` last.

Open `out/dashboard/index.html`. The view is the URL hash: `#/p/<slug>` is a protocol, `#/?cat=Dexs&chain=Base&min=50000000` is a filter, `#/live` is the comp set, `#/method` is the write-up.

```
node scripts/check.mjs out
```

checks the gate: row count, watchlist coverage, ranks, farm-step lengths, no network URLs in the dashboard, screenshot size and dimensions, and that `dossier.json` matches `buildDossier` and stays under 1.5 MiB.
