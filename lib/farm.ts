// A farm plan derived from the protocol's category, chains, TVL and age.
// No protocol is named in the rules below: the same function writes every plan.
// Costs are planning figures, not quotes. The plan never says a token will be issued.

import type { FarmPart, Protocol } from './types.ts';

export interface BuiltFarm {
  parts: FarmPart[];
  steps: string[];
}

const L2 = [
  'Base', 'Arbitrum', 'Optimism', 'Polygon', 'Scroll', 'Linea', 'Mantle', 'Blast', 'Starknet',
  'zkSync Era', 'Unichain', 'Ink', 'Soneium', 'Mode', 'Manta', 'Fraxtal', 'Taiko', 'Abstract',
  'Polygon zkEVM', 'World Chain', 'Zora', 'BOB', 'Bob', 'Metis', 'Boba', 'Kroma', 'Arbitrum Nova',
  'Swellchain', 'Lisk', 'Mint', 'Cyber', 'Ancient8', 'Xai', 'Proof of Play', 'Rari', 'Degen',
  'Shape', 'Redstone', 'Funki', 'Sanko', 'B3', 'Zero Network', 'Ham', 'Arena-Z', 'Settlus',
  'Form', 'Polynomial', 'ApeChain', 'Gravity', 'Scroll', 'Ink', 'OpBNB', 'opBNB',
];

const LOW = [
  'Algorand', 'Stellar', 'Ripple', 'XRPL', 'Near', 'NEAR', 'Sui', 'Aptos', 'TON', 'Ton',
  'Cosmos', 'Osmosis', 'Injective', 'Sei', 'Celo', 'Gnosis', 'Moonbeam', 'Moonriver', 'Kava',
  'Fantom', 'Harmony', 'Cronos', 'Aurora', 'Kaia', 'Flow',
];

const CHAIN_TIER: Record<string, string> = { Ethereum: 'eth', Bitcoin: 'btc', Tron: 'tron', Solana: 'sol', Eclipse: 'sol', Binance: 'bsc', BSC: 'bsc', Avalanche: 'avax', 'Hyperliquid L1': 'hl' };
for (const name of L2) CHAIN_TIER[name] = 'l2';
for (const name of LOW) CHAIN_TIER[name] = 'low';

interface Gas {
  tier: string;
  approve: number;
  action: number;
  rent: number;
  label: string;
}

const TIER_GAS: Record<string, Omit<Gas, 'tier'>> = {
  eth: { approve: 5, action: 12, rent: 0, label: 'Ethereum mainnet gas at a quiet hour; a busy base fee can double it' },
  btc: { approve: 1.5, action: 4.5, rent: 0, label: 'A Bitcoin mining fee at a mid rate. Lightning payments after a channel is open are under $0.01' },
  tron: { approve: 2.5, action: 6, rent: 0, label: 'Tron energy and bandwidth. Without frozen energy the fee is the higher one' },
  sol: { approve: 0.02, action: 0.05, rent: 0.2, label: 'Solana base fee, plus up to $0.20 of rent if a new token account is created' },
  bsc: { approve: 0.12, action: 0.3, rent: 0, label: 'BNB Chain gas' },
  avax: { approve: 0.25, action: 0.55, rent: 0, label: 'Avalanche C-Chain gas' },
  l2: { approve: 0.05, action: 0.15, rent: 0, label: 'An L2 sequencer fee, usually cents unless blob space is expensive' },
  hl: { approve: 0.02, action: 0.08, rent: 0, label: 'Hyperliquid gas, small next to the position' },
  low: { approve: 0.01, action: 0.03, rent: 0, label: 'A low-fee chain. This figure is a planning default, not a live quote' },
  other: { approve: 0.4, action: 1.1, rent: 0, label: 'A planning default, because this chain is not in the gas table. It is not a live quote' },
};

function gasFor(chain: string): Gas {
  const tier = CHAIN_TIER[chain] ?? 'other';
  const g = TIER_GAS[tier] ?? TIER_GAS.other!;
  return { tier, ...g };
}

function usd(n: number): string {
  if (!Number.isFinite(n)) return '$0';
  const sign = n < 0 ? '-' : '';
  const v = Math.abs(n);
  const whole = v >= 1 && Math.abs(v - Math.round(v)) < 0.001;
  if (v >= 100 || whole) {
    const r = Math.round(v);
    return sign + '$' + String(r).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  if (v >= 1) return sign + '$' + v.toFixed(2);
  if (v >= 0.01) return sign + '$' + v.toFixed(2);
  return 'under $0.01';
}

function bpsPhrase(capital: number, tvl: number): string {
  if (tvl <= 0) return 'a small share of reported TVL';
  const bps = (capital / tvl) * 10_000;
  const shown = bps >= 0.1 ? bps.toFixed(2) : 'under 0.10';
  return `${shown} basis points of the ${usd(tvl)} TVL`;
}

/** Square-root of TVL, clamped to $75–$500, then cut further when the listing is young or missing. */
export function probeCapital(tvl: number, age: number | null): { capital: number; scaled: number; note: string } {
  const raw = Math.sqrt(Math.max(0, tvl)) / 70;
  const scaled = Math.round(Math.min(500, Math.max(75, raw)) / 25) * 25;
  if (age === null) {
    const capital = Math.min(scaled, 150);
    const note = capital < scaled
      ? `A TVL scale would suggest ${usd(scaled)}. DefiLlama reports no listed_at, so the probe is capped at ${usd(capital)}.`
      : `The probe is ${usd(capital)}, scaled from the square root of TVL. DefiLlama reports no listed_at, so it is not scaled any higher.`;
    return { capital, scaled, note };
  }
  if (age < 60) {
    const capital = Math.min(scaled, 150);
    const note = capital < scaled
      ? `A TVL scale would suggest ${usd(scaled)}. The protocol has been listed ${age} days, so the probe is capped at ${usd(capital)}.`
      : `The probe is ${usd(capital)}, scaled from the square root of TVL. The protocol has been listed ${age} days.`;
    return { capital, scaled, note };
  }
  if (age < 120) {
    const capital = Math.min(scaled, 250);
    const note = capital < scaled
      ? `A TVL scale would suggest ${usd(scaled)}. The protocol has been listed ${age} days, so the probe is capped at ${usd(capital)}.`
      : `The probe is ${usd(capital)}, scaled from the square root of TVL. The protocol has been listed ${age} days.`;
    return { capital, scaled, note };
  }
  return {
    capital: scaled,
    scaled,
    note: `The probe is ${usd(scaled)}, scaled from the square root of TVL and held between $75 and $500.`,
  };
}

function playKey(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('uncollateral')) return 'uncol';
  if (c.includes('cdp')) return 'cdp';
  if (c.includes('lend') || c.includes('cedefi')) return 'lend';
  if (c.includes('dex') || c.includes('liquidity manager')) return 'dex';
  if (c.includes('leveraged') || c === 'farm') return 'farm';
  if (c.includes('basis')) return 'basis';
  if (c.includes('interest rate') || c.includes('derivative') || c.includes('option')) return 'deriv';
  if (c.includes('prediction')) return 'predict';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('curator') || c.includes('allocator') || c.includes('collateral')) return 'vault';
  if (c.includes('restak') || c.includes('stak')) return 'stake';
  if (c.includes('insurance')) return 'insure';
  if (c.includes('payment') || c.includes('card')) return 'pay';
  if (c === 'chain') return 'chain';
  if (c.includes('stable')) return 'stable';
  if (c.includes('index')) return 'index';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('btc')) return 'btc';
  if (c.includes('governance')) return 'gov';
  if (c.includes('otc') || c.includes('marketplace')) return 'trade';
  if (c.includes('yield')) return 'vault';
  return 'general';
}

function holdDays(key: string, age: number | null): { days: number; shortened: boolean } {
  const base: Record<string, number> = {
    deriv: 14, predict: 21, dex: 21, farm: 21, basis: 21, lend: 30, uncol: 21, cdp: 30,
    vault: 28, rwa: 45, stake: 35, insure: 30, pay: 14, chain: 14, stable: 21, index: 28,
    bridge: 7, btc: 28, gov: 21, trade: 7, general: 28,
  };
  const d = base[key] ?? 28;
  if (age !== null && age < 90) return { days: Math.max(7, d - 7), shortened: true };
  return { days: d, shortened: false };
}

function otherChains(chains: string[]): string {
  if (chains.length <= 1) return '';
  const extra = chains.length - 1;
  const shown = chains.slice(1, 3).join(', ');
  const tail = extra > 2 ? ` and ${extra - 2} more` : '';
  return ` Also listed: ${shown}${tail}. The plan uses ${chains[0]} only.`;
}

function slipFrac(tvl: number, key: string): number {
  if (key === 'dex' || key === 'farm' || key === 'trade') {
    if (tvl >= 100_000_000) return 0.003;
    if (tvl >= 20_000_000) return 0.006;
    return 0.01;
  }
  if (key === 'bridge') return tvl >= 50_000_000 ? 0.001 : 0.003;
  if (key === 'predict') return 0.02;
  if (key === 'deriv' || key === 'basis') return 0.005;
  if (key === 'insure') return 0.03;
  if (key === 'stable') return 0.002;
  return 0;
}

interface Play {
  open: string;
  second: string;
  risk: string;
}

function play(key: string, p: Protocol, primary: string, capital: number, slice: number, hold: number, category: string): Play {
  const name = p.name;
  const slipUsd = Math.max(0, capital * slipFrac(p.tvl_usd, key));
  if (key === 'lend') {
    return {
      open: `Supply ${usd(capital)} of USDC, or the stable the market lists, to ${name} on ${primary} (${category}). One approval and one deposit. Do not turn on a borrow.`,
      second: `Withdraw ${usd(slice)} and supply it again, so the market contract records two deposits and one withdrawal. Leave the rest in place.`,
      risk: `A same-asset supply has no liquidation price. The loss modes are a bug, an admin upgrade, or a market that cannot fill the withdrawal. If the app shows utilization above 95%, supply half and keep the other half in the wallet, because the exit can stall.`,
    };
  }
  if (key === 'uncol') {
    return {
      open: `Lend ${usd(capital)} on ${name} on ${primary} (${category}) only in the fixed-term market the app shows a borrower and a maturity for. Skip any pool that does not name the borrower.`,
      second: `If the term allows an early repay or a secondary sale of the note, sell or withdraw ${usd(slice)} so the address has a second transaction. If it does not, the second transaction is a ${usd(slice)} deposit in a second market that does name its borrower.`,
      risk: `Uncollateralized credit can pay zero at maturity. Cap the loss at the ${usd(capital)} you lend, and do not roll the loan when it comes due unless you repeat this check. There is no collateral to seize.`,
    };
  }
  if (key === 'cdp') {
    const mint = Math.max(25, Math.round(capital * 0.4));
    return {
      open: `Deposit ${usd(capital)} of collateral on ${name} on ${primary} (${category}) and mint about ${usd(mint)} of the stable, near 40% of collateral value, only if the app shows a liquidation ratio and your ratio sits at least 25 points above it. If the app shows no ratio, do not mint.`,
      second: `Repay ${usd(slice)} of the minted stable and mint that amount again, so the vault has a repay and a second mint. Do not add a loop on top.`,
      risk: `If collateral falls through the liquidation ratio, the vault is closed and a penalty is taken. A further 20% drop in the collateral should still leave you above the line; if that math fails, mint less than ${usd(mint)}. Do not lever.`,
    };
  }
  if (key === 'dex' || key === 'farm') {
    return {
      open: `Add ${usd(capital)} of liquidity on ${name} on ${primary} (${category}). Use a correlated pair if one is listed (stable against stable, or a receipt against its underlying). If the only deep pool is a volatile pair, use half, ${usd(Math.max(25, Math.round(capital / 2)))}.`,
      second: `Swap ${usd(slice)} through the same pool and swap it back, so the address has both a liquidity position and a trade. Leave the liquidity in place for the hold.`,
      risk: `Impermanent loss is the main cost. On a stable pair, budget about ${usd(Math.max(slipUsd, capital * 0.005))} (roughly 0.5% to 1% of capital) for a depeg, as a planning figure and not a quote. A volatile pair can lose more than it earns in fees over ${hold} days. Entry slippage is about ${usd(slipUsd)} at this TVL.`,
    };
  }
  if (key === 'vault') {
    return {
      open: `Deposit ${usd(capital)} into one ${name} vault on ${primary} (${category}). If several are listed, use the one whose deposits have been open the longest. Write down the fee the vault page shows. If no fee is shown, write "fee not shown" and do not treat the fee as zero.`,
      second: `Withdraw ${usd(slice)} and deposit it again, so the vault records a second deposit. If the withdrawal is queued, leave the queue and do not send more.`,
      risk: `The risk is the vault's book and whoever can change it. A curator or allocator can move deposits after you enter. If the vault was created in the last 14 days and an older one exists, use the older one. The ${usd(capital)} is the amount at risk.`,
    };
  }
  if (key === 'deriv') {
    const notional = Math.max(25, Math.round(capital * 0.25));
    return {
      open: `Deposit ${usd(capital)} of margin on ${name} on ${primary} (${category}). Open one position with notional about ${usd(notional)}, a quarter of the margin, and close it the same day. Do not leave a directional position open overnight.`,
      second: `The closing trade is the second action. If the app settles funding in a separate transaction, pay or receive it once so the address has a funding record as well.`,
      risk: `Funding, fees and a gap through the close are the costs. Liquidation is the failure mode if the notional is larger than ${usd(notional)}; do not size up. Budget about ${usd(Math.max(slipUsd, 1))} for fees and funding on the round trip.`,
    };
  }
  if (key === 'basis') {
    const stop = Math.max(5, Math.round(capital * 0.05));
    return {
      open: `Enter the basis position ${name} offers on ${primary} (${category}) with ${usd(capital)}: the app's basis vault if it has one, otherwise a spot buy hedged by a short of the same size. Write down both legs before you send the second.`,
      second: `If the hedge is its own transaction, that hedge is the second action. If one vault does both legs, withdraw ${usd(slice)} and deposit it again instead.`,
      risk: `Funding can change sign. Exit if the loss, fees included, passes ${usd(stop)}, about 5% of capital. If one leg fails to open, close the other in the same session. A one-sided position is not a basis trade.`,
    };
  }
  if (key === 'predict') {
    const half = Math.max(25, Math.round(capital / 2));
    return {
      open: `On ${name} on ${primary} (${category}), buy a complete set on one market if the app allows it: ${usd(half)} of each outcome. A complete set pays about the stake back at resolution, minus fees. If complete sets are not offered, buy only ${usd(slice)} of one outcome and leave the rest of the capital unused.`,
      second: `Place a second order that rests, then cancel it, so the address has an order and a cancel. Do not chase a fill on that second order.`,
      risk: `A single outcome can settle at zero, which is why the plan prefers a complete set. Resolution can run past ${hold} days. Budget about ${usd(Math.max(slipUsd, 1))} of fees if the app does not show a lower number. Selling out moves the price against a small order.`,
    };
  }
  if (key === 'rwa') {
    return {
      open: `On ${name} on ${primary} (${category}), buy or mint the smallest whole unit the app sells, spending at most ${usd(capital)}. If the app asks for an allowlist, complete it inside the app. If you cannot, stop. Do not send funds to an address from a chat or an email.`,
      second: `If the position is transferable, send it to the same address so a second transaction exists. If transfers are closed, add ${usd(slice)} only after the first position is visible in the app.`,
      risk: `Redemption can take days and the issuer can gate it. Treat the capital as locked until the app shows a redemption window, and do not add size when that window is missing. A peg or a yield shown in the app is the issuer's claim, not a figure in this snapshot.`,
    };
  }
  if (key === 'stake') {
    return {
      open: `Stake ${usd(capital)} through ${name} on ${primary} (${category}), in the asset the primary pool lists. Keep the receipt in the same address.`,
      second: `If a reward or a restake action is available, use it once. If it is not, stake a further ${usd(slice)}.`,
      risk: `Slashing or a penalty can cut the stake, and unbonding can outlast the ${hold}-day window. Read the unbonding time before the deposit. If it is longer than ${hold} days, the exit waits on that queue. Do not stake money you need inside the window.`,
    };
  }
  if (key === 'insure') {
    const cap = Math.max(5, Math.round(capital * 0.03));
    return {
      open: `On ${name} on ${primary} (${category}), request a quote for cover of about ${usd(capital)} on a protocol you already use, for ${hold} days. Buy it only if the premium is at most ${usd(cap)}, about 3% of notional. If you do not already use a protocol the app will cover, record the quote and do not pay it.`,
      second: `If you bought the cover, open the policy and refresh the quote or extend it by the smallest unit, so a second transaction exists. If you did not buy, there is no second transaction; write that the quote was above ${usd(cap)} or that you had nothing to cover.`,
      risk: `The premium is the cost of a policy you hope not to claim. A claim depends on the app's own rules and can be refused. Do not buy cover on a protocol you cannot name. Money at risk if you buy is the premium, not the ${usd(capital)} notional.`,
    };
  }
  if (key === 'pay') {
    const pay = Math.max(10, Math.round(capital / 5));
    return {
      open: `Use ${name} on ${primary} (${category}) to send three payments of ${usd(pay)}, on three different days, from the fresh address to another address you control. The capital is not locked in a pool. On Bitcoin or Lightning, a channel open pays the mining fee in the gas table; each payment after that is under $0.01.`,
      second: `The second and third payments are the rest of the footprint. Do not send all three in one block if the app lets you space them.`,
      risk: `A payment to a wrong address does not come back. Send the first ${usd(pay)} to your own address and confirm it before the other two. There is no pool to exit; the unsent balance stays in the wallet.`,
    };
  }
  if (key === 'chain') {
    return {
      open: `${name} is filed as ${category}. Move ${usd(capital)} of a stable onto ${primary} if it is not already there, then send one transfer to an address you control and do one action in the chain's primary public app, and only if that action's fee is under ${usd(Math.max(5, Math.round(capital * 0.02)))}. If there is no app past the bridge, bridge in and later bridge out. Do not invent activity.`,
      second: `The transfer and the app action are the two transactions. If you only bridged, the bridge back is the second transaction.`,
      risk: `Bridge and app-contract risk are the loss modes. A chain category in this snapshot is not a pool with a published utilization rate. Keep the size at ${usd(capital)} and do not become a liquidity provider on a contract you cannot read a fee for.`,
    };
  }
  if (key === 'stable') {
    return {
      open: `Mint ${usd(capital)} of the stable ${name} issues on ${primary} (${category}) from the app's primary mint, against the collateral the mint screen names. Then check the secondary price. If it sits more than 1% off the mint price, do not mint; stop and record the gap.`,
      second: `Redeem ${usd(slice)} back to the collateral, so the address has both a mint and a redeem.`,
      risk: `The stable can trade below the price the mint implies, and the mint can be gated. The loss mode is a gap you cannot redeem through. Budget about ${usd(Math.max(slipUsd, 1))} for that gap as a planning figure. Do not lever the stable into another protocol in this plan.`,
    };
  }
  if (key === 'index') {
    return {
      open: `Buy or mint ${usd(capital)} of the index ${name} lists on ${primary} (${category}). Use the app's mint. Do not assemble the basket by hand unless the mint is closed, and if it is closed, buy the listed share instead of building the basket.`,
      second: `Redeem or sell ${usd(slice)} of the position and mint or buy it back, so the address has a round trip of the index share.`,
      risk: `The index moves with its basket. Read the constituents the app shows before buying. A fee taken inside the share is easy to miss; write down the fee the page shows, or "fee not shown". Budget about ${usd(Math.max(1, Math.round(capital * 0.005)))} for mint slippage.`,
    };
  }
  if (key === 'bridge') {
    const dest = p.chains.length > 1 ? p.chains[1]! : 'the destination the app offers';
    return {
      open: `Bridge ${usd(capital)} of USDC through ${name} from ${primary} to ${dest} (${category}), using the app's own page. The capital is in transit, not lent and not pooled.`,
      second: `Bridge the same amount back to ${primary}. The return trip is the second action. Do not leave the funds on ${dest} for a second protocol in this plan.`,
      risk: `A bridge can delay or fail a transfer. Send ${usd(slice)} first if the app allows a small transfer, and send the rest only after that one arrives. Budget about ${usd(Math.max(slipUsd, 1))} for the bridge fee and any slippage the app shows before you confirm.`,
    };
  }
  if (key === 'btc') {
    return {
      open: `Use ${name} on ${primary} (${category}) with ${usd(capital)} of the bitcoin-backed asset the primary screen names. Deposit or lock only what that screen offers, and keep the receipt in the same address.`,
      second: `If the receipt is transferable, send it to the same address. If it is not, deposit a further ${usd(slice)}.`,
      risk: `The bitcoin peg and the custodian or the light client behind the asset are the risk, not a price target. Read the redemption path before depositing. If the app does not show how the asset is redeemed for bitcoin, do not deposit, and record that the path was not shown.`,
    };
  }
  if (key === 'gov') {
    return {
      open: `Open the governance page of ${name} on ${primary} (${category}). If it offers a lock of a non-token asset or a vote that needs no token purchase, lock ${usd(capital)} for the shortest lock shown, or cast the vote. This snapshot records no token for ${name}. If the page demands a token you do not hold, do not buy one for this plan; connect the address, record that a token is required, and stop.`,
      second: `If you locked, extend or restake the smallest unit once. If you only recorded that a token is required, there is no second transaction.`,
      risk: `A lock can outlast the ${hold}-day window. Read the unlock delay first. Buying a token the snapshot does not record is outside this plan. The capital at risk is the ${usd(capital)} you lock, and only that if you actually lock.`,
    };
  }
  if (key === 'trade') {
    return {
      open: `On ${name} on ${primary} (${category}), request a quote for ${usd(capital)} of the asset the primary market shows. Complete the trade only if the spread to a reference price you can see on the same screen, or on a second venue you already use, is under 1%. If you cannot see a reference, do not trade.`,
      second: `Trade ${usd(slice)} back the other way, so the address has both directions, but only if the spread is still under 1%. Otherwise stop after the first fill.`,
      risk: `An OTC or marketplace fill can be worse than the quote once you confirm. The loss mode is the spread plus a failed settlement. Budget about ${usd(Math.max(slipUsd, 1))} of spread. Do not send the asset to a personal address a counterparty pastes into chat.`,
    };
  }
  return {
    open: `Deposit ${usd(capital)} into the primary account ${name} shows on ${primary} (${category}). One approval and one deposit. If the primary action is not a deposit, do that action once with the same capital and write down what the button did.`,
    second: `Withdraw ${usd(slice)} and deposit it again, or repeat the primary action at that size, so the address has two interactions rather than one.`,
    risk: `${category} has no narrower loss mode in this plan than the contract you deposit into. Read the fee and the withdrawal rule on the page before sending. If neither is shown, deposit half, ${usd(Math.max(25, Math.round(capital / 2)))}, and record that the terms were not shown.`,
  };
}

function exitLine(key: string, name: string, primary: string, capital: number, asOf: string): string {
  const back = `The ${usd(capital)} comes back only if the position can be unwound. ${name} records no token in the ${asOf} snapshot, and this exit does not assume one will be issued.`;
  if (key === 'lend' || key === 'uncol') return `Withdraw the ${usd(capital)} supply on ${primary}. If utilization is high, withdraw what the market fills and leave an order for the rest. Do not borrow to speed it up. ${back}`;
  if (key === 'cdp') return `On ${primary}, repay the stable ${name} minted and withdraw the collateral. Repay first. If a repayment would leave the ratio inside 10 points of liquidation, add collateral before repaying. ${back}`;
  if (key === 'dex' || key === 'farm') return `Remove the liquidity on ${primary} and receive both assets back. If one side is a volatile asset you do not want, swap it in the same session and record the price. ${back}`;
  if (key === 'vault') return `Withdraw the full vault position on ${primary}. If the app queues it, the queue is the exit, and you do not cancel it to chase another vault. ${back}`;
  if (key === 'deriv' || key === 'basis') return `Close any open position on ${primary} before withdrawing margin. Withdraw the margin only after the position size reads zero. ${back}`;
  if (key === 'predict') return `Sell the complete set back, or hold it to resolution if the market ends inside the ${usd(capital)} plan. Do not sell one outcome and keep the other. ${back}`;
  if (key === 'rwa' || key === 'btc' || key === 'stake') return `Redeem or unbond on ${primary} by the path the app showed when you entered. If the delay is longer than 7 days, that delay is part of the exit and you do not add size while you wait. ${back}`;
  if (key === 'pay') return `Stop the payments. Leave the unused balance in the address you control. There is no pool position to unwind. ${back}`;
  if (key === 'bridge' || key === 'chain') return `If funds are still on the destination, bridge them back to the chain you started from. Confirm the arrival before you reuse the address. ${back}`;
  if (key === 'stable') return `Redeem the remaining stable on ${primary} back to the collateral the mint names. If the redeem price is more than 1% off the mint, wait and record the gap instead of forcing it. ${back}`;
  if (key === 'insure') return `Let the cover run to its end date, or cancel it if the app returns unused premium. Do not file a claim you cannot document. ${back}`;
  if (key === 'gov') return `Unlock on the shortest path the app allows. If you never locked because a token was required, there is nothing to unwind. ${back}`;
  return `Withdraw the ${usd(capital)} position on ${primary} by the reverse of the action you opened. If the app queues it for more than 7 days, wait. ${back}`;
}

function pack(text: string, cost: string, time: string): string {
  const line = `${text} Cost: ${cost}. Time: ${time}.`.replace(/\s+/g, ' ').trim();
  if (line.length < 20 || line.length > 600) {
    throw new Error(`farm step length ${line.length}: ${line.slice(0, 180)}`);
  }
  return line;
}

export function buildFarm(p: Protocol, age: number | null, asOf: string): BuiltFarm {
  const key = playKey(p.category);
  const category = p.category ?? 'Uncategorized';
  const primary = p.chains[0] ?? 'the chain the app is deployed on';
  const gas = gasFor(p.chains[0] ?? '');
  const probe = probeCapital(p.tvl_usd, age);
  const capital = probe.capital;
  const slice = Math.max(25, Math.round(capital * 0.15));
  const hold = holdDays(key, age);
  const played = play(key, p, primary, capital, slice, hold.days, category);
  const noChain = p.chains.length === 0;
  const chainNote = noChain
    ? ` DefiLlama lists no chain for ${p.name}, so confirm the chain in the app before sending funds.`
    : otherChains(p.chains);
  const onBitcoin = primary === 'Bitcoin' || key === 'btc';
  const asset = onBitcoin
    ? 'bitcoin (the form the app screen names)'
    : 'USDC (or the stable the app lists)';
  const exit = exitLine(key, p.name, primary, capital, asOf);
  const buffer = Math.max(1, Math.round(gas.action * 3 * 100) / 100);
  const openGas = gas.approve + gas.action + gas.rent;
  const secondGas = gas.action;
  const exitGas = gas.action * 2;
  const gasTotal = openGas + secondGas + exitGas;
  const slip = capital * slipFrac(p.tvl_usd, key);
  const slipBit = slip > 0 ? ` Plus about ${usd(slip)} of slippage, spread or premium at this size.` : ' No slippage line on a same-asset action; the cost is gas.';

  const parts: FarmPart[] = [
    {
      text: `Use a fresh address for ${p.name}. Put ${usd(capital)} of ${asset} on ${primary}, and leave about ${usd(buffer)} extra for fees. ${gas.label}.${chainNote} ${probe.note} That is ${bpsPhrase(capital, p.tvl_usd)}.`,
      cost: `${usd(capital)} of capital, plus about ${usd(Math.max(gas.approve, 0.01))} if the funding transfer itself is on ${primary}`,
      time: '10 to 20 minutes',
    },
    {
      text: played.risk,
      cost: `no extra gas to read the terms; the money at risk once you continue is the ${usd(capital)} principal`,
      time: '5 minutes, before the deposit',
    },
    {
      text: played.open,
      cost: `about ${usd(openGas)} of gas on ${primary} (approval ${usd(gas.approve)}, action ${usd(gas.action)}${gas.rent ? `, rent ${usd(gas.rent)}` : ''})`,
      time: '15 to 30 minutes',
    },
    {
      text: played.second,
      cost: `about ${usd(secondGas)} of gas on ${primary}`,
      time: '10 to 20 minutes',
    },
    {
      text: `Leave the position for ${hold.days} days. ${hold.shortened ? `That is a week under the category default, because ${p.name} has been listed for under 90 days. ` : ''}Once a week, open the position and confirm the size is unchanged. The footprint this plan builds is about four transactions on ${primary}: the funding transfer if it is on-chain, the approval, the open, and the second action.`,
      cost: `about ${usd(gas.action)} if a weekly check sends a transaction, and nothing if you only read`,
      time: `${hold.days} days, about 5 minutes a week`,
    },
    {
      text: `Write the address, the UTC dates, the ${usd(capital)} size and every transaction hash in a local note. Round-trip gas on ${primary} is about ${usd(gasTotal)}: ${usd(openGas)} to open, ${usd(secondGas)} for the second action, ${usd(exitGas)} to exit.${slipBit} Scale: Ethereum about $12 an action, an L2 about $0.15, Solana about $0.05. Priced at ${primary}. ${p.name} records no token in the ${asOf} snapshot (no gecko id and no symbol).`,
      cost: slip > 0 ? `${usd(gasTotal)} of gas, plus about ${usd(slip)} of slippage or premium` : `${usd(gasTotal)} of gas, and no separate slippage line`,
      time: '10 minutes to write the note',
    },
    {
      text: exit,
      cost: key === 'pay'
        ? `about ${usd(exitGas)} if a last payment needs a fee; unsent funds stay in the address`
        : `about ${usd(exitGas)} of gas, and the ${usd(capital)} principal subject to liquidity and any exit fee the app shows`,
      time: '15 to 40 minutes, plus any queue the app shows',
    },
  ];

  const steps = parts.map((part) => pack(part.text, part.cost, part.time));
  return { parts, steps };
}
