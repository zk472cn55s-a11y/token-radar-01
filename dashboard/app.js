// Token Launch Radar — dashboard behaviour.
//
// The page is rendered entirely from window.RADAR_DATA (written next to
// board.json by main.ts as ../data.js). No network, no libraries: the board
// is a sortable, filterable table; each row opens a detail panel that
// recomputes the row's implied value in the page, from the same figures the
// model used, so a reader can check the ranking without trusting it.

(function () {
  'use strict';

  var data = window.RADAR_DATA;
  var root = document.getElementById('board');
  if (!data || !root) return;

  var rows = data.rows.slice();
  var floor = data.floor_usd;
  var state = { query: '', category: 'all', tier: 'all', sortKey: 'rank', sortDir: 1, selected: null };

  // ------------------------------------------------------------ formatting

  function usd(n) {
    if (n === null || n === undefined) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }

  function pct(x) {
    if (x === null || x === undefined) return '—';
    return (x > 0 ? '+' : '') + x.toFixed(1) + '%';
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ------------------------------------------------------------ filtering

  function visibleRows() {
    var q = state.query.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.tier === 'headline' && r.tvl_usd < floor) return false;
      if (state.tier === 'early' && r.tvl_usd >= floor) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      return true;
    });
    var key = state.sortKey;
    var dir = state.sortDir;
    out.sort(function (a, b) {
      var va = a[key];
      var vb = b[key];
      if (typeof va === 'string') return dir * (va < vb ? -1 : va > vb ? 1 : 0);
      return dir * ((va || 0) - (vb || 0));
    });
    return out;
  }

  // ------------------------------------------------------------ the board

  var tableBody;
  var countNode;
  var detailNode;

  function renderTable() {
    var list = visibleRows();
    countNode.textContent = list.length + ' of ' + rows.length + ' protocols shown';
    tableBody.textContent = '';
    list.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.tabIndex = 0;
      tr.setAttribute('data-selected', state.selected === r.slug ? 'true' : 'false');
      tr.addEventListener('click', function () { openDetail(r.slug); });
      tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') openDetail(r.slug); });

      var rank = el('td', 'num', '#' + r.rank);
      var nameCell = el('td');
      var nameBox = el('div', 'name');
      nameBox.appendChild(el('b', null, r.name));
      nameBox.appendChild(el('span', 'sub', r.slug + ' · ' + r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '')));
      nameCell.appendChild(nameBox);
      var cat = el('td', null, r.category);
      var tvl = el('td', 'num', usd(r.tvl_usd));
      var change = el('td', 'num ' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : ''), pct(r.change_7d));
      var impliedCell = el('td');
      var impliedBox = el('div', 'implied');
      var bar = el('span', 'bar');
      var fill = document.createElement('i');
      fill.style.width = Math.max(2, Math.round((r.implied_value_usd / rows[0].implied_value_usd) * 100)) + '%';
      bar.appendChild(fill);
      impliedBox.appendChild(bar);
      impliedBox.appendChild(el('span', 'num', usd(r.implied_value_usd)));
      impliedCell.appendChild(impliedBox);
      var age = el('td', 'num', r.age_days + 'd');
      var status = el('td');
      status.appendChild(el('span', 'status', 'pre-token'));

      [rank, nameCell, cat, tvl, change, impliedCell, age, status].forEach(function (c) { tr.appendChild(c); });
      tableBody.appendChild(tr);
    });
    if (list.length === 0) {
      var emptyTr = document.createElement('tr');
      var td = el('td', 'empty', 'No protocol matches the current filters.');
      td.colSpan = 8;
      emptyTr.appendChild(td);
      tableBody.appendChild(emptyTr);
    }
  }

  // ------------------------------------------------------------ detail

  function recompute(row) {
    var growthPct = Math.max(-60, Math.min(120, row.change_7d || 0));
    var growth = 1 + (growthPct / 100) * 0.5;
    var maturity = 0.6 + (Math.min(row.age_days, 1095) / 1095) * 0.4;
    var chains = 1 + 0.04 * Math.min(Math.max(row.chains.length - 1, 0), 5);
    return Math.max(1, Math.round(row.tvl_usd * 0.25 * growth * maturity * row.model.category_multiplier * chains));
  }

  function equationRow(label, value) {
    var line = el('div');
    line.appendChild(el('span', null, label));
    line.appendChild(el('b', null, value));
    return line;
  }

  function openDetail(slug) {
    state.selected = slug;
    var row = rows.find(function (r) { return r.slug === slug; });
    if (!row) return;
    detailNode.textContent = '';
    detailNode.hidden = false;

    var head = el('div', 'detail-head');
    var headText = el('div');
    headText.appendChild(el('span', 'sub', 'Rank #' + row.rank + ' · ' + row.category));
    headText.appendChild(el('h2', null, row.name));
    headText.appendChild(el('span', 'sub', row.slug));
    var closeBtn = el('button', 'close', 'Close');
    closeBtn.addEventListener('click', closeDetail);
    head.appendChild(headText);
    head.appendChild(closeBtn);
    detailNode.appendChild(head);

    var modelSection = el('section', 'detail-section');
    modelSection.appendChild(el('h3', null, 'Why this value'));
    var eq = el('div', 'equation');
    eq.appendChild(equationRow('TVL', usd(row.tvl_usd)));
    eq.appendChild(equationRow('Base multiple', '× ' + row.model.base_multiple.toFixed(2)));
    eq.appendChild(equationRow('Growth (' + pct(row.model.growth_pct) + ' / 7d)', '× ' + row.model.growth_multiplier.toFixed(4)));
    eq.appendChild(equationRow('Maturity (' + row.age_days + ' days)', '× ' + row.model.maturity_multiplier.toFixed(4)));
    eq.appendChild(equationRow('Category (' + row.category + ')', '× ' + row.model.category_multiplier.toFixed(2)));
    eq.appendChild(equationRow('Chains (' + row.chains.length + ')', '× ' + row.model.chain_multiplier.toFixed(2)));
    eq.appendChild(equationRow('Implied value', usd(row.implied_value_usd)));
    var check = recompute(row);
    eq.appendChild(equationRow('Recomputed on this page', usd(check) + (check === row.implied_value_usd ? ' — matches' : ' — differs')));
    modelSection.appendChild(eq);
    detailNode.appendChild(modelSection);

    var planSection = el('section', 'detail-section');
    planSection.appendChild(el('h3', null, 'Farm plan'));
    var list = el('ol', 'steps');
    row.farm_steps.forEach(function (step, i) {
      var li = el('li');
      li.appendChild(el('b', null, 'Step ' + (i + 1)));
      li.appendChild(document.createTextNode(step));
      list.appendChild(li);
    });
    planSection.appendChild(list);
    detailNode.appendChild(planSection);

    renderTable();
  }

  function closeDetail() {
    state.selected = null;
    detailNode.hidden = true;
    renderTable();
  }

  // ------------------------------------------------------------ page frame

  function sortButton(label, key) {
    var btn = el('button', null, label);
    btn.addEventListener('click', function () {
      if (state.sortKey === key) state.sortDir = -state.sortDir;
      else { state.sortKey = key; state.sortDir = key === 'name' || key === 'category' ? 1 : -1; }
      if (key === 'rank') state.sortDir = 1;
      renderTable();
    });
    return btn;
  }

  function build() {
    var shell = el('div', 'shell');

    var top = el('header', 'top');
    var brand = el('div', 'brand');
    brand.appendChild(el('span', 'mark'));
    brand.appendChild(el('span', 'brand-name', 'TOKEN LAUNCH RADAR'));
    var meta = el('div', 'top-meta');
    meta.appendChild(el('span', null, 'Snapshot ' + data.as_of));
    meta.appendChild(el('span', null, data.protocol_count + ' protocols scanned'));
    meta.appendChild(el('span', null, 'Floor ' + usd(floor)));
    top.appendChild(brand);
    top.appendChild(meta);
    shell.appendChild(top);

    var lede = el('section', 'lede');
    var ledeText = el('div');
    ledeText.appendChild(el('h1', null, 'Pre-token protocols, ranked by the value a launch could carry.'));
    ledeText.appendChild(el('p', null, 'Every protocol in the sealed snapshot that has not launched a token is priced by one model — a quarter of TVL, tilted by growth, maturity, category and chain spread — and given a concrete farm plan. Protocols that already trade are set aside with their real market caps.'));
    var facts = el('div', 'facts');
    var above = rows.filter(function (r) { return r.tvl_usd >= floor; }).length;
    [['Board rows', rows.length], ['Watchlist covered', data.watchlist_count + ' / ' + data.watchlist_count],
     ['At or above the floor', above], ['Early radar below it', rows.length - above],
     ['Already trading', data.launched.length]].forEach(function (pair) {
      var fact = el('div', 'fact');
      fact.appendChild(el('span', null, pair[0]));
      fact.appendChild(el('b', null, String(pair[1])));
      facts.appendChild(fact);
    });
    lede.appendChild(ledeText);
    lede.appendChild(facts);
    shell.appendChild(lede);

    var controls = el('div', 'controls');
    var searchField = el('div', 'field');
    searchField.appendChild(el('label', null, 'Search'));
    var search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Name or slug';
    search.addEventListener('input', function () { state.query = search.value; renderTable(); });
    searchField.appendChild(search);
    controls.appendChild(searchField);

    var catField = el('div', 'field');
    catField.appendChild(el('label', null, 'Category'));
    var select = document.createElement('select');
    var allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'All categories';
    select.appendChild(allOpt);
    Array.from(new Set(rows.map(function (r) { return r.category; }))).sort().forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      select.appendChild(opt);
    });
    select.addEventListener('change', function () { state.category = select.value; renderTable(); });
    catField.appendChild(select);
    controls.appendChild(catField);

    var tabsField = el('div', 'field');
    tabsField.appendChild(el('label', null, 'Board'));
    var tabs = el('div', 'tabs');
    [['all', 'All'], ['headline', 'Above floor'], ['early', 'Early radar']].forEach(function (pair) {
      var btn = el('button', null, pair[1]);
      btn.setAttribute('aria-pressed', state.tier === pair[0] ? 'true' : 'false');
      btn.addEventListener('click', function () {
        state.tier = pair[0];
        tabs.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
        btn.setAttribute('aria-pressed', 'true');
        renderTable();
      });
      tabs.appendChild(btn);
    });
    tabsField.appendChild(tabs);
    controls.appendChild(tabsField);

    countNode = el('span', 'count');
    controls.appendChild(countNode);
    shell.appendChild(controls);

    var panel = el('section', 'panel');
    var wrap = el('div', 'table-wrap');
    var table = document.createElement('table');
    var thead = document.createElement('thead');
    var headRow = document.createElement('tr');
    [['Rank', 'rank'], ['Protocol', 'name'], ['Category', 'category'], ['TVL', 'tvl_usd'],
     ['7d change', 'change_7d'], ['Implied value', 'implied_value_usd'], ['Age', 'age_days'], ['Status', null]
    ].forEach(function (pair) {
      var th = document.createElement('th');
      if (pair[1]) th.appendChild(sortButton(pair[0], pair[1]));
      else th.textContent = pair[0];
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    tableBody = document.createElement('tbody');
    table.appendChild(tableBody);
    wrap.appendChild(table);
    panel.appendChild(wrap);
    shell.appendChild(panel);

    var modelPanel = el('section', 'panel model');
    modelPanel.appendChild(el('h2', null, 'The model'));
    modelPanel.appendChild(el('p', 'formula',
      'implied = max(1, round(TVL × 0.25 × growth × maturity × category × chains)) · growth = 1 + clamp(change_7d, −60, 120)/100 × 0.5 · maturity = 0.6 + min(age_days, 1095)/1095 × 0.4 · category: derivatives 1.30, trading 1.25, prediction 1.20, lending/CDP 1.10, staking/RWA/stable 1.00, yield/curators 0.90, bridges/wrappers 0.70 · chains = 1 + 0.04 × min(chains − 1, 5)'));
    shell.appendChild(modelPanel);

    detailNode = el('aside', 'detail');
    detailNode.hidden = true;
    shell.appendChild(detailNode);

    root.textContent = '';
    root.appendChild(shell);
    root.setAttribute('aria-busy', 'false');
    renderTable();
  }

  build();
})();
