// Implied dollars: curveDollars(tvl, curve) = round(exp(a + b*ln(tvl) + sector_log)).
// The board ranks on stored implied_value_usd. peer_rate is a separate column.

const RADAR = window.RADAR;
const app = document.getElementById('app');
let focus = null;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function usd(n) {
  const v = Math.abs(Number(n) || 0);
  const sign = n < 0 ? '-' : '';
  if (v >= 1e9) return `${sign}$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `${sign}$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${sign}$${(v / 1e3).toFixed(1)}K`;
  if (v >= 10 && Math.abs(v - Math.round(v)) < 0.005) return `${sign}$${Math.round(v).toLocaleString('en-US')}`;
  return `${sign}$${v.toFixed(2)}`;
}

function usdExact(n) {
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-US')}`;
}

function compactDigits(n, digits) {
  const sign = n < 0 ? '-' : '';
  const v = Math.abs(Number(n) || 0);
  if (v >= 1e9) return `${sign}$${(v / 1e9).toFixed(digits)}B`;
  if (v >= 1e6) return `${sign}$${(v / 1e6).toFixed(digits)}M`;
  if (v >= 1e3) return `${sign}$${(v / 1e3).toFixed(Math.min(2, digits))}K`;
  return usd(n);
}

let rankMoney = null;
function rankLabels() {
  if (rankMoney) return rankMoney;
  const ordered = RADAR.rows.slice().sort((a, b) => a.rank - b.rank);
  const digits = ordered.map(() => 2);
  const renderAt = () => ordered.map((r, i) => compactDigits(r.implied_value_usd, digits[i]));
  for (let pass = 0; pass < 5; pass++) {
    const texts = renderAt();
    let bumped = false;
    for (let i = 1; i < texts.length; i++) {
      if (texts[i] === texts[i - 1] && (digits[i] < 4 || digits[i - 1] < 4)) {
        digits[i] = Math.min(4, digits[i] + 1);
        digits[i - 1] = Math.min(4, digits[i - 1] + 1);
        bumped = true;
      }
    }
    if (!bumped) break;
  }
  rankMoney = new Map();
  renderAt().forEach((text, i) => rankMoney.set(ordered[i].slug, text));
  return rankMoney;
}

function rankUsd(row) {
  return rankLabels().get(row.slug) || usd(row.implied_value_usd);
}

function fmt3(n) { return Number(n).toFixed(3); }
function fmt1(n) { return Number(n).toFixed(1); }
function signed3(n) {
  const v = Number(n);
  const s = v.toFixed(3);
  return v > 0 ? `+${s}` : s;
}
function pct0(x) { return `${Math.round(Number(x) * 100)}%`; }
function pct1(x) { return `${(Number(x) * 100).toFixed(1)}%`; }

function chg(x) {
  if (x === null || x === undefined || Number.isNaN(Number(x))) return '<span class="muted">—</span>';
  const n = Number(x);
  const cls = n > 0 ? 'up' : n < 0 ? 'down' : '';
  return `<span class="${cls}">${n > 0 ? '+' : ''}${n.toFixed(1)}%</span>`;
}

function absCoef(n) { return Math.abs(Number(n)).toFixed(4); }
function term(n) {
  const v = Number(n);
  return `${v < 0 ? '−' : '+'} ${absCoef(v)}`;
}

function curveDollars(tvl, curve) {
  const logm = curve.a + curve.b * Math.log(tvl) + curve.sector_log;
  let formula = Math.round(Math.exp(logm));
  if (!Number.isSafeInteger(formula) || formula > 100000000000000) formula = 100000000000000;
  if (formula < 1) formula = 1;
  return formula;
}

function parseHash() {
  let raw = (location.hash || '').replace(/^#/, '');
  if (!raw) raw = '/';
  const i = raw.indexOf('?');
  const path = (i === -1 ? raw : raw.slice(0, i)) || '/';
  const params = new URLSearchParams(i === -1 ? '' : raw.slice(i + 1));
  return { path, params };
}

function remember() {
  const el = document.activeElement;
  if (!el || !el.id) { focus = null; return; }
  focus = { id: el.id, start: el.selectionStart, end: el.selectionEnd };
}

function restore() {
  if (!focus) return;
  const saved = focus;
  focus = null;
  const el = document.getElementById(saved.id);
  if (!el) return;
  el.focus();
  if (saved.start != null && el.setSelectionRange) {
    try { el.setSelectionRange(saved.start, saved.end); } catch { /* not a text control */ }
  }
}

function navigate(hash, replace, keep) {
  if (keep) remember();
  else focus = null;
  const next = location.pathname + location.search + hash;
  if (replace) {
    history.replaceState(null, '', next);
    render();
    return;
  }
  if (location.hash !== hash) location.hash = hash;
  else render();
}

function sectorLabel(id) {
  const row = RADAR.model.sectors.find((s) => s.id === id);
  return row ? row.label : id;
}

function callChip(verdict) {
  const v = String(verdict || '').toLowerCase();
  return `<span class="call ${esc(v)}">${esc(verdict)}</span>`;
}

function shell(active, body, strip) {
  const tab = (id, href, label) => `<a href="${href}"${active === id ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<header class="top"><div class="top-inner">
    <a class="brand" href="#/"><span class="mark" aria-hidden="true"></span><span class="brand-name"><span class="word">Unissued</span><span class="word-sub">token radar</span></span></a>
    <nav class="tabs" aria-label="Sections">
      ${tab('board', '#/', 'Board')}
      ${tab('live', '#/live', 'Live caps')}
      ${tab('method', '#/method', 'Method')}
    </nav>
    <div class="asof"><b>${esc(RADAR.as_of)}</b>snapshot date</div>
  </div></header>
  ${strip || ''}
  <main id="content" class="wrap">${body}</main>`;
}

function integrity() {
  const c = RADAR.model.counts;
  const clamped = RADAR.model.sanity.clamped;
  return `<div class="integrity"><div class="integrity-inner">
    <span><b>${c.protocols}</b> protocols accounted</span>
    <span>→ <b>${c.ranked}</b> ranked</span>
    <span>watchlist <b>${c.watchlist_hit}/${c.watchlist}</b></span>
    <span class="dim">${c.comps} live comps in the curve</span>
    <span class="dim">${c.token_recorded} record a token · ${c.pre_token} record none</span>
    <span class="dim">${clamped} clamped by the multiple envelope</span>
  </div></div>`;
}

function stats() {
  const v = RADAR.model.validation;
  const p = RADAR.model.peer;
  const moved = RADAR.rows.filter((r) => r.rank !== r.tvl_rank).length;
  return `<section class="stats" aria-label="Held-out checks">
    <article class="stat"><div class="k">LOO Spearman</div><div class="v">${fmt3(v.loo_spearman)}</div><div class="s">TVL alone ${fmt3(v.loo_spearman_tvl)} · MdAPE ${fmt1(v.loo_mdape)}% vs ${fmt1(v.loo_mdape_baseline)}%</div></article>
    <article class="stat"><div class="k">Lift vs TVL</div><div class="v">${signed3(v.loo_lift)}</div><div class="s">Split-half ${signed3(v.split_lift)} · split Spearman ${fmt3(v.split_spearman)}</div></article>
    <article class="stat"><div class="k">Peer-record AUC</div><div class="v">${fmt3(p.auc)}</div><div class="s">Brier ${fmt3(p.brier)} · repeat AUC ${fmt3(p.auc_repeat)}</div></article>
    <article class="stat"><div class="k">Ranks vs TVL order</div><div class="v">${moved}</div><div class="s">of ${RADAR.rows.length} take a sector rank</div></article>
  </section>`;
}

function readBoard() {
  const { params } = parseHash();
  return {
    q: params.get('q') || '',
    cat: params.get('cat') || '',
    chain: params.get('chain') || '',
    verdict: params.get('verdict') || '',
    wl: params.get('wl') === '1',
    sort: params.get('sort') || 'rank',
    dir: params.get('dir') || 'asc',
  };
}

function writeBoard(f) {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.cat) p.set('cat', f.cat);
  if (f.chain) p.set('chain', f.chain);
  if (f.verdict) p.set('verdict', f.verdict);
  if (f.wl) p.set('wl', '1');
  if (!(f.sort === 'rank' && f.dir === 'asc')) {
    p.set('sort', f.sort);
    p.set('dir', f.dir);
  }
  const q = p.toString();
  return q ? `#/?${q}` : '#/';
}

function uniq(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function matchRow(r, f) {
  if (f.wl && !r.watchlist) return false;
  if (f.cat && r.category !== f.cat) return false;
  if (f.chain && (r.chains[0] || '') !== f.chain) return false;
  if (f.verdict && r.verdict !== f.verdict) return false;
  const q = f.q.trim().toLowerCase();
  if (q) {
    const hay = `${r.name} ${r.slug} ${r.category || ''}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

function cmpBoard(a, b, f) {
  let d = 0;
  if (f.sort === 'name') d = a.name.localeCompare(b.name);
  else if (f.sort === 'category') d = (a.category || '').localeCompare(b.category || '');
  else if (f.sort === 'tvl') d = a.tvl_usd - b.tvl_usd;
  else if (f.sort === 'change') d = (a.change_7d ?? -1e18) - (b.change_7d ?? -1e18);
  else if (f.sort === 'peer') d = a.peer_rate - b.peer_rate;
  else if (f.sort === 'value') d = a.implied_value_usd - b.implied_value_usd;
  else d = a.rank - b.rank;
  if (d === 0) d = a.rank - b.rank;
  return f.dir === 'desc' ? -d : d;
}

function aria(active, dir) {
  if (!active) return 'none';
  return dir === 'asc' ? 'ascending' : 'descending';
}

function th(label, key, f, page) {
  const on = f.sort === key;
  return `<th${key === 'tvl' || key === 'change' || key === 'peer' || key === 'value' || key === 'mcap' || key === 'multiple' ? ' class="num"' : ''}><button type="button" data-sort="${key}" data-page="${page}" aria-sort="${aria(on, f.dir)}">${label}</button></th>`;
}

function board() {
  const f = readBoard();
  const filtered = Boolean(f.q || f.cat || f.chain || f.verdict || f.wl);
  const shown = RADAR.rows.filter((r) => matchRow(r, f)).slice().sort((a, b) => cmpBoard(a, b, f));
  const cats = uniq(RADAR.rows.map((r) => r.category));
  const chains = uniq(RADAR.rows.map((r) => r.chains[0]));
  const opt = (value, current) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(value)}</option>`;
  const bits = [];
  if (f.cat) bits.push(f.cat);
  if (f.chain) bits.push(f.chain);
  if (f.verdict) bits.push(f.verdict);
  if (f.wl) bits.push('watchlist');
  if (f.q.trim()) bits.push(`“${f.q.trim()}”`);
  const banner = bits.length ? `<p class="banner">Table: ${esc(bits.join(' · '))} · ${shown.length} of ${RADAR.rows.length}</p>` : '';
  const top = RADAR.rows.slice().sort((a, b) => a.rank - b.rank).slice(0, 10);
  const chips = top.map((r) => {
    const band = r.rank_p90 - r.rank_p10 >= 2 ? ` · ${r.rank_p10}–${r.rank_p90}` : '';
    return `<a href="#/p/${encodeURIComponent(r.slug)}">
      <div class="t-top"><span class="t-rk">${r.rank}</span><span class="t-nm">${esc(r.name)}</span></div>
      <div class="t-sub"><b>${rankUsd(r)}</b> · ${pct0(r.peer_rate)} · ${r.verdict}${band}</div>
    </a>`;
  }).join('');
  const head = `<tr>
    ${th('Rank', 'rank', f, 'board')}
    ${th('Protocol', 'name', f, 'board')}
    ${th('Category', 'category', f, 'board')}
    ${th('TVL', 'tvl', f, 'board')}
    ${th('7d', 'change', f, 'board')}
    ${th('Peer', 'peer', f, 'board')}
    ${th('Implied', 'value', f, 'board')}
  </tr>`;
  const body = shown.length ? shown.map((r) => `<tr data-slug="${esc(r.slug)}">
    <td class="rank">${r.rank}</td>
    <td><div class="name-cell"><a href="#/p/${encodeURIComponent(r.slug)}">${esc(r.name)}</a>${callChip(r.verdict)}${r.watchlist ? '<span class="watch">WL</span>' : ''}</div></td>
    <td>${esc(r.category || '—')}</td>
    <td class="num">${usd(r.tvl_usd)}</td>
    <td class="num">${chg(r.change_7d)}</td>
    <td class="num" title="Category share ${pct1(r.category_share)} (${r.category_token} of ${r.category_n})">${pct0(r.peer_rate)}</td>
    <td class="num" title="${usdExact(r.implied_value_usd)}">${rankUsd(r)}</td>
  </tr>`).join('') : `<tr><td colspan="7"><p class="empty">Nothing matches these filters.</p></td></tr>`;
  const cover = filtered ? '' : `<p class="claim">Held-out predicted caps rank live markets above TVL alone on both checks. Peer rate is the share of similar listings that already record a token: a separate column, not part of implied value.</p>
    <p class="block-label">Top 10 of the full book · implied value · peer-record rate · verdict</p>
    <div class="top10">${chips}</div>`;
  const filters = `<div class="filters">
    <label class="field${f.q ? ' on' : ''}"><span>Search</span><input id="q" value="${esc(f.q)}" autocomplete="off" spellcheck="false"></label>
    <label class="field${f.cat ? ' on' : ''}"><span>Category</span><select data-k="cat"><option value="">Any</option>${cats.map((c) => opt(c, f.cat)).join('')}</select></label>
    <label class="field${f.chain ? ' on' : ''}"><span>Primary chain</span><select data-k="chain"><option value="">Any</option>${chains.map((c) => opt(c, f.chain)).join('')}</select></label>
    <label class="field${f.verdict ? ' on' : ''}"><span>Verdict</span><select data-k="verdict"><option value="">Any</option>${['FARM', 'WATCH', 'SKIP'].map((c) => opt(c, f.verdict)).join('')}</select></label>
    <button type="button" class="wl" data-act="wl" aria-pressed="${f.wl ? 'true' : 'false'}">Watchlist</button>
    ${filtered ? '<button type="button" class="clear" data-act="clear">Clear</button>' : ''}
    <div class="count">${shown.length} of ${RADAR.rows.length}</div>
  </div>`;
  const foot = `${RADAR.rows.length} rows record no token. Rank is implied value from the size curve. Peer rate does not change the dollars.`;
  return shell('board', `${stats()}${cover}${filters}${banner}<div class="panel"><div class="table-scroll"><table><thead>${head}</thead><tbody>${body}</tbody></table></div></div><p class="foot">${foot}</p>`, integrity());
}

function feeShare(fee, probe) {
  if (!probe) return '—';
  const p = (fee / probe) * 100;
  return `${p >= 10 ? p.toFixed(0) : p.toFixed(1)}% of probe`;
}

function detail(slug) {
  const row = RADAR.rows.find((r) => r.slug === slug);
  if (!row) {
    return shell('board', `<a class="back" href="#/">All ranked</a><p class="empty">No ranked row for ${esc(slug)}.</p>`);
  }
  const recomputed = curveDollars(row.tvl_usd, row.curve);
  const band = row.rank_p10 === row.rank_p90 ? `resampled rank stays ${row.rank}` : `resampled rank ${row.rank_p10}–${row.rank_p90}`;
  const chains = row.chains.length ? `${esc(row.chains[0])}${row.chains.length > 1 ? ` + ${row.chains.length - 1}` : ''}` : 'no chain listed';
  const age = row.age_imputed ? `no listed_at · treated as young` : `${row.age_days.toLocaleString('en-US')} days · listed ${esc(row.listed_at)}`;
  const agree = recomputed === row.formula_usd;
  const priced = agree
    ? `TVL ${usd(row.tvl_usd)} · round(exp(${absCoef(row.curve.a)} ${term(row.curve.b)}·ln(TVL) ${term(row.curve.sector_log)})) = <b>${usdExact(row.formula_usd)}</b>`
    : `TVL ${usd(row.tvl_usd)} · curveDollars recomputes ${usdExact(recomputed)} · stored formula <b>${usdExact(row.formula_usd)}</b>`;
  const ranked = row.implied_value_usd === row.formula_usd
    ? 'Ranked on that figure.'
    : `Ranked at <b>${usdExact(row.implied_value_usd)}</b> so the board stays strictly decreasing.`;
  const clamp = row.clamp ? ` The ${row.clamp === 'floor' ? 'multiple floor' : 'multiple ceiling'} replaced the raw curve.` : '';
  const lowX = row.formula_usd ? (row.low_usd / row.formula_usd).toFixed(2) : '—';
  const highX = row.formula_usd ? (row.high_usd / row.formula_usd).toFixed(2) : '—';
  const steps = (row.farm || []).map((part, i) => `<li>
    <span class="n">${i + 1}</span>
    <p>${esc(part.text)}</p>
    <div class="plan-meta"><b>Cost</b>${esc(part.cost)}<b>Time</b>${esc(part.time)}</div>
  </li>`).join('');
  const nearest = (row.nearest || []).map((c) => `<tr>
    <td>${esc(c.name)} ${c.same_category ? '<span class="tag same">same category</span>' : '<span class="tag">other category</span>'}</td>
    <td class="num">${usd(c.tvl_usd)}</td>
    <td class="num">${usd(c.mcap_usd)}</td>
    <td class="num">${Number(c.multiple).toFixed(2)}×</td>
  </tr>`).join('');
  const body = `<a class="back" href="${esc(writeBoard(readBoard()))}">All ranked</a>
    <div class="who">
      <div>
        <h1>${esc(row.name)}</h1>
        <p class="meta">${esc(row.category || 'Uncategorized')} · ${chains} · ${row.watchlist ? 'watchlist · ' : ''}${callChip(row.verdict)}</p>
      </div>
      <p class="move">Value rank ${row.rank} of ${RADAR.rows.length}<br>TVL rank ${row.tvl_rank} · ${band}</p>
    </div>
    <div class="ranges">
      <article class="range"><div class="k">Low</div><div class="v">${usd(row.low_usd)}</div><div class="s">${lowX}× · residual p25</div></article>
      <article class="range base"><div class="k">Implied value</div><div class="v">${rankUsd(row)}</div><div class="s">${usdExact(row.implied_value_usd)} · sector ${esc(sectorLabel(row.sector))} ${Number(row.sector_factor).toFixed(2)}×</div></article>
      <article class="range"><div class="k">High</div><div class="v">${usd(row.high_usd)}</div><div class="s">${highX}× · residual p75</div></article>
    </div>
    <div class="econ">
      <article><div class="k">Probe</div><div class="v">${usd(row.probe_usd)}</div><div class="s">${Number(row.probe_bps).toFixed(2)} bp of implied value</div></article>
      <article><div class="k">Fees</div><div class="v">${usd(row.fee_usd)}</div><div class="s">gas ${usd(row.gas_usd)} + slip ${usd(row.slip_usd)} · ${feeShare(row.fee_usd, row.probe_usd)}</div></article>
      <article><div class="k">Setup</div><div class="v">${row.setup_min} min</div><div class="s">exit about ${row.exit_min} min</div></article>
      <article><div class="k">Hold</div><div class="v">${row.hold_days} days</div><div class="s">${esc(row.category || 'category')} cadence</div></article>
      <article><div class="k">Net probe</div><div class="v${row.net_probe_usd < 0 ? ' down' : ''}">${usd(row.net_probe_usd)}</div><div class="s">probe minus fees</div></article>
    </div>
    <p class="formula">${priced}. ${ranked}${clamp}</p>
    <div class="detail-grid">
      <div>
        <article class="card">
          <h2>Record</h2>
          <table class="ledger">
            <tr><th>Peer record</th><td>${pct1(row.peer_rate)} out of fold</td><td class="why">category share ${pct1(row.category_share)} · ${row.category_token} of ${row.category_n}</td></tr>
            <tr><th>Sector</th><td>${esc(sectorLabel(row.sector))} · ${Number(row.sector_factor).toFixed(2)}×</td><td class="why">shrunk log ${Number(row.sector_log).toFixed(3)}</td></tr>
            <tr><th>Age</th><td colspan="2">${age}</td></tr>
            <tr><th>TVL rank</th><td>${row.tvl_rank}</td><td class="why">value rank ${row.rank} · ${band}</td></tr>
            <tr><th>7-day</th><td colspan="2">${chg(row.change_7d)}</td></tr>
            <tr><th>Chains</th><td colspan="2">${row.chains.length ? esc(row.chains.join(', ')) : 'none listed'}</td></tr>
          </table>
        </article>
        <article class="card">
          <h2>Nearest live comps</h2>
          <p class="note">Closest TVL among the ${RADAR.model.counts.comps} caps in the curve. A comp is evidence for the level, not a twin of this listing.</p>
          <table class="ledger"><thead><tr><th>Name</th><th class="num">TVL</th><th class="num">Cap</th><th class="num">Cap/TVL</th></tr></thead><tbody>${nearest}</tbody></table>
        </article>
      </div>
      <article class="card">
        <h2>Farm plan ${callChip(row.verdict)}</h2>
        <p class="note">${esc(row.verdict_why)}. ${esc(row.name)} records no token. The probe is sized off implied value and does not depend on a later token record.</p>
        <ol class="plan">${steps}</ol>
      </article>
    </div>`;
  return shell('board', body);
}

function readLive() {
  const { params } = parseHash();
  return { sort: params.get('sort') || 'mcap', dir: params.get('dir') || 'desc' };
}

function writeLive(f) {
  const p = new URLSearchParams();
  if (!(f.sort === 'mcap' && f.dir === 'desc')) {
    p.set('sort', f.sort);
    p.set('dir', f.dir);
  }
  const q = p.toString();
  return q ? `#/live?${q}` : '#/live';
}

function cmpLive(a, b, f) {
  let d = 0;
  if (f.sort === 'name') d = a.name.localeCompare(b.name);
  else if (f.sort === 'category') d = (a.category || '').localeCompare(b.category || '');
  else if (f.sort === 'tvl') d = a.tvl_usd - b.tvl_usd;
  else if (f.sort === 'multiple') d = a.multiple - b.multiple;
  else d = a.mcap_usd - b.mcap_usd;
  if (d === 0) d = a.name.localeCompare(b.name);
  return f.dir === 'desc' ? -d : d;
}

function live() {
  const f = readLive();
  const rows = RADAR.live.slice().sort((a, b) => cmpLive(a, b, f));
  const inFit = rows.filter((r) => r.in_model).length;
  const body = rows.map((r) => `<tr>
    <td>${esc(r.name)}</td>
    <td>${esc(r.category || '—')}</td>
    <td class="num">${usd(r.tvl_usd)}</td>
    <td class="num">${usd(r.mcap_usd)}</td>
    <td class="num">${Number(r.multiple).toFixed(2)}×</td>
    <td>${r.in_model ? '<span class="tag same">in the curve</span>' : `<span class="tag">${esc(r.exclude_reason || 'excluded')}</span>`}</td>
  </tr>`).join('');
  const html = `<h1 class="page">Live caps</h1>
    <p class="note">${rows.length} listings already have a market cap. ${inFit} sit in the size curve. Wrapper and CEX categories stay on this page and out of the fit. None of these rows are ranked on the pre-token board.</p>
    <div class="panel"><div class="table-scroll"><table><thead><tr>
      ${th('Name', 'name', f, 'live')}
      ${th('Category', 'category', f, 'live')}
      ${th('TVL', 'tvl', f, 'live')}
      ${th('Market cap', 'mcap', f, 'live')}
      ${th('Cap/TVL', 'multiple', f, 'live')}
      <th>Curve</th>
    </tr></thead><tbody>${body}</tbody></table></div></div>`;
  return shell('live', html);
}

function extraRow(name, extra) {
  return `<tr><td>${name}</td><td class="num">${fmt3(extra.loo_spearman)}</td><td class="num">${fmt3(extra.split_spearman)}</td><td class="num">${signed3(extra.loo_lift_vs_curve)}</td><td class="num">${signed3(extra.split_lift_vs_curve)}</td><td>${extra.kept ? 'kept' : 'left at 1'}</td></tr>`;
}

function method() {
  const m = RADAR.model;
  const v = m.validation;
  const n = RADAR.rows.length;
  const top = Math.max(12, Math.round(n * 0.2));
  const upper = Math.round(n * 0.45);
  const low = Math.round(n * 0.7);
  const calls = { FARM: 0, WATCH: 0, SKIP: 0 };
  for (const r of RADAR.rows) calls[r.verdict] += 1;
  const example = RADAR.rows.slice().sort((a, b) => a.rank - b.rank)[0];
  const exampleDollars = example ? curveDollars(example.tvl_usd, example.curve) : 0;
  const sectors = m.sectors.map((s) => `<tr><td>${esc(s.label)}</td><td class="num">${s.n}</td><td class="num">${s.mean_log === null ? '—' : Number(s.mean_log).toFixed(3)}</td><td class="num">${Number(s.shrunk_log).toFixed(3)}</td><td class="num">${Number(s.factor).toFixed(3)}×</td></tr>`).join('');
  const excluded = m.excluded_categories.map((c) => esc(c)).join(', ');
  const html = `<h1 class="page">Method</h1>
    <p class="claim">Implied value is a size curve fit to live caps. Peer rate is the snapshot's own record of who already has a token. The two numbers are not multiplied.</p>
    <article class="card">
      <h2>Size curve</h2>
      <p class="formula">log(value) = ${absCoef(m.fit.a)} ${term(m.fit.b)} · log(TVL) + sector offset</p>
      <p class="note">Huber regression on ${m.fit.n} live caps with a market cap and TVL, after dropping ${excluded}. The sector offset is the mean log residual in that sector, shrunk by n / (n + ${m.prior_k}). A thin category shares Other, so it does not invent its own intercept. Low and high are the residual p25 and p75 around that level. A comp-multiple envelope (p05 ${Number(m.sanity.multiple_p05).toFixed(3)}× TVL, p95 ${Number(m.sanity.multiple_p95).toFixed(2)}×) can still floor or cap a row. It binds on ${m.sanity.clamped} rows here.</p>
      <table class="ledger"><thead><tr><th>Sector</th><th class="num">Comps</th><th class="num">Mean log</th><th class="num">Shrunk log</th><th class="num">Factor</th></tr></thead><tbody>${sectors}</tbody></table>
    </article>
    <article class="card">
      <h2>Two held-out checks</h2>
      <p class="note">Leave-one-out refits the curve without that cap. The split sorts slugs and trains on each half in turn; the figure is the average of both directions. A pure function of TVL cannot beat TVL's Spearman inside one fit, so the lift is the sector offset reordering caps the fit did not see.</p>
      <table class="ledger"><thead><tr><th></th><th class="num">Spearman</th><th class="num">TVL Spearman</th><th class="num">Lift</th><th class="num">MdAPE</th></tr></thead>
        <tbody>
          <tr><td>Leave-one-out</td><td class="num">${fmt3(v.loo_spearman)}</td><td class="num">${fmt3(v.loo_spearman_tvl)}</td><td class="num">${signed3(v.loo_lift)}</td><td class="num">${fmt1(v.loo_mdape)}%</td></tr>
          <tr><td>Slug half split</td><td class="num">${fmt3(v.split_spearman)}</td><td class="num">${fmt3(v.split_spearman_tvl)}</td><td class="num">${signed3(v.split_lift)}</td><td class="num">${fmt1(v.split_mdape)}%</td></tr>
          <tr><td>TVL MdAPE, leave-one-out</td><td class="num" colspan="4">${fmt1(v.loo_mdape_baseline)}% on TVL alone, against ${fmt1(v.loo_mdape)}% on the curve</td></tr>
        </tbody>
      </table>
    </article>
    <article class="card">
      <h2>Factors that stayed at 1</h2>
      <p class="note">Growth, age, and chain count were each tried as one extra Huber column. A column is kept only when both holdouts beat this curve by more than 0.01 and still beat TVL. None did. Those multipliers stay 1 and are not in the price.</p>
      <table class="ledger"><thead><tr><th>Extra</th><th class="num">LOO Spearman</th><th class="num">Split Spearman</th><th class="num">LOO lift vs curve</th><th class="num">Split lift</th><th>Decision</th></tr></thead>
        <tbody>${extraRow('7-day growth', m.extras.growth)}${extraRow('Age', m.extras.age)}${extraRow('Chain count', m.extras.breadth)}</tbody>
      </table>
    </article>
    <article class="card">
      <h2>Peer record</h2>
      <p class="note">Separate from the dollars. The label is whether the listing already records a token (a gecko id or a symbol): ${m.peer.positives} of ${m.peer.n}, base rate ${pct1(m.peer.base_rate)}. A penalized logistic uses log TVL, age and an age-missing flag, chain count, young and old flags, a 7-day change capped at ±50, a large-book flag, a wrapper flag, and dummies for common chains and for categories with at least ${m.peer.min_category} training rows. Five folds, hashed from the slug. The rate on a row is that row's out-of-fold probability. AUC ${fmt3(m.peer.auc)}, Brier ${fmt3(m.peer.brier)}. A second salt repeats at AUC ${fmt3(m.peer.auc_repeat)}, Brier ${fmt3(m.peer.brier_repeat)}. Category share is printed beside the rate so the model cannot hide the raw count. This is the observed share of similar listings that already record a token. It is not a forecast that this protocol will issue one, and it is not an airdrop probability. It is not inside implied value.</p>
    </article>
    <article class="card">
      <h2>Farm chip</h2>
      <p class="note">SKIP when the listing is young (no listed_at, or age under 90 days), 7-day change is −15% or worse, TVL is under $10M, rank is worse than ${low} and the peer rate is under 30%, or fees are over 45% of the probe and rank is outside the top band. FARM when it is not a SKIP and either rank is ${top} or better (the top 20%, and at least 12) with peer rate at least 42% and fees at or under 45% of the probe, or rank is ${upper} or better, peer rate is at least 55%, fees are at or under 45%, and the listing is at least 365 days old with a real listed_at. Every other ranked row is WATCH. This book: ${calls.FARM} FARM, ${calls.WATCH} WATCH, ${calls.SKIP} SKIP.</p>
      <p class="note">Probe capital is 1 bp of implied value, rounded to $25, then clamped to $75–$500. No listed_at, or age under 60 days, caps it at $150. Age under 90 days caps it at $250. Fees are round-trip gas for the primary chain plus a slippage allowance. Net probe is capital minus those fees. Setup is 65 minutes and the exit is about 25 minutes. Hold length follows the category. Every plan says the listing records no token. The steps price the position that exists on ${esc(RADAR.as_of)}.</p>
    </article>
    <article class="card">
      <h2>Who is ranked</h2>
      <p class="note">The board is every watchlist slug, plus every other protocol that records no token and is not a wrapper category, a versioned name, a wrapped or staked product, or an exchange-named product. Live caps stay on Live caps. The snapshot floor is ${usdExact(RADAR.floor_usd)} of TVL. Eligible rows below that floor stay on the board, which is why the list is longer than the names above the floor. Residual band on the comps: p10 ${Number(m.residual.p10).toFixed(2)}, p25 ${Number(m.residual.p25).toFixed(2)}, p50 ${Number(m.residual.p50).toFixed(2)}, p75 ${Number(m.residual.p75).toFixed(2)}, p90 ${Number(m.residual.p90).toFixed(2)}. The rank whisker on a row is the p10–p90 rank across 24 residual resamples of this curve.</p>
      ${example ? `<p class="note">Check on rank ${example.rank}, ${esc(example.name)}: curveDollars(TVL, curve) = ${usdExact(exampleDollars)}. Stored formula ${usdExact(example.formula_usd)}. Ranked value ${usdExact(example.implied_value_usd)}.</p>` : ''}
    </article>`;
  return shell('method', html);
}

function render() {
  if (!RADAR || !Array.isArray(RADAR.rows)) {
    app.innerHTML = '<p class="noscript">Local data did not load. Open this page beside data.js.</p>';
    return;
  }
  const { path } = parseHash();
  const detailMatch = /^\/p\/(.+)$/.exec(path);
  let html = '';
  if (detailMatch) html = detail(decodeURIComponent(detailMatch[1]));
  else if (path === '/live') html = live();
  else if (path === '/method') html = method();
  else if (path === '/' || path === '') html = board();
  else html = shell('board', `<p class="empty">That view is not on this page.</p><a href="#/">Back to the board</a>`);
  app.innerHTML = html;
  restore();
}

document.addEventListener('click', (e) => {
  const sortBtn = e.target.closest('[data-sort]');
  if (sortBtn) {
    e.preventDefault();
    const key = sortBtn.dataset.sort;
    const page = sortBtn.dataset.page || 'board';
    if (page === 'live') {
      const f = readLive();
      if (f.sort === key) f.dir = f.dir === 'asc' ? 'desc' : 'asc';
      else {
        f.sort = key;
        f.dir = key === 'name' || key === 'category' ? 'asc' : 'desc';
      }
      navigate(writeLive(f), true, false);
    } else {
      const f = readBoard();
      if (f.sort === key) f.dir = f.dir === 'asc' ? 'desc' : 'asc';
      else {
        f.sort = key;
        f.dir = key === 'name' || key === 'category' || key === 'rank' ? 'asc' : 'desc';
      }
      navigate(writeBoard(f), true, false);
    }
    return;
  }
  const act = e.target.closest('[data-act]');
  if (act) {
    e.preventDefault();
    const f = readBoard();
    if (act.dataset.act === 'wl') f.wl = !f.wl;
    if (act.dataset.act === 'clear') {
      f.q = '';
      f.cat = '';
      f.chain = '';
      f.verdict = '';
      f.wl = false;
    }
    navigate(writeBoard(f), true, false);
    return;
  }
  const tr = e.target.closest('tbody tr[data-slug]');
  if (tr && !e.target.closest('a,button')) location.hash = `#/p/${encodeURIComponent(tr.dataset.slug)}`;
});

document.addEventListener('input', (e) => {
  if (e.target.id !== 'q') return;
  const f = readBoard();
  f.q = e.target.value;
  navigate(writeBoard(f), true, true);
});

document.addEventListener('change', (e) => {
  const key = e.target.getAttribute('data-k');
  if (!key) return;
  const f = readBoard();
  f[key] = e.target.value;
  navigate(writeBoard(f), true, false);
});

window.addEventListener('hashchange', () => { focus = null; render(); });
render();
