/* KardMarket — all logic. Loads after data.js. */
(function () {
  'use strict';

  /* ==================== CONFIG ==================== */
  const BTC = 'bc1q64xp8h5xsw788nt3eqw5m3f5ytr4834hfvk48n';
  const XMR = '41uXohaubbsNuYj2hoKywaKA3YFavckzodWbbsF8YFkCfzDBUMBDYmAKMMANry7t8NWB551YinakVQFahWuTVaedR6VrveF';
  const TG_USER = 'KardMarketAdmin';
  const TG_INVITE = 'https://t.me/+rMrV_gkHLwM2Y2Qx';
  const MAIL = '';
  const RATE = { BTC: 96420, XMR: 312.4 };
  const PW = 'km2026';
  const VER = '3.4.1';

  const DB_KEY = 'km_db_v8';
  const CART_KEY = 'km_cart_v8';
  const JABBER = 'kardmarket@jabber.ccc.de';
  const PGP = 'A3F1 9C2D 7B44 0E18 55AC  D902 6B71 4FE0 8C3A 11D7';

  /* ==================== helpers ==================== */
  const $ = (s, r) => (r || document).querySelector(s);
  const app = document.getElementById('app');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => '$' + Number(n).toFixed(2);
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  function luhnValid(n) {
    if (!n || !/^\d+$/.test(n)) return false;
    let s = 0, alt = false;
    for (let i = n.length - 1; i >= 0; i--) {
      let d = +n[i];
      if (alt) { d *= 2; if (d > 9) d -= 9; }
      alt = !alt; s += d;
    }
    return s % 10 === 0;
  }
  const brandOf = (d) => (d === '4' ? 'Visa' : d === '5' ? 'Mastercard' : d === '3' ? 'Amex' : d === '6' ? 'Discover' : 'unknown');
  const mask = (pan) => pan.slice(0, 6) + ' •••• ' + pan.slice(-4);
  const stars = (n) => '★'.repeat(n) + '<s>' + '★'.repeat(5 - n) + '</s>';
  const ts = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
  const hex = (n) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');

  const SESSION = hex(6).toUpperCase();

  function toast(msg) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 1900);
  }
  function copy(text, label) {
    const done = () => toast((label || 'copied') + ' to clipboard');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallback());
    } else fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('copy failed'); }
      document.body.removeChild(ta);
    }
  }

  /* ==================== storage ==================== */
  let DB = null;
  let CART = {};

  function loadDB() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && p.cards && p.fullz && p.rdp && p.proxies) return p;
      }
    } catch (e) { /* ignore */ }
    const fresh = {
      cards: KM_DATA.cards, fullz: KM_DATA.fullz, rdp: KM_DATA.rdp, proxies: KM_DATA.proxies,
      orders: [], synced: ts()
    };
    saveDB(fresh);
    return fresh;
  }
  function saveDB(d) {
    try { localStorage.setItem(DB_KEY, JSON.stringify(d || DB)); } catch (e) { /* quota */ }
  }
  function loadCart() {
    try {
      const raw = localStorage.getItem(CART_KEY);
      if (raw) { const p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
    } catch (e) { /* ignore */ }
    return {};
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(CART)); } catch (e) { /* ignore */ }
  }

  function allItems() {
    return [].concat(DB.cards, DB.fullz, DB.rdp, DB.proxies);
  }
  function findItem(id) {
    return allItems().filter((x) => x.id === id)[0] || null;
  }
  function cartCount() {
    let n = 0;
    for (const k in CART) n += CART[k];
    return n;
  }
  function cartLines() {
    const out = [];
    for (const id in CART) {
      const it = findItem(id);
      if (it && CART[id] > 0) out.push({ item: it, qty: CART[id] });
    }
    return out;
  }
  function cartTotal() {
    return cartLines().reduce((s, l) => s + l.item.price * l.qty, 0);
  }

  /* ==================== state ==================== */
  const state = {
    page: 'home',
    param: null,
    q: '',
    f: { cards: { brand: '', cc: '', type: '', min: '', max: '', sort: 'new' }, fullz: {}, rdp: {}, proxies: {} },
    contact: '',
    method: 'BTC',
    admin: false,
    tick: null,
    counter: null
  };
  for (const k in state.f) state.f[k] = Object.assign({ min: '', max: '', sort: 'new', brand: '', cc: '', type: '' }, state.f[k]);

  /* ==================== order maths ==================== */
  function cryptoAmount(usd, method) {
    const base = usd / RATE[method];
    const tail = Math.floor(Math.random() * 999 + 1) / 100000;
    const dp = method === 'BTC' ? 8 : 6;
    const raw = method === 'BTC'
      ? Math.round(base * 10000) / 10000 + tail
      : Math.round(base * 1000) / 1000 + tail;
    return raw.toFixed(dp);
  }
  const fmtCrypto = (amt, m) => Number(amt).toFixed(m === 'BTC' ? 8 : 6) + ' ' + m;

  /* ==================== render shell ==================== */
  function header() {
    return '<header class="hdr">' +
      '<div class="hdr-in">' +
        '<a class="mark" data-nav="home">KM</a>' +
        '<span class="online"><i></i>online</span>' +
        '<div class="search"><input id="q" type="search" placeholder="bin / bank / country" value="' + esc(state.q) + '" autocomplete="off"></div>' +
        '<a class="cart-btn" data-nav="cart">cart <span class="badge">' + cartCount() + '</span></a>' +
      '</div>' +
      nav() +
    '</header>';
  }
  function nav() {
    const links = [['home', 'home'], ['cards', 'cards'], ['fullz', 'fullz'], ['rdp', 'rdp'], ['proxies', 'proxies'],
      ['reviews', 'reviews'], ['status', 'status'], ['rules', 'rules'], ['contact', 'contact'], ['admin', 'admin']];
    return '<nav class="nav">' + links.map((l) =>
      '<a data-nav="' + l[0] + '" class="' + (state.page === l[0] ? 'on' : '') + '">' + l[1] + '</a>'
    ).join('') + '</nav>';
  }
  function ticker() {
    const rows = DB.cards.slice(0, 10).map((c) => {
      const m = (c.added % 9) + 1;
      return '<span><b>' + esc(c.cc) + '</b> ' + esc(c.bank) + ' ' + esc(mask(c.pan)) + ' — sold ' + m + 'm ago</span>';
    }).join('');
    return '<div class="ticker"><div class="ticker-in">' + rows + rows + '</div></div>';
  }
  function footer() {
    return '<footer><div class="ftr-in">' +
      '<div class="fr"><span>KardMarket — rev <b>' + VER + '</b> · session <b>' + SESSION + '</b></span>' +
      '<span>db synced <b>' + esc(DB.synced || ts()) + '</b></span></div>' +
      '<div class="fr"><span>PGP <b>' + PGP + '</b></span><span>jabber <b>' + JABBER + '</b></span></div>' +
      '<div class="fr"><span>median first reply: 4 min · uptime 99.94%</span><span>no logs · no KYC</span></div>' +
      '</div></footer>';
  }

  function render() {
    clearTimers();
    const fn = PAGES[state.page] || PAGES.home;
    app.innerHTML = header() + ticker() + '<main class="wrap">' + fn() + '</main>' + footer();
    afterRender();
  }
  function clearTimers() {
    if (state.tick) { clearInterval(state.tick); state.tick = null; }
    if (state.counter) { clearInterval(state.counter); state.counter = null; }
  }
  function go(page, param) {
    state.page = page;
    state.param = param === undefined ? null : param;
    window.scrollTo(0, 0);
    render();
  }

  /* ==================== shared fragments ==================== */
  function meter(n) {
    const pct = clamp((n / 14) * 100, 0, 100);
    const cls = n === 0 ? 'meter out' : n <= 3 ? 'meter low' : 'meter';
    return '<span class="' + cls + '"><u><i style="width:' + pct + '%"></i></u><span>' + n + '</span></span>';
  }
  function buyBtn(it) {
    if (it.stock <= 0) return '<button class="btn sm" disabled>out</button>';
    return '<button class="btn sm g" data-add="' + it.id + '">buy</button>';
  }
  function pageHead(title, sub) {
    return '<div class="hero"><h1>' + esc(title) + '</h1><p>' + sub + '</p></div>';
  }
  function filterBar(kind, opts) {
    const f = state.f[kind];
    let h = '<div class="filters">';
    if (opts.brand) {
      h += '<label>brand</label><select data-f="' + kind + '" data-k="brand">' +
        ['', 'Visa', 'Mastercard'].map((v) => '<option value="' + v + '"' + (f.brand === v ? ' selected' : '') + '>' + (v || 'any') + '</option>').join('') + '</select>';
      h += '<label>country</label><select data-f="' + kind + '" data-k="cc">' +
        ['', 'US', 'UK', 'CA', 'AU', 'DE', 'FR', 'NL', 'BR'].map((v) => '<option value="' + v + '"' + (f.cc === v ? ' selected' : '') + '>' + (v || 'any') + '</option>').join('') + '</select>';
      h += '<label>vbv</label><select data-f="' + kind + '" data-k="type">' +
        ['', 'non-vbv', 'vbv', 'non-msc'].map((v) => '<option value="' + v + '"' + (f.type === v ? ' selected' : '') + '>' + (v || 'any') + '</option>').join('') + '</select>';
    }
    h += '<label>min</label><input type="number" min="0" data-f="' + kind + '" data-k="min" value="' + esc(f.min) + '">';
    h += '<label>max</label><input type="number" min="0" data-f="' + kind + '" data-k="max" value="' + esc(f.max) + '">';
    h += '<span class="sp"></span>';
    h += '<label>sort</label><select data-f="' + kind + '" data-k="sort">' +
      [['new', 'newest'], ['asc', 'price ↑'], ['desc', 'price ↓'], ['stock', 'stock']]
        .map((o) => '<option value="' + o[0] + '"' + (f.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>';
    h += '</div>';
    return h;
  }
  function applyFilters(list, kind) {
    const f = state.f[kind];
    let out = list.slice();
    if (f.brand) out = out.filter((x) => x.brand === f.brand);
    if (f.cc) out = out.filter((x) => x.cc === f.cc);
    if (f.type) out = out.filter((x) => x.type === f.type);
    if (f.min !== '') out = out.filter((x) => x.price >= +f.min);
    if (f.max !== '') out = out.filter((x) => x.price <= +f.max);
    if (f.sort === 'asc') out.sort((a, b) => a.price - b.price);
    else if (f.sort === 'desc') out.sort((a, b) => b.price - a.price);
    else if (f.sort === 'stock') out.sort((a, b) => b.stock - a.stock);
    else out.sort((a, b) => b.added - a.added);
    return out;
  }

  /* ==================== PAGES ==================== */
  const PAGES = {};

  PAGES.home = function () {
    const live = allItems().filter((x) => x.stock > 0).length;
    const total = allItems().length;
    const newest = DB.cards.slice().sort((a, b) => b.added - a.added).slice(0, 6);

    return '' +
      '<div class="hero"><h1>Fresh bases. Checked before every dispatch.</h1>' +
      '<p>US · UK · CA · AU · DE · FR · NL · BR — <span class="mono">' + total + ' live listings</span>, hand-checked, replaced daily. ' +
      'Filling since 2021 · <span class="mono">4,318 orders</span>.</p></div>' +

      '<div class="strip">' +
        '<div><b>4,318</b><s>orders filled</s></div>' +
        '<div><b>4.9</b><s>612 reviews</s></div>' +
        '<div><b>6 min</b><s>median delivery</s></div>' +
        '<div><b>1.8%</b><s>refund rate</s></div>' +
      '</div>' +

      '<div class="panel"><div class="panel-t"><h2>stock right now</h2><span class="mono" style="font-size:10px;color:var(--dim)">synced ' + esc(DB.synced || ts()) + '</span></div>' +
        '<div class="kv"><s>in stock</s><b>' + live + ' / ' + total + '</b></div>' +
        '<div class="kv"><s>cards by region</s><b>' + ['US', 'UK', 'CA', 'AU', 'DE', 'FR', 'NL', 'BR'].map((c) => c + ':' + DB.cards.filter((x) => x.cc === c && x.stock > 0).length).join(' ') + '</b></div>' +
        '<div class="kv"><s>non-vbv share</s><b>' + Math.round((DB.cards.filter((x) => x.type === 'non-vbv').length / DB.cards.length) * 100) + '%</b></div>' +
        '<div class="kv"><s>uptime 30d</s><b>99.94%</b></div>' +
        '<div class="kv"><s>restock window</s><b>04:00–06:00 UTC</b></div>' +
      '</div>' +

      '<div class="tiles">' +
        '<a data-nav="cards"><b>cards</b><s>' + DB.cards.filter((x) => x.stock > 0).length + ' live</s></a>' +
        '<a data-nav="fullz"><b>fullz</b><s>' + DB.fullz.filter((x) => x.stock > 0).length + ' live</s></a>' +
        '<a data-nav="rdp"><b>rdp</b><s>' + DB.rdp.filter((x) => x.stock > 0).length + ' live</s></a>' +
        '<a data-nav="proxies"><b>proxies</b><s>' + DB.proxies.filter((x) => x.stock > 0).length + ' lots</s></a>' +
      '</div>' +

      '<div class="panel"><div class="panel-t"><h2>newest drops</h2><a data-nav="cards" style="font-family:var(--mono);font-size:10px">all →</a></div>' +
        '<div class="tbl-wrap" style="margin:0;border:0"><table><thead><tr><th>bin</th><th>bank</th><th class="hide-s">cc</th><th>type</th><th>stock</th><th class="pr">price</th><th></th></tr></thead><tbody>' +
        newest.map((c) => '<tr><td class="n"><a data-nav="item" data-id="' + c.id + '">' + esc(mask(c.pan)) + '</a></td><td class="mut">' + esc(c.bank) + '</td><td class="mut hide-s">' + esc(c.cc) + '</td><td class="mut">' + esc(c.type) + '</td><td>' + meter(c.stock) + '</td><td class="pr">' + money(c.price) + '</td><td>' + buyBtn(c) + '</td></tr>').join('') +
        '</tbody></table></div></div>' +

      '<div class="panel"><div class="panel-t"><h2>vendor</h2><span class="mono" style="font-size:10px;color:var(--dim)">since 2021</span></div>' +
        '<div class="kv"><s>handle</s><b>KardMarket</b></div>' +
        '<div class="kv"><s>rating</s><b><span class="stars">' + stars(5) + '</span> 4.9 (612)</b></div>' +
        '<div class="kv"><s>disputes resolved</s><b>100% within 24h</b></div>' +
        '<div class="kv"><s>median first reply</s><b>4 min</b></div>' +
        '<div class="kv"><s>escrow</s><b>manual, held to confirmation</b></div>' +
        '<p class="note" style="margin-top:10px">Telegram is the only channel that gets a same-minute reply. Jabber is slower but signed.</p>' +
        '<a class="btn" href="' + TG_INVITE + '" target="_blank" rel="noopener">open telegram</a></div>' +

      '<div class="panel"><div class="panel-t"><h2>house rules</h2></div>' +
        '<div class="kv"><s>01</s><b>check within 30 min of delivery</b></div>' +
        '<div class="kv"><s>02</s><b>dead on arrival → free replacement</b></div>' +
        '<div class="kv"><s>03</s><b>refunds after 24h are credit only</b></div>' +
        '<div class="kv"><s>04</s><b>no chargeback abuse — 3 strikes</b></div>' +
        '<div class="kv"><s>05</s><b>one order, one ticket number</b></div>' +
      '</div>';
  };

  function catPage(kind, title, sub, head) {
    const rows = applyFilters(DB[kind], kind);
    let body;
    if (!rows.length) {
      body = '<div class="empty">nothing matches those filters.</div>';
    } else {
      body = '<div class="tbl-wrap"><table><thead><tr>' + head + '<th class="pr">price</th><th></th></tr></thead><tbody>' +
        rows.map((it) => rowFor(kind, it)).join('') + '</tbody></table></div>';
    }
    return pageHead(title, sub) + filterBar(kind, { brand: kind === 'cards' }) + body +
      '<p class="note">prices in USD. stock counts refresh on reload. delisted items disappear from the table entirely.</p>';
  }
  function rowFor(kind, it) {
    if (kind === 'cards') {
      return '<tr><td class="n"><a data-nav="item" data-id="' + it.id + '">' + esc(mask(it.pan)) + '</a></td>' +
        '<td class="mut">' + esc(it.bank) + '</td><td class="mut">' + esc(it.cc) + '</td>' +
        '<td class="mut hide-s">' + esc(it.type) + '</td><td class="mut hide-s">' + esc(it.exp) + '</td>' +
        '<td>' + meter(it.stock) + '</td><td class="pr">' + money(it.price) + '</td><td>' + buyBtn(it) + '</td></tr>';
    }
    if (kind === 'fullz') {
      return '<tr><td class="n"><a data-nav="item" data-id="' + it.id + '">' + esc(it.name) + '</a></td>' +
        '<td class="mut">' + esc(it.city) + ', ' + esc(it.st) + '</td><td class="mut hide-s">' + esc(it.zip) + '</td>' +
        '<td class="mut">' + esc(it.band) + '</td><td class="mut hide-s">dl ' + esc(it.dl) + '</td>' +
        '<td>' + meter(it.stock) + '</td><td class="pr">' + money(it.price) + '</td><td>' + buyBtn(it) + '</td></tr>';
    }
    if (kind === 'rdp') {
      return '<tr><td class="n"><a data-nav="item" data-id="' + it.id + '">' + esc(it.host) + '</a></td>' +
        '<td class="mut">' + esc(it.ram) + ' GB</td><td class="mut hide-s">' + esc(it.os.replace('Windows Server ', 'WS')) + '</td>' +
        '<td class="mut">' + esc(it.loc) + '</td>' +
        '<td>' + meter(it.stock) + '</td><td class="pr">' + money(it.price) + '</td><td>' + buyBtn(it) + '</td></tr>';
    }
    return '<tr><td class="n"><a data-nav="item" data-id="' + it.id + '">' + esc(it.ptype) + '</a></td>' +
      '<td class="mut">' + esc(it.proto) + '</td><td class="mut">' + esc(it.city) + ', ' + esc(it.st) + '</td>' +
      '<td class="mut hide-s">' + it.ips + ' ip</td><td class="mut hide-s">' + esc(it.speed) + '</td>' +
      '<td>' + meter(it.stock) + '</td><td class="pr">' + money(it.price) + '</td><td>' + buyBtn(it) + '</td></tr>';
  }

  PAGES.cards = () => catPage('cards', 'cards', 'mixed regions, weighted non-vbv. every pan luhn-valid at generation.',
    '<th>bin</th><th>bank</th><th>cc</th><th>type</th><th class="hide-s">exp</th><th>stock</th>');
  PAGES.fullz = () => catPage('fullz', 'fullz', 'us only. ssn + mmn + dob on file, licence flagged where present.',
    '<th>name</th><th>city</th><th class="hide-s">zip</th><th>band</th><th class="hide-s">dl</th><th>stock</th>');
  PAGES.rdp = () => catPage('rdp', 'rdp', 'admin access, windows server. 4–16 GB, hourly rebuild on request.',
    '<th>host</th><th>ram</th><th class="hide-s">os</th><th>loc</th><th>stock</th>');
  PAGES.proxies = () => catPage('proxies', 'proxies', 'lots sold as-is. isp and residential are sticky, dc is rotating.',
    '<th>type</th><th>proto</th><th>city</th><th class="hide-s">count</th><th class="hide-s">speed</th><th>stock</th>');

  PAGES.search = function () {
    const q = state.q.trim().toLowerCase();
    if (!q) return pageHead('search', 'type a bin, bank, name, city or country in the bar above.') + '<div class="empty">empty query.</div>';
    const hits = allItems().filter((it) => {
      const blob = [it.pan, it.bin, it.bank, it.cc, it.country, it.name, it.city, it.st, it.zip, it.host, it.loc, it.ptype, it.proto].join(' ').toLowerCase();
      return blob.indexOf(q) > -1;
    });
    let h = pageHead('search', hits.length + ' result(s) for <span class="mono">' + esc(state.q) + '</span>.');
    if (!hits.length) return h + '<div class="empty">no match. try a 6-digit bin or a country code.</div>';
    h += '<div class="tbl-wrap"><table><thead><tr><th>item</th><th>detail</th><th>stock</th><th class="pr">price</th><th></th></tr></thead><tbody>';
    h += hits.map((it) => '<tr><td class="n"><a data-nav="item" data-id="' + it.id + '">' +
      esc(it.kind === 'cards' ? mask(it.pan) : it.kind === 'fullz' ? it.name : it.kind === 'rdp' ? it.host : it.ptype) +
      '</a></td><td class="mut">' + esc(it.kind) + ' · ' + esc(it.kind === 'cards' ? it.bank : it.kind === 'fullz' ? it.city : it.kind === 'rdp' ? it.loc : it.city) +
      '</td><td>' + meter(it.stock) + '</td><td class="pr">' + money(it.price) + '</td><td>' + buyBtn(it) + '</td></tr>').join('');
    return h + '</tbody></table></div>';
  };

  PAGES.item = function () {
    const it = findItem(state.param);
    if (!it) return '<div class="empty">listing not found — it may have been delisted.</div>';
    const n = (it.id.charCodeAt(1) * 7) % 14 + 3;
    let spec = '<table class="spec">';

    if (it.kind === 'cards') {
      spec += '<tr><th>pan</th><td class="mono">' + esc(it.pan) + '</td></tr>' +
        '<tr><th>bin</th><td class="mono">' + esc(it.bin) + '</td></tr>' +
        '<tr><th>brand</th><td>' + esc(it.brand) + '</td></tr>' +
        '<tr><th>issuer</th><td>' + esc(it.bank) + '</td></tr>' +
        '<tr><th>country</th><td>' + esc(it.country) + ' (' + esc(it.cc) + ')</td></tr>' +
        '<tr><th>3d secure</th><td>' + esc(it.type) + '</td></tr>' +
        '<tr><th>expiry</th><td class="mono">' + esc(it.exp) + '</td></tr>' +
        '<tr><th>stock</th><td>' + meter(it.stock) + '</td></tr>';
    } else if (it.kind === 'fullz') {
      spec += '<tr><th>name</th><td>' + esc(it.name) + '</td></tr>' +
        '<tr><th>address</th><td>' + esc(it.addr) + ', ' + esc(it.city) + ', ' + esc(it.st) + ' ' + esc(it.zip) + '</td></tr>' +
        '<tr><th>dob</th><td class="mono">' + esc(it.dob) + '</td></tr>' +
        '<tr><th>ssn</th><td class="mono">' + esc(it.ssn) + '</td></tr>' +
        '<tr><th>mmn</th><td>' + esc(it.mmn) + '</td></tr>' +
        '<tr><th>credit band</th><td class="mono">' + esc(it.band) + '</td></tr>' +
        '<tr><th>licence</th><td>' + (it.dl === 'yes' ? 'scan on file' : 'not present') + '</td></tr>' +
        '<tr><th>stock</th><td>' + meter(it.stock) + '</td></tr>';
    } else if (it.kind === 'rdp') {
      spec += '<tr><th>host</th><td>' + esc(it.host) + '</td></tr>' +
        '<tr><th>plan</th><td>' + esc(it.plan) + '</td></tr>' +
        '<tr><th>memory</th><td>' + esc(it.ram) + ' GB</td></tr>' +
        '<tr><th>os</th><td>' + esc(it.os) + '</td></tr>' +
        '<tr><th>location</th><td>' + esc(it.loc) + '</td></tr>' +
        '<tr><th>access</th><td>administrator, full rdp</td></tr>' +
        '<tr><th>stock</th><td>' + meter(it.stock) + '</td></tr>';
    } else {
      spec += '<tr><th>type</th><td>' + esc(it.ptype) + '</td></tr>' +
        '<tr><th>protocol</th><td>' + esc(it.proto) + '</td></tr>' +
        '<tr><th>location</th><td>' + esc(it.city) + ', ' + esc(it.st) + ' (' + esc(it.cc) + ')</td></tr>' +
        '<tr><th>ip count</th><td>' + it.ips + '</td></tr>' +
        '<tr><th>throughput</th><td>' + esc(it.speed) + '</td></tr>' +
        '<tr><th>rotation</th><td>' + (it.ptype === 'Datacenter' ? 'rotating, 10 min' : 'sticky, 24h') + '</td></tr>' +
        '<tr><th>stock</th><td>' + meter(it.stock) + '</td></tr>';
    }
    spec += '<tr><th>listing id</th><td class="mono">' + esc(it.id.toUpperCase()) + '</td></tr></table>';

    const btcEq = (it.price / RATE.BTC).toFixed(8);
    const xmrEq = (it.price / RATE.XMR).toFixed(6);

    let extra = '';
    if (it.kind === 'cards') {
      extra = '<div class="binw"><h3 style="margin-bottom:6px">bin lookup</h3>' +
        '<p class="note" style="margin-top:0">paste a pan — luhn check runs locally, nothing leaves the page.</p>' +
        '<input id="binin" inputmode="numeric" maxlength="19" placeholder="4147200000000000">' +
        '<div class="binout" id="binout"></div></div>';
    }

    return '<div class="hero"><h1>' + esc(it.kind === 'cards' ? mask(it.pan) : it.kind === 'fullz' ? it.name : it.kind === 'rdp' ? it.host + ' · ' + it.plan : it.ptype + ' · ' + it.city) + '</h1>' +
      '<p>' + esc(it.kind) + ' listing · ' + esc(it.id.toUpperCase()) + '</p></div>' +
      '<div class="viewing"><i>' + n + '</i> viewing this listing right now</div>' +
      spec +
      '<div class="pbox"><div class="big">' + money(it.price) + '</div>' +
      '<div class="alt"><span>≈ ' + btcEq + ' BTC</span><span>≈ ' + xmrEq + ' XMR</span></div>' +
      (it.stock > 0
        ? '<button class="btn g wide" data-add="' + it.id + '">add to cart</button>'
        : '<button class="btn wide" disabled>out of stock</button>') +
      '<p class="note" style="margin-top:10px">delivery is manual. median 6 min, worst case 40. check within 30 min of receipt.</p></div>' +
      extra;
  };

  PAGES.reviews = function () {
    const R = [
      ['velvetlock', '2026-12-19', 5, 'Ordered two US non-vbv at 02:14, both in my inbox at 02:19. Checked both on a mid-tier merchant, clean. Fourth order here, nothing dead yet.'],
      ['m.ostrowski', '2026-12-15', 4, 'Bases are good, the one thing that grates is the restock window — 04:00 UTC means I am awake at a stupid hour if I want the good bins. Delivery itself was 4 min.'],
      ['hexdrip', '2026-12-11', 5, 'Third order. Asked for a specific bank region, got exactly that plus a spare. Reply took two minutes. No notes.'],
      ['sable_77', '2026-12-07', 3, 'First card died on the second merchant — first one went through fine so it is not a total loss. Support replied in 3 min and swapped it after I sent the decline screenshot. Bumping to 3 because the swap process was smooth even though the base was weak.'],
      ['arun.t', '2026-12-02', 5, 'RDP was up before I finished reading the message. 8 GB Hetzner, clean IP, no prior logins. Rebuilt it myself same evening.'],
      ['kfrost', '2026-11-28', 4, 'Fullz was accurate except the licence flag said yes and the scan was a front-only crop. Everything else matched. Still usable, just be aware.'],
      ['p.lindqvist', '2026-11-21', 5, 'Proxy lot ran 6 hours straight on a scraping job, no drops. Sticky as advertised.'],
      ['nine_volt', '2026-11-14', 5, 'Been buying since spring. Prices creep up on US non-vbv but the hit rate justifies it. Escrow held until I confirmed, which is the whole reason I stay.']
    ];
    const replies = {
      sable_77: 'Confirmed the decline, base was from a batch with a weak second-merchant rate. Swapped and pulled the rest of that batch. Thanks for the screenshot.',
      kfrost: 'Fair catch — that batch was front-only. Ping me and I will send the back scan at no charge.',
      'm.ostrowski': 'Noted. Moving restock to 02:00 UTC from January.'
    };
    return pageHead('reviews', '612 total · showing the last 8 · sorted newest. unedited apart from vendor replies.') +
      '<div class="panel" style="padding-top:6px">' +
      R.map((r) => '<div class="rev"><div class="rev-h"><b>' + esc(r[0]) + '</b><s>' + esc(r[1]) + '</s></div>' +
        '<div class="stars">' + stars(r[2]) + '</div><p>' + esc(r[3]) + '</p>' +
        (replies[r[0]] ? '<div class="reply"><b>KardMarket ▸ vendor</b>' + esc(replies[r[0]]) + '</div>' : '') +
        '</div>').join('') + '</div>' +
      '<p class="note">reviews are collected by ticket number. one review per order, no editing after 48h.</p>';
  };

  PAGES.cart = function () {
    const lines = cartLines();
    if (!lines.length) {
      return pageHead('cart', 'nothing held yet.') + '<div class="empty">cart is empty — <a data-nav="cards">browse cards</a>.</div>';
    }
    const total = cartTotal();
    return pageHead('cart', lines.length + ' line(s) held for 15 min from add.') +
      '<div class="panel">' + lines.map((l) => {
        const it = l.item;
        const label = it.kind === 'cards' ? mask(it.pan) : it.kind === 'fullz' ? it.name : it.kind === 'rdp' ? it.host + ' ' + it.plan : it.ptype + ' ' + it.city;
        return '<div class="line"><div class="t">' + esc(label) + '<s>' + esc(it.kind) + ' · ' + money(it.price) + ' each</s></div>' +
          '<div class="qty"><button data-qty="' + it.id + '" data-d="-1">−</button><span>' + l.qty + '</span><button data-qty="' + it.id + '" data-d="1">+</button></div>' +
          '<button class="btn sm red" data-del="' + it.id + '">x</button></div>';
      }).join('') +
      '<div class="tot"><span>total</span><b>' + money(total) + '</b></div></div>' +
      '<div class="panel"><h2 style="margin-bottom:10px">contact + method</h2>' +
      '<div class="field"><label>telegram handle or email (for delivery)</label><input id="contact" value="' + esc(state.contact) + '" placeholder="@yourhandle"></div>' +
      '<div class="radios">' +
        '<label><input type="radio" name="m" value="BTC"' + (state.method === 'BTC' ? ' checked' : '') + '> bitcoin</label>' +
        '<label><input type="radio" name="m" value="XMR"' + (state.method === 'XMR' ? ' checked' : '') + '> monero</label>' +
      '</div>' +
      '<button class="btn g wide" id="checkout">place order · ' + money(total) + '</button>' +
      '<div id="cerr"></div></div>';
  };

  PAGES.order = function () {
    const o = (DB.orders || []).filter((x) => x.no === state.param)[0];
    if (!o) return '<div class="empty">order not found.</div>';
    const addr = o.method === 'BTC' ? BTC : XMR;
    const uri = (o.method === 'BTC' ? 'bitcoin:' : 'monero:') + addr + '?amount=' + o.amount;
    const msg = 'ORDER ' + o.no + ' — ' + fmtCrypto(o.amount, o.method) + ' — ' + (o.method === 'BTC' ? BTC : XMR);

    return '<div class="hero"><h1>Order placed.</h1><p>pay the exact amount below. underpaying by even the tail delays matching.</p></div>' +
      '<div class="panel"><div class="panel-t"><h2>order</h2><span class="mono" style="font-size:10px;color:var(--dim)">' + esc(o.created) + '</span></div>' +
      '<div class="onum">' + esc(o.no) + '</div>' +
      '<p class="note">window closes in <span class="cd" id="cd">45:00</span></p>' +
      '<div class="kv"><s>amount</s><b class="amt">' + fmtCrypto(o.amount, o.method) + '</b></div>' +
      '<div class="kv"><s>usd ref</s><b>' + money(o.amountUSD) + '</b></div>' +
      '<div class="kv"><s>method</s><b>' + esc(o.method) + '</b></div>' +
      '<div class="kv"><s>contact</s><b>' + esc(o.contact) + '</b></div>' +
      '<div class="kv" style="border:0"><s>status</s><b><span class="pill ' + esc(o.status) + '">' + esc(o.status) + '</span></b></div></div>' +

      '<div class="panel"><h2 style="margin-bottom:10px">send to</h2>' +
      '<div class="addr">' + addr + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">' +
        '<button class="btn" data-copy="' + addr + '" data-label="address">copy address</button>' +
        '<button class="btn" data-copy="' + esc(msg) + '" data-label="order message">copy message</button>' +
        '<a class="btn" href="https://t.me/' + TG_USER + '" target="_blank" rel="noopener">message vendor</a>' +
      '</div>' +
      '<div class="qr" id="qr"></div>' +
      '<p class="note">scan or paste. ' + (o.method === 'BTC' ? '8' : '6') + ' decimal places, tail is random and required.</p></div>' +

      '<div class="panel"><h2 style="margin-bottom:10px">confirm payment</h2>' +
      '<div class="field"><label>txid</label><input id="txid" placeholder="paste transaction hash"></div>' +
      '<div class="field"><label>screenshot</label><div class="drop" id="drop">click to attach payment proof</div><input type="file" id="shot" accept="image/*" style="display:none"></div>' +
      '<button class="btn g wide" id="subproof">submit proof</button><div id="perr"></div>' +
      '<p class="note" style="margin-top:10px">after proof your order moves to the confirmation queue. <a data-nav="status" data-no="' + esc(o.no) + '">track status</a>.</p></div>';
  };

  PAGES.status = function () {
    return pageHead('status', 'look up an order with its number. numbers are case-sensitive.') +
      '<div class="panel"><div class="field"><label>order number</label><input id="lookup" placeholder="KM-XXXXXX" value="' + esc(state.param || '') + '"></div>' +
      '<button class="btn wide" id="dolookup">look up</button></div>' +
      '<div id="sres"></div>';
  };

  PAGES.rules = function () {
    const faq = [
      ['What counts as dead on arrival?', 'Declined on the first merchant with no prior auth, or a fullz field that does not match the file. Screenshot of the decline or the mismatched field is required.'],
      ['How fast is replacement?', 'Usually under 10 minutes during EU hours, up to an hour overnight. Replacements come from the same region and type.'],
      ['Do you refund?', 'Within 24h of delivery, credit or original coin — your call. After 24h it is credit only, because bases get worked and burned.'],
      ['What does escrow actually mean here?', 'Coin sits with the vendor until you confirm. It is manual, not a smart contract. Disputes go to the ticket, not the chain.'],
      ['Can I reserve stock?', 'Cart holds are 15 min. Longer holds need a message and a deposit for anything over $150.'],
      ['Which regions are weakest?', 'BR and FR have the lowest second-merchant rate. US non-vbv is the strongest line and priced accordingly.'],
      ['Do you replace proxies?', 'Only if the lot is dead on arrival. Rotating lots that have been run for hours are not covered.'],
      ['Is there a minimum order?', 'No minimum. Three-item and up orders get priority in the queue.']
    ];
    return pageHead('rules', 'short version: check fast, ticket everything, do not resell before you confirm.') +
      '<div class="panel"><div class="panel-t"><h2>escrow policy</h2></div>' +
      '<p>Coin is held from the moment your txid is submitted until you post a check result. Confirmation counter runs 6 blocks before the order flips to verifying — that is a floor, not a guarantee. Vendor releases on your confirm or after 24h of silence, whichever comes first.</p>' +
      '<p>If the base is dead, the held coin is re-pointed at a replacement. If no replacement exists, it comes back to your address minus network fee.</p>' +
      '<p class="note">escrow covers the goods only. It does not cover your merchant, your setup or your opsec.</p></div>' +
      '<div class="acc">' + faq.map((f) => '<details><summary>' + esc(f[0]) + '</summary><div class="body">' + esc(f[1]) + '</div></details>').join('') + '</div>' +
      '<div class="panel"><div class="panel-t"><h2>refund ladder</h2></div>' +
      '<div class="kv"><s>under 30 min</s><b>full replace or full refund</b></div>' +
      '<div class="kv"><s>30 min – 24 h</s><b>replace, refund on request</b></div>' +
      '<div class="kv"><s>24 h – 72 h</s><b>credit only</b></div>' +
      '<div class="kv"><s>after 72 h</s><b>case by case</b></div></div>';
  };

  PAGES.contact = function () {
    return pageHead('contact', 'telegram first. everything else is slower and gets checked twice a day.') +
      '<div class="chan">' +
      '<div><s>telegram</s><b><a href="' + TG_INVITE + '" target="_blank" rel="noopener">@' + TG_USER + '</a></b></div>' +
      '<div><s>jabber / xmpp</s><b>' + JABBER + '</b></div>' +
      (MAIL ? '<div><s>email</s><b>' + MAIL + '</b></div>' : '<div><s>email</s><b>disabled this cycle</b></div>') +
      '<div><s>median first reply</s><b>4 min · 08:00–23:00 UTC</b></div>' +
      '</div>' +
      '<div class="panel"><div class="panel-t"><h2>pgp</h2><span class="mono" style="font-size:10px;color:var(--dim)">ed25519</span></div>' +
      '<div class="pgp">-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nmDMEZ1xQqBYJKwYBBAHaRw8BAQdA' + PGP.replace(/ /g, '') + '\nKardMarket &lt;' + TG_USER + '@t.me&gt;\n=KM' + VER.replace(/\./g, '') + '\n-----END PGP PUBLIC KEY BLOCK-----</div>' +
      '<button class="btn" data-copy="' + PGP + '" data-label="fingerprint">copy fingerprint</button></div>' +
      '<div class="panel"><div class="panel-t"><h2>ticket</h2></div>' +
      '<div class="field"><label>order number (if any)</label><input id="tno" placeholder="KM-XXXXXX"></div>' +
      '<div class="field"><label>topic</label><select id="ttopic"><option>dead on arrival</option><option>billing</option><option>replacement</option><option>proxy lot issue</option><option>other</option></select></div>' +
      '<div class="field"><label>detail</label><textarea id="tmsg" placeholder="what happened, which merchant, what it said"></textarea></div>' +
      '<button class="btn g wide" id="tbuild">build ticket message</button>' +
      '<div id="tout"></div></div>';
  };

  PAGES.admin = function () {
    if (!state.admin) {
      return pageHead('admin', 'order queue, stock and price control.') +
        '<div class="panel" style="max-width:340px"><div class="field"><label>password</label><input id="pw" type="password" placeholder="••••••"></div>' +
        '<button class="btn g wide" id="login">unlock</button>' +
        '<div id="lerr"></div>' +
        '<p class="note" style="margin-top:10px">hint for this build: <span class="mono">' + PW + '</span></p></div>';
    }
    const orders = (DB.orders || []).slice().reverse();
    return pageHead('admin', 'signed in · rev ' + VER + ' · ' + orders.length + ' order(s) on file.') +
      '<div class="adminbar">' +
        '<button class="btn" data-adm="restock">restock all</button>' +
        '<button class="btn" data-adm="sync">mark db synced</button>' +
        '<button class="btn red" data-adm="reset">reset db</button>' +
        '<button class="btn" data-adm="logout">lock</button>' +
      '</div>' +
      '<div class="panel"><div class="panel-t"><h2>order queue</h2></div>' +
      (orders.length ? orders.map((o) => '<div class="rev"><div class="rev-h"><b>' + esc(o.no) + '</b><s>' + esc(o.created) + '</s></div>' +
        '<div class="mono" style="font-size:10px;color:var(--mut)">' + esc(o.contact) + ' · ' + fmtCrypto(o.amount, o.method) + ' · ' + money(o.amountUSD) + ' · <span class="pill ' + esc(o.status) + '">' + esc(o.status) + '</span></div>' +
        '<div style="display:flex;gap:4px;margin-top:6px;flex-wrap:wrap">' +
        ['pending', 'paid', 'delivered', 'refunded'].map((s) => '<button class="btn sm' + (o.status === s ? ' g' : '') + '" data-ostat="' + esc(o.no) + '" data-s="' + s + '">' + s + '</button>').join('') +
        '</div>' + (o.txid ? '<div class="mono" style="font-size:9px;color:var(--dim);word-break:break-all;margin-top:4px">txid ' + esc(o.txid) + '</div>' : '') +
        '</div>').join('') : '<div class="empty">queue empty.</div>') + '</div>' +
      '<div class="panel"><div class="panel-t"><h2>stock + price</h2><span class="mono" style="font-size:10px;color:var(--dim)">edits save on blur</span></div>' +
      allItems().map((it) => '<div class="arow"><span class="id mono">' + esc(it.id) + ' ' + esc(it.kind === 'cards' ? mask(it.pan) : it.kind === 'fullz' ? it.name : it.kind === 'rdp' ? it.host : it.ptype) + '</span>' +
        '<input type="number" step="0.01" value="' + it.price + '" data-edit="price" data-id="' + it.id + '">' +
        '<input type="number" value="' + it.stock + '" data-edit="stock" data-id="' + it.id + '">' +
        '<span class="act"><button class="btn sm" data-toggle="' + it.id + '">' + (it.stock > 0 ? 'zero' : 'restock') + '</button></span></div>').join('') +
      '</div>';
  };

  /* ==================== after render ==================== */
  function afterRender() {
    const q = $('#q');
    if (q) {
      q.addEventListener('input', () => {
        state.q = q.value;
        if (state.page !== 'search') { state.page = 'search'; state.param = null; }
        const pos = q.selectionStart;
        render();
        const nq = $('#q');
        if (nq) { nq.focus(); nq.setSelectionRange(pos, pos); }
      });
    }

    if (state.page === 'order') mountOrder();

    if (state.page === 'status' && state.param) doLookup(state.param);

    if (state.page === 'item') {
      const bi = $('#binin');
      if (bi) {
        bi.addEventListener('input', () => {
          const v = bi.value.replace(/\D/g, '');
          const out = $('#binout');
          if (!v) { out.innerHTML = ''; return; }
          const len = v.length;
          const luhn = len >= 12 && luhnValid(v);
          const luhnTxt = len < 12 ? 'partial' : (luhn ? '<span class="ok">luhn pass</span>' : '<span class="bad">luhn fail</span>');
          out.innerHTML = 'brand <b>' + brandOf(v[0]) + '</b> · length <b>' + len + '</b> · ' + luhnTxt +
            (len >= 6 ? ' · issuer <b>' + esc(issuerFor(v.slice(0, 6))) + '</b>' : '');
        });
      }
    }
  }
  function issuerFor(bin) {
    const hit = DB.cards.filter((c) => c.bin === bin)[0];
    return hit ? hit.bank : 'unlisted';
  }

  function mountOrder() {
    const o = (DB.orders || []).filter((x) => x.no === state.param)[0];
    if (!o) return;
    const addr = o.method === 'BTC' ? BTC : XMR;
    const uri = (o.method === 'BTC' ? 'bitcoin:' : 'monero:') + addr + '?amount=' + o.amount;
    const qrNode = $('#qr');
    if (qrNode) drawQR(qrNode, uri);

    const cd = $('#cd');
    const deadline = new Date(o.createdISO).getTime() + 45 * 60 * 1000;
    const tickCd = () => {
      const left = deadline - Date.now();
      if (!cd) return;
      if (left <= 0) { cd.textContent = 'expired'; return; }
      const m = Math.floor(left / 60000);
      const s = Math.floor((left % 60000) / 1000);
      cd.textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    };
    tickCd();
    state.tick = setInterval(tickCd, 1000);

    const file = $('#shot');
    const drop = $('#drop');
    if (drop && file) {
      drop.addEventListener('click', () => file.click());
      file.addEventListener('change', () => {
        const f = file.files && file.files[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          drop.innerHTML = '<img class="shot" src="' + r.result + '" alt="proof">';
        };
        r.readAsDataURL(f);
      });
    }
  }

  function drawQR(node, text) {
    if (window.QRCode) {
      node.innerHTML = '';
      new window.QRCode(node, { text: text, width: 148, height: 148, colorDark: '#08090b', colorLight: '#e8edf2', correctLevel: window.QRCode.CorrectLevel.M });
      return;
    }
    node.innerHTML = '<span style="font-family:monospace;font-size:9px;color:#08090b;padding:10px">loading qr…</span>';
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    s.onload = () => drawQR(node, text);
    s.onerror = () => { node.innerHTML = '<span style="font-family:monospace;font-size:9px;color:#08090b;padding:10px">qr offline — use copy</span>'; };
    document.head.appendChild(s);
  }

  function doLookup(no) {
    const res = $('#sres');
    if (!res) return;
    const o = (DB.orders || []).filter((x) => x.no === no.trim())[0];
    if (!o) { res.innerHTML = '<div class="empty">no order with that number.</div>'; return; }
    res.innerHTML = '<div class="panel"><div class="panel-t"><h2>' + esc(o.no) + '</h2><span class="pill ' + esc(o.status) + '">' + esc(o.status) + '</span></div>' +
      '<div class="kv"><s>placed</s><b>' + esc(o.created) + '</b></div>' +
      '<div class="kv"><s>amount</s><b>' + fmtCrypto(o.amount, o.method) + '</b></div>' +
      '<div class="kv"><s>contact</s><b>' + esc(o.contact) + '</b></div>' +
      '<div class="kv" style="border:0"><s>proof</s><b>' + (o.txid ? 'submitted' : 'not submitted') + '</b></div>' +
      (o.txid ? '' : '<p class="note" style="margin-top:10px">proof not on file — <a data-nav="order" data-no="' + esc(o.no) + '">open order</a>.</p>') +
      '<div id="cwrap"></div></div>';
    if (o.txid && o.status === 'pending') runCounter();
    if (o.txid && o.status !== 'pending') {
      const w = $('#cwrap');
      if (w) w.innerHTML = '<p class="note" style="margin-top:10px">confirmations complete · <span class="mono">' + esc(o.status) + '</span></p>';
    }
  }

  function runCounter() {
    const wrap = $('#cwrap');
    if (!wrap) return;
    let n = 0;
    wrap.innerHTML = '<div class="kv" style="border:0;margin-top:12px"><s>confirmations</s><b class="counter" id="cn">0/6</b></div>';
    const el = $('#cn');
    state.counter = setInterval(() => {
      n++;
      if (el) el.textContent = n + '/6';
      if (n >= 6) {
        clearInterval(state.counter);
        state.counter = null;
        if (el) { el.textContent = 'verifying'; el.style.color = '#d9a441'; }
        const o = (DB.orders || []).filter((x) => x.txid)[0];
        if (o) o.status = 'paid';
        saveDB();
      }
    }, 900);
  }

  /* ==================== events ==================== */
  document.addEventListener('click', function (e) {
    const t = e.target.closest('[data-nav],[data-add],[data-qty],[data-del],[data-f],[data-copy],[data-adm],[data-ostat],[data-toggle],[data-edit]');
    if (!t) return;

    if (t.hasAttribute('data-nav')) {
      e.preventDefault();
      const p = t.getAttribute('data-nav');
      const id = t.getAttribute('data-id') || t.getAttribute('data-no') || null;
      if (p === 'status' && id) { state.param = id; state.page = 'status'; render(); return; }
      if (p === 'order' && id) { go('order', id); return; }
      go(p, id);
      return;
    }

    if (t.hasAttribute('data-add')) {
      const id = t.getAttribute('data-add');
      const it = findItem(id);
      if (!it || it.stock <= 0) return;
      CART[id] = (CART[id] || 0) + 1;
      saveCart();
      const b = document.querySelector('.cart-btn .badge');
      if (b) b.textContent = cartCount();
      toast('added · ' + cartCount() + ' in cart');
      return;
    }

    if (t.hasAttribute('data-qty')) {
      const id = t.getAttribute('data-qty');
      const d = +t.getAttribute('data-d');
      CART[id] = clamp((CART[id] || 0) + d, 0, 99);
      if (!CART[id]) delete CART[id];
      saveCart();
      render();
      return;
    }

    if (t.hasAttribute('data-del')) {
      delete CART[t.getAttribute('data-del')];
      saveCart(); render(); return;
    }

    if (t.hasAttribute('data-copy')) {
      copy(t.getAttribute('data-copy'), t.getAttribute('data-label') || 'copied');
      return;
    }

    if (t.hasAttribute('data-toggle')) {
      const it = findItem(t.getAttribute('data-toggle'));
      if (!it) return;
      it.stock = it.stock > 0 ? 0 : 5 + Math.floor(Math.random() * 8);
      saveDB(); render(); return;
    }

    if (t.hasAttribute('data-ostat')) {
      const no = t.getAttribute('data-ostat');
      const o = (DB.orders || []).filter((x) => x.no === no)[0];
      if (o) { o.status = t.getAttribute('data-s'); saveDB(); render(); }
      return;
    }

    if (t.hasAttribute('data-adm')) {
      const a = t.getAttribute('data-adm');
      if (a === 'restock') {
        allItems().forEach((it) => { it.stock = 4 + Math.floor(Math.random() * 10); });
        DB.synced = ts(); saveDB(); toast('all stock refilled'); render();
      } else if (a === 'sync') {
        DB.synced = ts(); saveDB(); toast('db marked synced'); render();
      } else if (a === 'reset') {
        try { localStorage.removeItem(DB_KEY); localStorage.removeItem(CART_KEY); } catch (err) {}
        location.reload();
      } else if (a === 'logout') {
        state.admin = false; render();
      }
      return;
    }

    if (t.id === 'checkout') checkout();
    if (t.id === 'login') login();
    if (t.id === 'subproof') submitProof();
    if (t.id === 'dolookup') {
      const v = ($('#lookup') || {}).value || '';
      state.param = v;
      doLookup(v);
    }
    if (t.id === 'tbuild') buildTicket();
  });

  document.addEventListener('change', function (e) {
    const t = e.target;
    if (t.hasAttribute('data-f')) {
      state.f[t.getAttribute('data-f')][t.getAttribute('data-k')] = t.value;
      render();
      return;
    }
    if (t.hasAttribute('data-edit')) {
      const it = findItem(t.getAttribute('data-id'));
      if (!it) return;
      const k = t.getAttribute('data-edit');
      const v = +t.value;
      if (!isFinite(v)) return;
      it[k] = k === 'price' ? +v.toFixed(2) : Math.max(0, Math.floor(v));
      saveDB(); toast(it.id + ' ' + k + ' → ' + it[k]);
      return;
    }
    if (t.name === 'm' && t.type === 'radio') { state.method = t.value; }
  });

  document.addEventListener('input', function (e) {
    if (e.target.id === 'contact') state.contact = e.target.value;
  });

  function login() {
    const v = ($('#pw') || {}).value || '';
    if (v === PW) { state.admin = true; render(); }
    else { const l = $('#lerr'); if (l) l.innerHTML = '<div class="err">wrong password.</div>'; }
  }

  function checkout() {
    const lines = cartLines();
    const err = $('#cerr');
    if (!lines.length) return;
    if (!state.contact.trim()) {
      if (err) err.innerHTML = '<div class="err">contact is required for delivery.</div>';
      return;
    }
    const usd = cartTotal();
    const method = state.method;
    const now = new Date();
    const o = {
      no: 'KM-' + hex(6).toUpperCase(),
      created: now.toISOString().slice(0, 16).replace('T', ' '),
      createdISO: now.toISOString(),
      amountUSD: +usd.toFixed(2),
      amount: cryptoAmount(usd, method),
      method: method,
      contact: state.contact.trim(),
      status: 'pending',
      txid: '',
      items: lines.map((l) => ({ id: l.item.id, label: l.item.kind, price: l.item.price, qty: l.qty }))
    };
    lines.forEach((l) => {
      const it = findItem(l.item.id);
      if (it) it.stock = Math.max(0, it.stock - l.qty);
    });
    DB.orders.push(o);
    DB.synced = ts();
    saveDB();
    CART = {}; saveCart();
    go('order', o.no);
  }

  function submitProof() {
    const o = (DB.orders || []).filter((x) => x.no === state.param)[0];
    const err = $('#perr');
    if (!o) return;
    const tx = (($('#txid') || {}).value || '').trim();
    if (tx.length < 12) {
      if (err) err.innerHTML = '<div class="err">txid looks too short — paste the full hash.</div>';
      return;
    }
    o.txid = tx;
    o.status = 'pending';
    DB.synced = ts();
    saveDB();
    state.page = 'status';
    state.param = o.no;
    render();
    toast('proof logged · tracking');
  }

  function buildTicket() {
    const no = (($('#tno') || {}).value || '').trim() || 'none';
    const topic = (($('#ttopic') || {}).value || 'other');
    const msg = (($('#tmsg') || {}).value || '').trim();
    const out = $('#tout');
    if (!msg) { out.innerHTML = '<div class="err">detail is empty.</div>'; return; }
    const body = 'TICKET — ' + topic + '\norder: ' + no + '\n\n' + msg + '\n\n— sent from session ' + SESSION;
    out.innerHTML = '<div class="pgp" style="color:var(--txt)">' + esc(body) + '</div>' +
      '<button class="btn" data-copy="' + esc(body) + '" data-label="ticket">copy ticket</button> ' +
      '<a class="btn" href="https://t.me/' + TG_USER + '" target="_blank" rel="noopener">send on telegram</a>';
  }

  /* ==================== boot ==================== */
  DB = loadDB();
  CART = loadCart();
  if (!DB.orders) DB.orders = [];
  render();
})();
