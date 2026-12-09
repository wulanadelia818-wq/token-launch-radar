(function () {
  'use strict';
  var R = window.RADAR;
  var B = R.backtest;
  var $ = function (id) { return document.getElementById(id); };
  var state = { sort: 'rank', dir: 1, selected: null };

  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  }
  function pct(v) {
    if (v === null || v === undefined) return '<span class="empty">n/a</span>';
    return '<span class="' + (v >= 0 ? 'pos' : 'neg') + '">' + (v >= 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  function summary() {
    var rows = R.rows;
    var total = rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
    var wl = rows.filter(function (r) { return r.watchlist; }).length;
    var cards = [
      [rows.length, 'protocols ranked, none with a token'],
      [wl, 'on the watchlist (TVL at or above ' + money(R.floor_usd) + ')'],
      [money(total), 'combined implied value of the board'],
      [B.median_factor.toFixed(1) + 'x', 'typical miss of the model on ' + B.n + ' tokened protocols, ' + Math.round(B.within_3x * 100) + '% within 3x']
    ];
    $('cards').innerHTML = cards.map(function (c) { return '<div class="card"><b>' + esc(c[0]) + '</b><span>' + esc(c[1]) + '</span></div>'; }).join('');
    $('asof').textContent = 'Snapshot ' + R.as_of + ' / ' + R.source;
  }

  function evidence() {
    $('method').textContent = 'Protocols that already trade show what the market pays for a given TVL. The model fits market cap against TVL on all ' + B.n + ' of them and applies the line to each protocol with no token. Every row carries the range that the check below earned, not a made-up band.';
    $('formula').textContent = 'ln(implied) = ' + R.model.a + ' + ' + R.model.b + ' x ln(TVL / $100M)';
    var gain = B.category_median_abs_log_error - B.tvl_only_median_abs_log_error;
    $('findings').innerHTML = [
      'Value grows slower than TVL: elasticity ' + B.elasticity + ', so double the TVL is about ' + Math.round((Math.pow(2, B.elasticity) - 1) * 100) + '% more value, not 100%.',
      'Rank correlation with real market caps, each protocol left out of its own fit: ' + B.spearman + '. TVL alone explains part of the story, so ranges are wide.',
      'A category premium was tried and ' + (B.variant === 'tvl+category' ? 'kept' : 'dropped') + ': median error ' + B.category_median_abs_log_error + ' with it against ' + B.tvl_only_median_abs_log_error + ' without it (log units' + (gain > 0 ? ', worse with it' : '') + ').',
      'Age, number of chains and 7-day change were tested too and did not cut the error, so they are shown but not priced in.'
    ].map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
  }

  function scatter() {
    var pts = B.points;
    var lo = Infinity, hi = -Infinity;
    pts.forEach(function (p) {
      lo = Math.min(lo, p.predicted, p.actual);
      hi = Math.max(hi, p.predicted, p.actual);
    });
    var l0 = Math.log10(lo) - 0.1, l1 = Math.log10(hi) + 0.1;
    var W = 560, H = 230, pad = 34;
    function X(v) { return pad + (Math.log10(v) - l0) / (l1 - l0) * (W - pad - 10); }
    function Y(v) { return H - pad - (Math.log10(v) - l0) / (l1 - l0) * (H - pad - 10); }
    var s = '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="none"/>';
    s += '<line x1="' + X(Math.pow(10, l0)) + '" y1="' + Y(Math.pow(10, l0)) + '" x2="' + X(Math.pow(10, l1)) + '" y2="' + Y(Math.pow(10, l1)) + '" stroke="#8b98a7" stroke-dasharray="4 4"/>';
    for (var e = Math.ceil(l0); e <= Math.floor(l1); e++) {
      s += '<text x="' + (X(Math.pow(10, e)) - 8) + '" y="' + (H - 18) + '" class="ax">1e' + e + '</text>';
      s += '<text x="2" y="' + (Y(Math.pow(10, e)) + 3) + '" class="ax">1e' + e + '</text>';
    }
    pts.forEach(function (p) {
      s += '<circle cx="' + X(p.predicted).toFixed(1) + '" cy="' + Y(p.actual).toFixed(1) + '" r="2.6" fill="#3fb6a8" fill-opacity="0.75"><title>' + esc(p.name) + ': model ' + money(p.predicted) + ', real ' + money(p.actual) + '</title></circle>';
    });
    $('scatter').innerHTML = s;
  }

  function options() {
    var cats = {}, chains = {};
    R.rows.forEach(function (r) {
      cats[r.category] = 1;
      r.chains.forEach(function (c) { chains[c] = 1; });
    });
    $('cat').innerHTML = '<option value="">All categories</option>' + Object.keys(cats).sort().map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
    $('chain').innerHTML = '<option value="">All chains</option>' + Object.keys(chains).sort().map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
  }

  function visible() {
    var q = $('q').value.trim().toLowerCase();
    var cat = $('cat').value, chain = $('chain').value, wl = $('wl').checked;
    var list = R.rows.filter(function (r) {
      return (!q || r.name.toLowerCase().indexOf(q) >= 0 || r.slug.indexOf(q) >= 0) &&
        (!cat || r.category === cat) && (!chain || r.chains.indexOf(chain) >= 0) && (!wl || r.watchlist);
    });
    var k = state.sort, d = state.dir;
    list.sort(function (a, b) {
      var x = a[k], y = b[k];
      if (x === null || x === undefined) x = -Infinity;
      if (y === null || y === undefined) y = -Infinity;
      if (typeof x === 'string') return d * x.localeCompare(y);
      return d * (x - y);
    });
    return list;
  }

  function draw() {
    var list = visible();
    $('count').textContent = list.length + ' of ' + R.rows.length + ' shown';
    $('rows').innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="sel"' : '') + '>' +
        '<td>' + r.rank + '</td>' +
        '<td>' + esc(r.name) + (r.watchlist ? '<span class="tag wl">watchlist</span>' : '') + '</td>' +
        '<td>' + esc(r.category) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td class="num rng">' + money(r.low_usd) + ' to ' + money(r.high_usd) + '</td></tr>';
    }).join('');
  }

  function detail(slug) {
    var r = R.rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    state.selected = slug;
    $('detail').innerHTML =
      '<h2>' + esc(r.name) + '</h2>' +
      '<div class="big">' + money(r.implied_value_usd) + ' <span class="empty">implied, rank ' + r.rank + '</span></div>' +
      '<dl>' +
      '<dt>80% range</dt><dd>' + money(r.low_usd) + ' to ' + money(r.high_usd) + '</dd>' +
      '<dt>Category</dt><dd>' + esc(r.category) + '</dd>' +
      '<dt>Chains</dt><dd>' + esc(r.chains.join(', ')) + '</dd>' +
      '<dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd>' +
      '<dt>7-day TVL change</dt><dd>' + pct(r.change_7d) + '</dd>' +
      '<dt>Age</dt><dd>' + (r.age_days === null ? 'unknown' : r.age_days + ' days') + '</dd>' +
      '</dl>' +
      '<h2>How to farm it</h2><ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    draw();
  }

  document.addEventListener('click', function (e) {
    var tr = e.target.closest ? e.target.closest('tbody tr') : null;
    if (tr) { detail(tr.getAttribute('data-slug')); return; }
    var th = e.target.closest ? e.target.closest('th') : null;
    if (th) {
      var key = th.getAttribute('data-key');
      state.dir = state.sort === key ? -state.dir : (key === 'name' || key === 'category' || key === 'rank' ? 1 : -1);
      state.sort = key;
      draw();
    }
  });
  ['q', 'cat', 'chain', 'wl'].forEach(function (id) { $(id).addEventListener('input', draw); });

  summary();
  evidence();
  scatter();
  options();
  draw();
  detail(R.rows[0].slug);
})();
