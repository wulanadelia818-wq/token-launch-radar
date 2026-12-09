(function () {
  'use strict';
  var R = window.RADAR;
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
      [rows.length, 'protocols ranked'],
      [wl, 'on the watchlist (TVL at or above ' + money(R.floor_usd) + ')'],
      [money(total), 'combined implied value'],
      [R.model.global_ratio.toFixed(2) + 'x', 'median market cap per $ of TVL, tokened peers']
    ];
    $('cards').innerHTML = cards.map(function (c) { return '<div class="card"><b>' + esc(c[0]) + '</b><span>' + esc(c[1]) + '</span></div>'; }).join('');
    $('asof').textContent = 'Snapshot ' + R.as_of + ' / ' + R.source;
    $('formula').textContent = 'implied = TVL x peer ratio x momentum x maturity x chain reach x ' + R.model.launch_discount;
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
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td></tr>';
    }).join('');
  }

  function detail(slug) {
    var r = R.rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    state.selected = slug;
    var cat = R.peers.filter(function (p) { return p.category === r.category; })[0];
    $('detail').innerHTML =
      '<h2>' + esc(r.name) + '</h2>' +
      '<div class="big">' + money(r.implied_value_usd) + ' <span class="empty">implied, rank ' + r.rank + '</span></div>' +
      '<dl>' +
      '<dt>Category</dt><dd>' + esc(r.category) + '</dd>' +
      '<dt>Chains</dt><dd>' + esc(r.chains.join(', ')) + '</dd>' +
      '<dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd>' +
      '<dt>Peer ratio used</dt><dd>' + r.peer_ratio + 'x (' + r.peers + ' tokened peers' + (cat ? ', median ' + cat.median_ratio + 'x' : '') + ')</dd>' +
      '<dt>Momentum factor</dt><dd>' + r.momentum + '</dd>' +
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
  options();
  draw();
  detail(R.rows[0].slug);
})();
