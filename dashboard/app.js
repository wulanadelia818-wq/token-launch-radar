(function () {
  'use strict';
  var R = window.RADAR;
  var B = R.backtest;
  var $ = function (id) { return document.getElementById(id); };
  var state = { sort: 'rank', dir: 1, selected: null };

  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(n >= 1e10 ? 0 : 2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + n;
  }
  function pct(v) {
    if (v === null || v === undefined) return '<span>n/a</span>';
    return '<span class="' + (v >= 0 ? 'pos' : 'neg') + '">' + (v >= 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  var lo = Infinity, hi = 0;
  R.rows.forEach(function (r) { lo = Math.min(lo, r.low_usd); hi = Math.max(hi, r.high_usd); });
  var L0 = Math.log(lo), L1 = Math.log(hi);
  function at(v) { return ((Math.log(v) - L0) / (L1 - L0) * 100).toFixed(2); }

  function brief() {
    var wl = R.rows.filter(function (r) { return r.watchlist; }).length;
    $('asof').textContent = 'Snapshot of ' + R.as_of;
    $('lede').textContent = 'Ranked by implied value at launch, from the largest down. Every row shows how wide the honest range is, and every protocol comes with the steps to farm it.';
    $('b-what').innerHTML = '<b>' + R.rows.length + ' protocols</b> with no token, ' + wl + ' of them at or above the ' + money(R.floor_usd) + ' watchlist floor. Implied value is what the market pays, on average, for a protocol of that size that already has a token.';
    $('b-trust').innerHTML = 'The model misses by <b>' + B.median_factor.toFixed(1) + 'x</b> on a typical protocol and lands within 3x only ' + Math.round(B.within_3x * 100) + '% of the time. Read each number as the middle of a wide range, drawn as a bar on every row.';
    $('b-do').innerHTML = '<b>Choose by range, not by rank.</b> Open a row for its farm steps, and spend only the gas and time that a small share of the range could repay.';
    $('axis').textContent = 'log scale ' + money(lo) + ' to ' + money(hi);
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
      var l = at(r.low_usd), h = at(r.high_usd), m = at(r.implied_value_usd);
      return '<tr tabindex="0" data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="sel" aria-selected="true"' : '') + '>' +
        '<td class="rk r">' + r.rank + '</td>' +
        '<td class="nm"><b>' + esc(r.name) + '</b>' + (r.watchlist ? '<span class="wl-mark" title="On the watchlist"></span>' : '') + '<small>' + esc(r.category) + '</small></td>' +
        '<td class="n r">' + money(r.tvl_usd) + '</td>' +
        '<td class="n big r">' + money(r.implied_value_usd) + '</td>' +
        '<td class="span"><div class="track" title="' + money(r.low_usd) + ' to ' + money(r.high_usd) + '">' +
        '<span class="band" style="left:' + l + '%;width:' + (h - l).toFixed(2) + '%"></span>' +
        '<span class="dot" style="left:' + m + '%"></span></div></td></tr>';
    }).join('');
    var ths = document.querySelectorAll('thead th');
    for (var i = 0; i < ths.length; i++) {
      ths[i].setAttribute('aria-sort', ths[i].getAttribute('data-key') === state.sort ? (state.dir === 1 ? 'ascending' : 'descending') : 'none');
    }
  }

  function detail(slug) {
    var r = R.rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    state.selected = slug;
    $('detail').innerHTML =
      '<p class="eyebrow">Rank ' + r.rank + ' of ' + R.rows.length + (r.watchlist ? ' / watchlist' : '') + '</p>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="value">' + money(r.implied_value_usd) + '</p>' +
      '<p class="rangeline">80% range ' + money(r.low_usd) + ' to ' + money(r.high_usd) + '</p>' +
      '<dl class="facts">' +
      '<dt>Category</dt><dd>' + esc(r.category) + '</dd>' +
      '<dt>Chains</dt><dd>' + esc(r.chains.slice(0, 4).join(', ')) + (r.chains.length > 4 ? ' and ' + (r.chains.length - 4) + ' more' : '') + '</dd>' +
      '<dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd>' +
      '<dt>TVL, 7 days</dt><dd>' + pct(r.change_7d) + '</dd>' +
      '<dt>Tracked for</dt><dd>' + (r.age_days === null ? 'unknown' : r.age_days + ' days') + '</dd>' +
      '</dl>' +
      '<h3>How to farm it</h3><ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    draw();
  }

  function evidence() {
    $('formula').textContent = 'ln(implied) = ' + R.model.a + ' + ' + R.model.b + ' x ln(TVL / $100M)';
    var worse = B.category_median_abs_log_error > B.tvl_only_median_abs_log_error;
    $('findings').innerHTML = [
      'Value grows slower than TVL. The fitted elasticity is ' + B.elasticity + ', so doubling TVL adds about ' + Math.round((Math.pow(2, B.elasticity) - 1) * 100) + '% to value, not 100%. A flat market cap per dollar of TVL overprices the biggest protocols.',
      'Each of the ' + B.n + ' tokened protocols was valued with itself left out. Rank correlation with the real market caps is ' + B.spearman + ': TVL explains part of the story, which is why the ranges are wide.',
      'A category premium was tried and ' + (B.variant === 'tvl+category' ? 'kept' : 'dropped') + ': median error ' + B.category_median_abs_log_error + ' with it against ' + B.tvl_only_median_abs_log_error + ' without it, in log units' + (worse ? ', so it made the model worse' : '') + '.',
      'Age, number of chains and 7-day TVL change did not cut the error either. They are shown on each row but not priced in.'
    ].map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
  }

  function scatter() {
    var pts = B.points, W = 560, H = 300, padL = 46, padB = 34, padT = 8, padR = 12;
    var a = Infinity, z = 0;
    pts.forEach(function (p) { a = Math.min(a, p.predicted, p.actual); z = Math.max(z, p.predicted, p.actual); });
    var l0 = Math.floor(Math.log10(a)), l1 = Math.ceil(Math.log10(z));
    function X(v) { return padL + (Math.log10(v) - l0) / (l1 - l0) * (W - padL - padR); }
    function Y(v) { return H - padB - (Math.log10(v) - l0) / (l1 - l0) * (H - padB - padT); }
    var s = '';
    for (var e = l0; e <= l1; e++) {
      var v = Math.pow(10, e);
      s += '<line class="grid" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/>';
      s += '<text class="ax" x="' + (padL - 6) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end">' + money(v) + '</text>';
      s += '<text class="ax" x="' + X(v).toFixed(1) + '" y="' + (H - 16) + '" text-anchor="middle">' + money(v) + '</text>';
    }
    s += '<text class="ax" x="' + padL + '" y="' + (H - 2) + '">model value, protocol left out</text>';
    s += '<line class="diag" x1="' + X(Math.pow(10, l0)).toFixed(1) + '" y1="' + Y(Math.pow(10, l0)).toFixed(1) + '" x2="' + X(Math.pow(10, l1)).toFixed(1) + '" y2="' + Y(Math.pow(10, l1)).toFixed(1) + '"/>';
    pts.forEach(function (p) {
      s += '<circle class="pt" cx="' + X(p.predicted).toFixed(1) + '" cy="' + Y(p.actual).toFixed(1) + '" r="3"><title>' + esc(p.name) + ': model ' + money(p.predicted) + ', real ' + money(p.actual) + '</title></circle>';
    });
    var big = pts.slice().sort(function (p, q) { return q.actual - p.actual; }).slice(0, 3);
    big.forEach(function (p) {
      s += '<text class="lbl" x="' + (X(p.predicted) + 6).toFixed(1) + '" y="' + (Y(p.actual) + 4).toFixed(1) + '">' + esc(p.name) + '</text>';
    });
    $('scatter').innerHTML = s;
  }

  function pick(tr) { if (tr) detail(tr.getAttribute('data-slug')); }
  document.addEventListener('click', function (e) {
    var tr = e.target.closest ? e.target.closest('tbody tr') : null;
    if (tr) { pick(tr); return; }
    var th = e.target.closest ? e.target.closest('th') : null;
    if (th && th.getAttribute('data-key')) {
      var key = th.getAttribute('data-key');
      state.dir = state.sort === key ? -state.dir : (key === 'name' || key === 'rank' ? 1 : -1);
      state.sort = key;
      draw();
    }
  });
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.matches && e.target.matches('tbody tr')) { e.preventDefault(); pick(e.target); }
  });
  ['q', 'cat', 'chain', 'wl'].forEach(function (id) { $(id).addEventListener('input', draw); });

  brief();
  options();
  draw();
  evidence();
  scatter();
  detail(R.rows[0].slug);
})();
