// Unissued. Renders window.RADAR, written beside this page by main.ts. No network.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var SORTS = ['rank', 'name', 'category', 'chains', 'tvl', 'growth', 'age', 'multiple', 'implied'];
  var LSORTS = ['name', 'category', 'tvl', 'mcap', 'multiple', 'growth'];
  var S = {
    view: 'board', slug: '', q: '', cat: '', chain: '', wl: false, min: '', growth: '', age: '',
    sort: 'rank', dir: 1, lsort: 'mcap', ldir: -1,
  };
  var lastBoard = '#/';

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtUsd(n) {
    if (n == null || !isFinite(n)) return '—';
    var v = Math.abs(Math.round(n));
    return (n < 0 ? '−' : '') + '$' + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtCompact(n) {
    if (n == null || !isFinite(n)) return '—';
    var a = Math.abs(n), sign = n < 0 ? '−' : '';
    if (a >= 1e12) return sign + '$' + (a / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return sign + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return sign + '$' + (a / 1e3).toFixed(1) + 'K';
    return fmtUsd(n);
  }
  function fmtPct(n) {
    if (n == null || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtX(n, d) {
    if (n == null || !isFinite(n)) return '—';
    return Number(n).toFixed(d == null ? 3 : d) + '×';
  }
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return iso || '—';
    return String(Number(m[3])) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1];
  }
  function fmtAge(days, imputed) {
    if (days == null) return '—';
    var label = days >= 730 ? (days / 365).toFixed(1) + 'y' : days + 'd';
    return imputed ? label + ' est.' : label;
  }

  // The board's dollar figure. Factors are the ones the model stored on the row.
  function impliedProduct(tvl, multiple, size, growth, maturity, breadth) {
    return Math.max(1, Math.round(tvl * multiple * size * growth * maturity * breadth));
  }

  function applied(r) {
    var f = r.model;
    return f.multiple * f.size_factor * f.growth_factor * f.maturity_factor * f.breadth_factor;
  }

  function readHash() {
    var h = (location.hash || '').replace(/^#/, '');
    if (h.indexOf('/p/') === 0) {
      S.view = 'detail';
      S.slug = decodeURIComponent(h.slice(3).split('?')[0]);
      return;
    }
    if (h === '/live' || h.indexOf('/live?') === 0) { S.view = 'live'; return; }
    if (h === '/method' || h.indexOf('/method?') === 0) { S.view = 'method'; return; }
    S.view = 'board';
    S.slug = '';
    var p = new URLSearchParams(h.indexOf('?') >= 0 ? h.slice(h.indexOf('?') + 1) : '');
    S.q = p.get('q') || '';
    S.cat = p.get('cat') || '';
    S.chain = p.get('chain') || '';
    S.wl = p.get('wl') === '1';
    S.min = p.get('min') || '';
    S.growth = p.get('g') || '';
    S.age = p.get('age') || '';
    var sort = p.get('sort') || 'rank';
    S.sort = SORTS.indexOf(sort) >= 0 ? sort : 'rank';
    if (p.get('dir') === 'asc') S.dir = 1;
    else if (p.get('dir') === 'desc') S.dir = -1;
    else S.dir = (S.sort === 'rank' || S.sort === 'name' || S.sort === 'category') ? 1 : -1;
  }

  function hashFor() {
    if (S.view === 'detail' && S.slug) return '#/p/' + encodeURIComponent(S.slug);
    if (S.view === 'live') return '#/live';
    if (S.view === 'method') return '#/method';
    var p = new URLSearchParams();
    if (S.q) p.set('q', S.q);
    if (S.cat) p.set('cat', S.cat);
    if (S.chain) p.set('chain', S.chain);
    if (S.min) p.set('min', S.min);
    if (S.growth !== '') p.set('g', S.growth);
    if (S.age !== '') p.set('age', S.age);
    if (S.wl) p.set('wl', '1');
    if (S.sort !== 'rank') p.set('sort', S.sort);
    if (S.sort !== 'rank' && S.dir > 0) p.set('dir', 'asc');
    if (S.sort !== 'rank' && S.dir < 0) p.set('dir', 'desc');
    if (S.sort === 'rank' && S.dir < 0) { p.set('sort', 'rank'); p.set('dir', 'desc'); }
    var qs = p.toString();
    return qs ? '#/?' + qs : '#/';
  }

  function writeHash() {
    var next = hashFor();
    if ((location.hash || '#') === next) return;
    history.replaceState(null, '', location.pathname + location.search + next);
  }

  function header() {
    var cur = S.view === 'detail' ? 'board' : S.view;
    function tab(href, id, label) {
      return '<a href="' + href + '"' + (cur === id ? ' aria-current="page"' : '') + '>' + label + '</a>';
    }
    var boardHref = cur === 'board' ? (location.hash || '#/') : lastBoard;
    return '<header class="top"><div class="top-inner">' +
      '<div class="brand"><span class="mark" aria-hidden="true"></span><div><div class="word">Unissued</div><div class="word-sub">Token radar</div></div></div>' +
      '<nav class="tabs" aria-label="Views">' +
      tab(esc(boardHref), 'board', 'Board') +
      tab('#/live', 'live', 'Live tokens') +
      tab('#/method', 'method', 'Method') +
      '</nav>' +
      '<div class="asof"><b>' + esc(fmtDate(DATA.as_of)) + '</b>DefiLlama snapshot</div>' +
      '</div></header>';
  }

  function movedCount() {
    var n = 0;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].rank !== DATA.rows[i].tvl_rank) n++;
    return n;
  }

  function watchlistOnBoard() {
    var n = 0;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].watchlist) n++;
    return n;
  }

  function kpis() {
    var g = DATA.model.global;
    var cards = [
      ['On the board', String(DATA.rows.length), 'Pre-token protocols, eligible under the watchlist rule'],
      ['Watchlist', watchlistOnBoard() + ' / ' + DATA.watchlist_size, 'Every watchlist slug is ranked'],
      ['Median multiple', fmtX(g.p50, 3), g.n + ' comps, trimmed to ' + g.used],
      ['Live-cap check', DATA.model.validation.spearman == null ? '—' : DATA.model.validation.spearman.toFixed(2),
        'MdAPE ' + (DATA.model.validation.mdape == null ? '—' : DATA.model.validation.mdape.toFixed(0) + '%') + ' · TVL alone ' + (DATA.model.validation.spearman_tvl == null ? '—' : DATA.model.validation.spearman_tvl.toFixed(2))],
    ];
    return '<section class="kpis">' + cards.map(function (c) {
      return '<article class="kpi"><div class="k">' + esc(c[0]) + '</div><div class="v">' + esc(c[1]) + '</div><div class="s">' + esc(c[2]) + '</div></article>';
    }).join('') + '</section>';
  }

  function formulaStrip() {
    var g = DATA.model.global;
    var v = DATA.model.validation;
    return '<p class="formula"><b>Implied value</b> = TVL × category multiple × size × growth × durability × breadth. ' +
      'Trimmed median <b>' + esc(fmtX(g.p50, 3)) + '</b> ' +
      '(p25 ' + esc(fmtX(g.p25, 3)) + ', p75 ' + esc(fmtX(g.p75, 3)) + '). ' +
      'Spearman ' + (v.spearman == null ? '—' : v.spearman.toFixed(2)) +
      ', MdAPE ' + (v.mdape == null ? '—' : v.mdape.toFixed(0) + '%') +
      ' on ' + v.n + ' leave-one-out caps. Not a prediction that a token is issued.</p>';
  }

  function options(list, current, allLabel) {
    var html = '<option value="">' + esc(allLabel) + '</option>';
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      html += '<option value="' + esc(v) + '"' + (v === current ? ' selected' : '') + '>' + esc(v) + '</option>';
    }
    return html;
  }

  function categories() {
    var set = {};
    DATA.rows.forEach(function (r) { if (r.category) set[r.category] = 1; });
    return Object.keys(set).sort();
  }
  function chains() {
    var count = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { count[c] = (count[c] || 0) + 1; }); });
    return Object.keys(count).sort(function (a, b) { return count[b] - count[a] || (a < b ? -1 : 1); });
  }

  function filtered() {
    var q = S.q.trim().toLowerCase();
    var min = S.min === '' ? null : Number(S.min);
    var g = S.growth === '' ? null : Number(S.growth);
    var age = S.age === '' ? null : Number(S.age);
    return DATA.rows.filter(function (r) {
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      if (S.cat && r.category !== S.cat) return false;
      if (S.chain && r.chains.indexOf(S.chain) < 0) return false;
      if (S.wl && !r.watchlist) return false;
      if (min != null && r.tvl_usd < min) return false;
      if (g != null && (r.change_7d == null || r.change_7d < g)) return false;
      if (age != null && r.age_days < age) return false;
      return true;
    });
  }

  function sortValue(r, key) {
    if (key === 'rank') return r.rank;
    if (key === 'name') return r.name.toLowerCase();
    if (key === 'category') return (r.category || '').toLowerCase();
    if (key === 'chains') return r.chains.length;
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'growth') return r.change_7d;
    if (key === 'age') return r.age_days;
    if (key === 'multiple') return applied(r);
    if (key === 'implied') return r.implied_value_usd;
    return null;
  }

  function sorted(list, key, dir) {
    return list.slice().sort(function (a, b) {
      var av = sortValue(a, key), bv = sortValue(b, key);
      var an = av == null, bn = bv == null;
      if (an || bn) return an === bn ? (a.slug < b.slug ? -1 : 1) : an ? 1 : -1;
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function th(key, label, num) {
    var aria = S.sort === key ? (S.dir < 0 ? 'descending' : 'ascending') : 'none';
    return '<th class="' + (num ? 'num' : '') + '" scope="col"><button type="button" data-sort="' + key + '" aria-sort="' + aria + '">' + label + '</button></th>';
  }

  function chainCell(chains) {
    if (!chains.length) return '—';
    if (chains.length <= 2) return esc(chains.join(', '));
    return esc(chains.slice(0, 2).join(', ')) + ' +' + (chains.length - 2);
  }

  function chips() {
    var bits = [];
    if (S.q) bits.push('Search “' + S.q + '”');
    if (S.cat) bits.push(S.cat);
    if (S.chain) bits.push(S.chain);
    if (S.min) bits.push('TVL ≥ ' + fmtUsd(Number(S.min)));
    if (S.growth !== '') bits.push('7d ≥ ' + S.growth + '%');
    if (S.age !== '') bits.push('Age ≥ ' + S.age + 'd');
    if (S.wl) bits.push('Watchlist only');
    if (!bits.length) return '';
    return '<div class="chips">' + bits.map(function (b) { return '<span class="chip">' + esc(b) + '</span>'; }).join('') + '</div>';
  }

  function filters(shown) {
    return '<div class="filters">' +
      '<label class="field' + (S.q ? ' on' : '') + '"><span>Search</span><input id="q" type="text" value="' + esc(S.q) + '" placeholder="Name, slug, chain" autocomplete="off" spellcheck="false"></label>' +
      '<label class="field' + (S.cat ? ' on' : '') + '"><span>Category</span><select id="cat">' + options(categories(), S.cat, 'All categories') + '</select></label>' +
      '<label class="field' + (S.chain ? ' on' : '') + '"><span>Chain</span><select id="chain">' + options(chains(), S.chain, 'All chains') + '</select></label>' +
      '<label class="field narrow' + (S.min ? ' on' : '') + '"><span>Min TVL</span><input id="min" inputmode="numeric" value="' + esc(S.min) + '" placeholder="any"></label>' +
      '<label class="field narrow' + (S.growth !== '' ? ' on' : '') + '"><span>Min 7d %</span><input id="g" value="' + esc(S.growth) + '" placeholder="any"></label>' +
      '<label class="field narrow' + (S.age !== '' ? ' on' : '') + '"><span>Min age</span><input id="age" inputmode="numeric" value="' + esc(S.age) + '" placeholder="any"></label>' +
      '<button type="button" class="wl" data-act="wl" aria-pressed="' + (S.wl ? 'true' : 'false') + '">Watchlist</button>' +
      '<button type="button" class="clear" data-act="clear">Clear</button>' +
      '<div class="count">' + shown + ' of ' + DATA.rows.length + '</div></div>' + chips();
  }

  function table(rows) {
    var head = '<tr>' + th('rank', 'Rank', false) + th('name', 'Protocol', false) + th('category', 'Category', false) +
      th('chains', 'Chains', false) + th('tvl', 'TVL', true) + th('growth', '7d', true) + th('age', 'Age', true) +
      th('multiple', 'Applied', true) + th('implied', 'Implied', true) + '</tr>';
    if (!rows.length) {
      return '<div class="panel"><p class="empty">No protocol matches these filters. Clear one of them, or the watchlist flag.</p></div>';
    }
    var body = rows.map(function (r) {
      var pct = r.change_7d;
      var cls = pct == null ? 'muted' : pct >= 0 ? 'up' : 'down';
      return '<tr data-href="#/p/' + esc(r.slug) + '">' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td><div class="name-cell"><a href="#/p/' + esc(encodeURIComponent(r.slug)) + '">' + esc(r.name) + '</a>' +
        '<span class="call ' + r.verdict.toLowerCase() + '" title="' + esc(r.verdict_why) + '">' + esc(r.verdict) + '</span>' +
        (r.watchlist ? '<span class="watch">List</span>' : '') + '</div></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="chains" title="' + esc(r.chains.join(', ')) + '">' + chainCell(r.chains) + '</td>' +
        '<td class="num" title="' + esc(fmtUsd(r.tvl_usd)) + '">' + esc(fmtCompact(r.tvl_usd)) + '</td>' +
        '<td class="num ' + cls + '">' + esc(fmtPct(pct)) + '</td>' +
        '<td class="num">' + esc(fmtAge(r.age_days, r.age_imputed)) + '</td>' +
        '<td class="num" title="' + esc(fmtX(applied(r), 4)) + '">' + esc(fmtX(applied(r), 2)) + '</td>' +
        '<td class="num" title="' + esc(fmtUsd(r.implied_value_usd)) + '">' + esc(fmtCompact(r.implied_value_usd)) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="panel"><div class="table-scroll"><table><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div></div>';
  }

  function renderBoard() {
    var rows = sorted(filtered(), S.sort, S.dir);
    return header() + '<main class="wrap" id="content"><div class="lede"><div><h1>What a token would clear at, on today\'s comps.</h1>' +
      '<p>Protocols that record no token, ranked by TVL times the market-cap multiple of tokens that already trade in the same category. The watchlist is the floor, not the list.</p></div></div>' +
      kpis() + formulaStrip() + filters(rows.length) + table(rows) +
      '<p class="foot">Model ' + esc(DATA.model.version) + ' · ' + DATA.protocol_count + ' protocols in the snapshot · ' + DATA.rows.length + ' on this board · ' + movedCount() + ' ranks differ from TVL order. Farm, Watch and Skip are rules on age, the 7-day change and whether the category has a comp.</p></main>';
  }

  function findRow(slug) {
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) return DATA.rows[i];
    return null;
  }

  function bucketOf(id) {
    var list = DATA.model.breadth.buckets;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function checkLine(row) {
    var v = DATA.model.validation;
    var clamp = row.clamp === 'floor' ? 'Clamped up to the floor.' : row.clamp === 'ceiling' ? 'Clamped down to the ceiling.' : 'Not clamped.';
    var sp = v.spearman == null ? '—' : v.spearman.toFixed(2);
    var md = v.mdape == null ? '—' : v.mdape.toFixed(0) + '%';
    var spT = v.spearman_tvl == null ? '—' : v.spearman_tvl.toFixed(2);
    var mdB = v.mdape_baseline == null ? '—' : v.mdape_baseline.toFixed(0) + '%';
    return '<p class="checkline">The same multiple predicts live tokens\' caps with Spearman ' + sp +
      ', MdAPE ' + md + ' (TVL alone ' + spT + ', ' + mdB + '). Band ' +
      esc(fmtCompact(row.floor_usd)) + '–' + esc(fmtCompact(row.ceiling_usd)) + '. ' + clamp + '</p>';
  }

  function renderDetail() {
    var row = findRow(S.slug);
    if (!row) {
      return header() + '<main class="wrap" id="content"><a class="back" href="' + esc(lastBoard) + '">Board</a><h1>Not on the board</h1><p class="note">No ranked protocol has the slug ' + esc(S.slug) + '.</p></main>';
    }
    var f = row.model;
    var product = impliedProduct(row.tvl_usd, f.multiple, f.size_factor, f.growth_factor, f.maturity_factor, f.breadth_factor);
    var low = impliedProduct(row.tvl_usd, f.multiple_low, f.size_factor, f.growth_factor, f.maturity_factor, f.breadth_factor);
    var high = impliedProduct(row.tvl_usd, f.multiple_high, f.size_factor, f.growth_factor, f.maturity_factor, f.breadth_factor);
    var span = Math.max(1, high - low);
    var pos = Math.max(0, Math.min(100, ((product - low) / span) * 100));
    var delta = row.tvl_rank - row.rank;
    var move = delta === 0 ? 'Same place as a pure TVL sort.' : (delta > 0 ? 'Up ' + delta : 'Down ' + (-delta)) + ' versus a pure TVL sort (TVL rank ' + row.tvl_rank + ').';
    var shrink = !f.comp_n
      ? 'No live comp in ' + (row.category || 'this category') + '. Uses the all-category median.'
      : 'n=' + f.comp_n + ', weight ' + f.weight.toFixed(2) + ' on ' + fmtX(f.multiple_raw, 2) + ' and ' + (1 - f.weight).toFixed(2) + ' on the global ' + fmtX(f.multiple_global, 2) + '.';
    var sizeClamped = Math.abs(f.size_raw - f.size_factor) > 1e-6;
    var sizeWhy = 'Raw ' + f.size_raw.toFixed(2) + ' = (TVL / $' + Math.round(DATA.model.size.ref_tvl / 1e6) + 'M)^' + DATA.model.size.slope.toFixed(2) +
      (sizeClamped ? ', clamped to ' + DATA.model.size.min + '–' + DATA.model.size.max + '.' : ', inside the clamp.');
    var growthWhy = f.growth_raw == null
      ? '7-day change unreported, so the factor is 1.'
      : '7-day ' + fmtPct(f.growth_raw) + (f.growth_used !== f.growth_raw ? ', clamped to ' + fmtPct(f.growth_used) : '') + '.';
    var ageWhy = (row.age_imputed ? 'DefiLlama reports no listed_at; age is the pre-token median, ' + row.age_days + 'd.' : row.age_days + ' days since listed_at.');
    var bkt = bucketOf(f.breadth_bucket);
    var breadthWhy = f.chain_count + ' chain' + (f.chain_count === 1 ? '' : 's') + ', bucket ' + f.breadth_bucket +
      (bkt && bkt.residual_median != null ? '. Residual median ' + bkt.residual_median.toFixed(2) + ', n=' + bkt.n + '.' : '.');
    var tie = row.implied_value_usd === row.formula_usd ? '' :
      '<tr><th>Rank value</th><td class="num">' + esc(fmtUsd(row.implied_value_usd)) + '</td><td class="why">A $1 step keeps values strictly decreasing. The formula rounded to ' + esc(fmtUsd(row.formula_usd)) + '.</td></tr>';

    function ledgerRow(label, num, why, cls) {
      return '<tr class="' + (cls || '') + '"><th>' + label + '</th><td class="num">' + esc(num) + '</td><td class="why">' + esc(why) + '</td></tr>';
    }
    var ledger = '<table class="ledger">' +
      ledgerRow('TVL', fmtUsd(row.tvl_usd), 'Whole dollars, truncated.') +
      ledgerRow('× multiple', fmtX(f.multiple, 4), shrink) +
      ledgerRow('× size', f.size_factor.toFixed(4), sizeWhy) +
      ledgerRow('× growth', f.growth_factor.toFixed(4), growthWhy) +
      ledgerRow('× durability', f.maturity_factor.toFixed(4), ageWhy) +
      ledgerRow('× breadth', f.breadth_factor.toFixed(4), breadthWhy) +
      ledgerRow('= base', fmtUsd(product), 'Low and high cards use the shrunk p25 and p75.', 'total') +
      tie + '</table>' +
      '<p class="product">' + esc(fmtUsd(row.tvl_usd).replace('$', '')) + ' × ' + f.multiple + ' × ' + f.size_factor + ' × ' + f.growth_factor + ' × ' + f.maturity_factor + ' × ' + f.breadth_factor + ' = ' + esc(fmtUsd(product)) + '</p>';

    var comps = row.nearest.map(function (c) {
      return '<tr><td>' + esc(c.name) + '<div class="muted">' + esc(c.category || '—') + '</div></td>' +
        '<td class="num">' + esc(fmtCompact(c.tvl_usd)) + '</td>' +
        '<td class="num">' + esc(fmtCompact(c.mcap_usd)) + '</td>' +
        '<td class="num">' + esc(fmtX(c.multiple, 2)) + '</td>' +
        '<td><span class="tag' + (c.same_category ? ' same' : '') + '">' + (c.same_category ? 'Same category' : 'Nearest TVL') + '</span></td></tr>';
    }).join('');
    var compCard = '<section class="card"><h2>Comps beside this TVL</h2>' +
      '<p class="note">Closest by log TVL, same category first. The quartile uses every category comp' + (f.comp_n ? ' (' + f.comp_n + ')' : '') + ', not only these four.</p>' +
      '<table class="comp-table"><thead><tr><th>Protocol</th><th class="num">TVL</th><th class="num">Mcap</th><th class="num">Mcap/TVL</th><th></th></tr></thead><tbody>' +
      comps + '</tbody></table></section>';

    var steps = row.farm.map(function (step, i) {
      return '<li><span class="n">' + (i + 1) + '</span><p>' + esc(step.text) + '</p><div class="plan-meta"><b>Cost</b>' + esc(step.cost) + '<b>Time</b>' + esc(step.time) + '</div></li>';
    }).join('');

    var raw = [
      ['slug', row.slug], ['name', row.name], ['category', row.category || '—'],
      ['chains', row.chains.join(', ') || '—'], ['tvl_usd', fmtUsd(row.tvl_usd)],
      ['change_7d', row.change_7d == null ? 'null' : String(row.change_7d)],
      ['mcap_usd', 'null'], ['listed_at', row.listed_at || 'null'],
      ['gecko_id', 'null'], ['symbol', 'null'],
    ].map(function (pair) {
      return '<div><div class="k">' + esc(pair[0]) + '</div><div class="v">' + esc(pair[1]) + '</div></div>';
    }).join('');

    return header() + '<main class="wrap" id="content">' +
      '<a class="back" href="' + esc(lastBoard || '#/') + '">← Board</a>' +
      '<div class="who"><div><h1>' + esc(row.name) + '</h1><p class="meta">' + esc(row.category || 'Uncategorized') +
      ' · ' + esc(row.chains.slice(0, 4).join(', ')) + (row.chains.length > 4 ? ' +' + (row.chains.length - 4) : '') +
      (row.watchlist ? ' · watchlist' : ' · below the watchlist floor') +
      ' · records no token</p></div><p class="move"><span class="call ' + row.verdict.toLowerCase() + '">' + esc(row.verdict) + '</span><br>Value rank ' + row.rank + ' of ' + DATA.rows.length + '<br>' + esc(move) + '</p></div>' +
      '<section class="ranges">' +
      '<article class="range"><div class="k">Low</div><div class="v">' + esc(fmtCompact(low)) + '</div><div class="s">Shrunk p25 multiple ' + esc(fmtX(f.multiple_low, 3)) + '</div></article>' +
      '<article class="range base"><div class="k">Base · rank ' + row.rank + '</div><div class="v">' + esc(fmtCompact(product)) + '</div><div class="s">' + esc(fmtUsd(product)) + '</div>' +
      '<div class="band" title="Base inside the low to high band"><i style="left:' + pos.toFixed(1) + '%"></i></div></article>' +
      '<article class="range"><div class="k">High</div><div class="v">' + esc(fmtCompact(high)) + '</div><div class="s">Shrunk p75 multiple ' + esc(fmtX(f.multiple_high, 3)) + '</div></article>' +
      '</section>' +
      checkLine(row) +
      '<div class="detail-grid"><section class="card"><h2>Arithmetic</h2>' + ledger + '</section>' + compCard + '</div>' +
      '<section class="card"><h2>Farm plan</h2><p class="note">Planning figures for the first listed chain, not quotes. ' + esc(row.name) + ' records no token in this snapshot.</p><ol class="plan">' + steps + '</ol></section>' +
      '<section class="card" style="margin-top:12px"><h2>Snapshot fields</h2><div class="raw">' + raw + '</div></section>' +
      '</main>';
  }

  function liveValue(r, key) {
    if (key === 'name') return r.name.toLowerCase();
    if (key === 'category') return (r.category || '').toLowerCase();
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'mcap') return r.mcap_usd;
    if (key === 'multiple') return r.multiple;
    if (key === 'growth') return r.change_7d;
    return null;
  }

  function renderLive() {
    var g = DATA.model.global;
    var rows = DATA.live.slice().sort(function (a, b) {
      var av = liveValue(a, S.lsort), bv = liveValue(b, S.lsort);
      var an = av == null, bn = bv == null;
      if (an || bn) return an === bn ? (a.slug < b.slug ? -1 : 1) : an ? 1 : -1;
      if (av < bv) return -S.ldir;
      if (av > bv) return S.ldir;
      return a.slug < b.slug ? -1 : 1;
    });
    function lth(key, label, num) {
      var aria = S.lsort === key ? (S.ldir < 0 ? 'descending' : 'ascending') : 'none';
      return '<th class="' + (num ? 'num' : '') + '"><button type="button" data-lsort="' + key + '" aria-sort="' + aria + '">' + label + '</button></th>';
    }
    var body = rows.map(function (r) {
      var pct = r.change_7d;
      return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.category || '—') + '</td>' +
        '<td>' + (r.in_model ? '<span class="tag same">In model</span>' : '<span class="tag">' + esc(r.exclude_reason || 'Out') + '</span>') + '</td>' +
        '<td class="num">' + esc(fmtCompact(r.tvl_usd)) + '</td>' +
        '<td class="num">' + esc(fmtCompact(r.mcap_usd)) + '</td>' +
        '<td class="num">' + esc(fmtX(r.multiple, 2)) + '</td>' +
        '<td class="num ' + (pct == null ? 'muted' : pct >= 0 ? 'up' : 'down') + '">' + esc(fmtPct(pct)) + '</td>' +
        '<td class="chains">' + chainCell(r.chains) + '</td></tr>';
    }).join('');
    return header() + '<main class="wrap" id="content"><div class="lede"><div><h1>Tokens that already trade.</h1>' +
      '<p class="note">These are the comp set, not the board. CEX, bridges, liquid staking, liquid restaking and restaked BTC stay visible and are marked out of the model: their market cap over TVL is a different object. ' +
      DATA.model.token_no_mcap + ' further protocols record a gecko id or a symbol and no market cap, so they are neither comps nor pre-token.</p></div></div>' +
      '<p class="formula">Winsorized to the raw 10th–90th percentile (' + esc(fmtX(DATA.model.winsor.p10, 3)) + ' to ' + esc(fmtX(DATA.model.winsor.p90, 2)) +
      '), then trimmed. Median <b>' + esc(fmtX(g.p50, 3)) + '</b>, p25 <b>' + esc(fmtX(g.p25, 3)) + '</b>, p75 <b>' + esc(fmtX(g.p75, 3)) + '</b>. ' + g.n + ' comps in the model.</p>' +
      '<div class="panel"><div class="table-scroll"><table><thead><tr>' +
      lth('name', 'Protocol', false) + lth('category', 'Category', false) + '<th>Model</th>' +
      lth('tvl', 'TVL', true) + lth('mcap', 'Market cap', true) + lth('multiple', 'Mcap/TVL', true) + lth('growth', '7d', true) +
      '<th>Chains</th></tr></thead><tbody>' + body + '</tbody></table></div></div></main>';
  }

  function renderMethod() {
    var m = DATA.model;
    var g = m.growth, d = m.maturity, b = m.breadth;
    var cats = Object.keys(m.categories).map(function (name) { return { name: name, fit: m.categories[name] }; });
    cats.sort(function (a, b2) { return b2.fit.n - a.fit.n || (a.name < b2.name ? -1 : 1); });
    var catRows = cats.map(function (c) {
      var f = c.fit;
      return '<tr><td>' + esc(c.name) + '</td><td class="num">' + f.n + '</td><td class="num">' + f.weight.toFixed(2) + '</td>' +
        '<td class="num">' + esc(fmtX(f.raw.p50, 3)) + '</td><td class="num">' + esc(fmtX(f.shrunk.p50, 3)) + '</td>' +
        '<td class="num">' + esc(fmtX(f.shrunk.p25, 3)) + '</td><td class="num">' + esc(fmtX(f.shrunk.p75, 3)) + '</td></tr>';
    }).join('');
    var buckets = b.buckets.map(function (x) {
      return '<tr><td>' + esc(x.id) + '</td><td class="num">' + x.n + '</td><td class="num">' + (x.residual_median == null ? '—' : x.residual_median.toFixed(3)) + '</td><td class="num">' + x.factor.toFixed(3) + '</td></tr>';
    }).join('');
    return header() + '<main class="wrap" id="content"><div class="lede"><div><h1>How a row gets its number.</h1>' +
      '<p class="note">The same function scores every protocol. No name is special-cased. <span class="mono">impliedProduct</span> multiplies TVL by the category multiple, the size factor, growth, durability and breadth, then rounds to the dollar.</p></div></div>' +
      '<h2 class="section">Does the multiple predict a live cap?</h2>' +
      '<p class="note">Each of the ' + m.validation.n + ' live tokens is held out in turn. Winsor fences, trimmed quartiles, category shrinkage and the size slope are refit on the rest. Predicted cap = TVL × that shrunk median × that size factor. Spearman against the actual cap is ' +
      (m.validation.spearman == null ? 'n/a' : m.validation.spearman.toFixed(2)) + ' and the median absolute percentage error is ' +
      (m.validation.mdape == null ? 'n/a' : m.validation.mdape.toFixed(1) + '%') + '. Ranking by TVL alone scores Spearman ' +
      (m.validation.spearman_tvl == null ? 'n/a' : m.validation.spearman_tvl.toFixed(2)) + ' and MdAPE ' +
      (m.validation.mdape_baseline == null ? 'n/a' : m.validation.mdape_baseline.toFixed(1) + '%') + '. The typical prediction is off by a factor of ' +
      (m.validation.median_factor == null ? 'n/a' : m.validation.median_factor.toFixed(1)) + ', and the low-to-high band covers ' +
      (m.validation.band_coverage == null ? 'n/a' : Math.round(m.validation.band_coverage * 100) + '%') + ' of live caps. Category comps move the level. They do not beat TVL as a ranking of caps, because mcap/TVL is wide. The band is that width. Log TVL and the log multiple move together with Spearman ' +
      (m.size.spearman == null ? 'n/a' : m.size.spearman.toFixed(2)) + ' (slope ' + m.size.slope.toFixed(2) + '); the size factor is that slope, clamped to ' + m.size.min + '–' + m.size.max + ' around the median comp TVL of ' + esc(fmtUsd(m.size.ref_tvl)) + '.</p>' +
      '<p class="note">A row whose product falls outside TVL × the global p25 or p75 × the lowest or highest legal growth, durability, breadth and size is clamped to that edge, and the detail view says so. Farm means listed at least a year, 7-day change better than −10% or unreported, and at least one category comp. Skip means listed under 90 days, age estimated, 7-day TVL at or below −15%, or TVL under $10M. Watch is everything else.</p>' +
      '<h2 class="section">Who is ranked</h2>' +
      '<p class="note">A protocol is on the board when gecko id, symbol and market cap are all null, and it is not a wrapped, staked or bridged product: category not Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or CEX; name without the whole words wrapped, staked or staking; name not starting with Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex or Gemini; name not ending in a version marker. Every watchlist slug is included even if one of those rules would drop it. Live tokens are the other view.</p>' +
      '<h2 class="section">The multiple</h2>' +
      '<p class="note">Comps are protocols with a positive market cap and TVL, excluding the wrapper and CEX categories above. Each mcap/TVL ratio is winsorized to the raw 10th and 90th percentiles (' +
      esc(fmtX(m.winsor.p10, 3)) + ' and ' + esc(fmtX(m.winsor.p90, 2)) + '). A sample of 8 or more then drops the outer 10%, at least one point each side. The global trimmed median is ' + esc(fmtX(m.global.p50, 3)) + ' on ' + m.global.used + ' of ' + m.global.n + ' comps.</p>' +
      '<p class="note">A category multiple is shrunk toward that global figure with prior k = ' + m.prior_k + ': weight = n / (n + ' + m.prior_k + '). The 90th-percentile cap is what stops one 400× print from becoming a one-comp category median. Low and high use the same weight on the category p25 and p75. A category with no comps takes the global quartiles whole, and the detail view says so.</p>' +
      '<h2 class="section">Growth, durability, breadth</h2>' +
      '<p class="note">Growth clamps the 7-day TVL change to ' + g.lo + '%…' + g.hi + '%, then applies 1 + ' + g.amp + ' × tanh(clamped / ' + g.div + '). Missing change stays at 1. On the comps, Pearson r between that clamped change and log multiple is ' +
      (g.pearson == null ? 'n/a' : g.pearson.toFixed(2)) + ' (slope ' + (g.slope_per_point == null ? 'n/a' : g.slope_per_point.toFixed(3)) + ' log-points per percentage point). The cross-section does not support a large growth weight, so the factor only moves the value a little.</p>' +
      '<p class="note">Durability is how long DefiLlama has listed the protocol while it records no token: 0.94 + 0.12 × (1 − e^(−days / ' + d.tau_days + ')). A missing listed_at uses the median age of pre-token protocols that have one, ' + d.unknown_days + ' days, and the row is marked estimated. Pearson of comp age against log multiple is ' +
      (d.pearson == null ? 'n/a' : d.pearson.toFixed(2)) + '.</p>' +
      '<p class="note">Breadth is the comp-set residual of winsorized multiple over the category median, by chain-count bucket, shrunk toward 1 with prior ' + m.breadth_prior + ' and clamped to ' + m.breadth_clamp[0] + '–' + m.breadth_clamp[1] + '. The linear slope on chain count is ' +
      (b.slope_per_chain == null ? 'about zero' : b.slope_per_chain.toFixed(3) + ' log-points per chain') + ' (r = ' + (b.pearson == null ? 'n/a' : b.pearson.toFixed(2)) + '), so the clamp stays tight.</p>' +
      '<div class="panel" style="margin:12px 0"><table><thead><tr><th>Chains</th><th class="num">Comps</th><th class="num">Residual median</th><th class="num">Factor used</th></tr></thead><tbody>' + buckets + '</tbody></table></div>' +
      '<h2 class="section">Category multiples</h2>' +
      '<div class="panel"><div class="table-scroll"><table><thead><tr><th>Category</th><th class="num">Comps</th><th class="num">Weight</th><th class="num">Raw median</th><th class="num">Shrunk</th><th class="num">Shrunk p25</th><th class="num">Shrunk p75</th></tr></thead><tbody>' +
      catRows + '</tbody></table></div></div>' +
      '<p class="note" style="margin-top:14px">Implied value is what the TVL would be worth at those comps if the record stayed as it is. It is not a market price, not a claim that a token will be issued, and not a rank of airdrop odds.</p></main>';
  }

  function render() {
    if (!DATA || !DATA.rows) {
      app.innerHTML = '<p class="empty">The data file did not load. Open this page beside data.js.</p>';
      return;
    }
    if (S.view === 'board') lastBoard = location.hash || '#/';
    var html = S.view === 'detail' ? renderDetail() : S.view === 'live' ? renderLive() : S.view === 'method' ? renderMethod() : renderBoard();
    app.innerHTML = html;
  }

  function onField(e) {
    var id = e.target.id;
    if (!id) return;
    var value = e.target.value;
    if (id === 'min' || id === 'age') value = value.replace(/[^\d]/g, '');
    if (id === 'g') value = value.replace(/[^\d.\-]/g, '');
    if (id === 'q') S.q = value;
    else if (id === 'cat') S.cat = value;
    else if (id === 'chain') S.chain = value;
    else if (id === 'min') S.min = value;
    else if (id === 'g') S.growth = value;
    else if (id === 'age') S.age = value;
    else return;
    var pos = e.target.selectionStart;
    writeHash();
    render();
    var next = document.getElementById(id);
    if (next) {
      next.focus();
      if (pos != null && next.setSelectionRange) {
        var p = Math.min(pos, next.value.length);
        try { next.setSelectionRange(p, p); } catch (err) { /* number-like inputs */ }
      }
    }
  }

  app.addEventListener('input', onField);
  app.addEventListener('change', onField);
  app.addEventListener('click', function (e) {
    var open = e.target.closest('a[href^="#/p/"]');
    if (open && S.view === 'board') lastBoard = location.hash || '#/';
    var sortBtn = e.target.closest('[data-sort]');
    if (sortBtn) {
      var key = sortBtn.getAttribute('data-sort');
      if (S.sort === key) S.dir = -S.dir;
      else { S.sort = key; S.dir = (key === 'name' || key === 'category' || key === 'rank') ? 1 : -1; }
      writeHash();
      render();
      return;
    }
    var lsort = e.target.closest('[data-lsort]');
    if (lsort) {
      var lk = lsort.getAttribute('data-lsort');
      if (S.lsort === lk) S.ldir = -S.ldir;
      else { S.lsort = lk; S.ldir = lk === 'name' || lk === 'category' ? 1 : -1; }
      render();
      return;
    }
    var act = e.target.closest('[data-act]');
    if (act) {
      var name = act.getAttribute('data-act');
      if (name === 'wl') S.wl = !S.wl;
      if (name === 'clear') { S.q = ''; S.cat = ''; S.chain = ''; S.min = ''; S.growth = ''; S.age = ''; S.wl = false; }
      writeHash();
      render();
      return;
    }
    var tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a,button')) {
      if (S.view === 'board') lastBoard = location.hash || '#/';
      location.hash = tr.getAttribute('data-href');
    }
  });

  window.addEventListener('hashchange', function () {
    var prev = S.view;
    readHash();
    render();
    if (S.view !== prev) window.scrollTo(0, 0);
  });

  readHash();
  render();
})();
