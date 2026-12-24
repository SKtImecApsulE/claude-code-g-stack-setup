import { createChart } from '/chart.js';

/* ---------- basics: every string reaches the page as text, never as HTML ---------- */
const h = (tag, props, ...kids) => {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'cls') el.className += ' ' + v;
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false)); return el;
};
/** Label/value pairs. Each one gets its own cell, so bare strings never run together. */
const kv = (...x) => h('div.kv', {}, x.flat(9).map((v) => h('span', {}, v)));
const root = document.getElementById('root');
const KEY = 'dalal-session', store = sessionStorage;
let S = null, lastInput = Date.now(), timers = [];
const DASH = '--';
const nf = (d) => new Intl.NumberFormat('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const N0 = nf(0), N2 = nf(2);
const p2 = (v) => (v === null || v === undefined ? DASH : N2.format(v));
const p0 = (v) => (v === null || v === undefined ? DASH : N0.format(v));
const qtyF = (v) => (v === null || v === undefined ? DASH : Number.isInteger(v) ? N0.format(v) : nf(3).format(v));
const sg = (v, d = 2) => (v === null || v === undefined ? DASH : (v > 0 ? '+' : '') + nf(d).format(v));
const pc = (v) => (v === null || v === undefined ? DASH : sg(v) + '%');
const dir = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const tone = (v, f = sg) => h('span', { cls: dir(v) }, f(v));
const istT = (t, o = { hour: '2-digit', minute: '2-digit', second: '2-digit' }) => (t ? new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false, ...o }) : DASH);
const LOGO = { kite: ['Z', 'Zerodha'], groww: ['G', 'Groww'] };
const bk = (b) => h('span.bk', { cls: b, title: LOGO[b][1], 'aria-label': LOGO[b][1] }, LOGO[b][0]);

async function call(path, body) {
  let r; const headers = { 'X-Session': store.getItem(KEY) || '' };
  if (body) headers['Content-Type'] = 'application/json';
  try { r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) }); }
  catch { throw new Error('The terminal program is not running. Start it again'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { store.removeItem(KEY); gate(); throw Object.assign(new Error('Locked'), { locked: true }); }
  if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed'), { kind: j.kind });
  return j;
}
function toast(text, bad, ms = 7000) { document.querySelector('.toast')?.remove(); const t = h('div.toast.msg', { cls: bad ? 'bad' : 'good', role: bad ? 'alert' : 'status' }, text); (document.querySelector('dialog[open]') || document.body).append(t); setTimeout(() => t.remove(), ms); }
const act = (fn) => async (e) => { e?.preventDefault?.(); const b = e?.submitter || (e?.currentTarget?.tagName === 'BUTTON' ? e.currentTarget : null); if (b) b.disabled = true; try { await fn(e); } catch (x) { if (!x.locked) toast(x.message, true); } finally { if (b) b.disabled = false; } };

/* ---------- lock screen ---------- */
async function gate(msg) {
  timers.forEach(clearInterval); timers = []; panels.forEach((p) => p.stop?.()); document.querySelectorAll('dialog').forEach((d) => d.remove());
  let hello; try { hello = await (await fetch('/api/hello')).json(); } catch { root.replaceChildren(h('div.gate', {}, h('p', {}, 'The terminal program is not running.'))); return; }
  const make = !hello.exists, pass = h('input', { type: 'password', autocomplete: make ? 'new-password' : 'current-password', required: true, id: 'pw', 'aria-label': 'Passphrase' });
  const again = make && h('input', { type: 'password', autocomplete: 'new-password', required: true, 'aria-label': 'Repeat passphrase', placeholder: 'Repeat it' });
  const err = h('div.msg.bad', { cls: msg ? '' : 'hide', role: 'alert' }, msg || '');
  root.replaceChildren(h('div.gate', {}, h('form', { onsubmit: async (e) => {
    e.preventDefault(); const b = e.submitter; if (b) b.disabled = true;
    try {
      if (make && pass.value !== again.value) throw new Error('The two passphrases do not match');
      const r = await fetch('/api/' + (make ? 'create' : 'unlock'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passphrase: pass.value }) }), j = await r.json();
      if (!r.ok) throw new Error(j.error); store.setItem(KEY, j.token); await start();
    } catch (x) { err.textContent = x.message; err.classList.remove('hide'); pass.select(); if (b) b.disabled = false; }
  } }, h('h1', {}, 'DALAL TERMINAL'),
  hello.demo && h('div.msg', {}, `Demo with invented companies and accounts. Passphrase: ${hello.demoPass}`),
  h('p', {}, make ? 'Create a passphrase. It encrypts your broker keys on this computer. It cannot be recovered: if you forget it, you delete the vault and enter the keys again.' : 'Enter your passphrase.'),
  pass, again, h('button.go', { type: 'submit' }, make ? 'CREATE VAULT' : 'UNLOCK'), err)));
  pass.focus();
}

/* ---------- functions (screens) ---------- */
const FN = {
  PORT: ['Portfolio, both brokers', port], POS: ['Open positions', pos], ORD: ['Orders today', ord], BAL: ['Funds and margin', bal], MF: ['Mutual funds', mf],
  ANLY: ['Portfolio analysis', anly], WL: ['Watchlist', wl], GP: ['Price chart', gp, 1], DES: ['Quote and depth', des, 1], CN: ['News and filings', cn],
  TRD: ['Order ticket', trd], BRK: ['Broker connections', brk], SET: ['Limits and security', set], HELP: ['Help', help],
};
const ALIAS = { PORTFOLIO: 'PORT', P: 'PORT', HOLDINGS: 'PORT', POSITIONS: 'POS', ORDERS: 'ORD', FUNDS: 'BAL', CHART: 'GP', G: 'GP', GIP: 'GP', Q: 'DES', QUOTE: 'DES', NEWS: 'CN', N: 'CN', TRADE: 'TRD', BROKER: 'BRK', LOGIN: 'BRK', SETTINGS: 'SET', RISK: 'ANLY', ANALYSIS: 'ANLY', WATCH: 'WL', H: 'HELP' };
let panels = [], active = 0, layout = 4, security = null;

class Panel {
  constructor(i) {
    this.i = i; this.sub = h('span.sub'); this.title = h('h2'); this.body = h('div.pb');
    this.el = h('section.panel', { onpointerdown: () => focusPanel(i) }, h('div.ph', { ondblclick: () => setLayout(layout === 1 ? 4 : 1) }, this.title, this.sub), this.body);
  }
  show(fn, arg = {}) {
    this.stop?.(); this.fn = fn; this.arg = arg; this.gen = (this.gen || 0) + 1; const gen = this.gen; let timer, dead = false;
    const symFn = FN[fn][2]; if (symFn && !arg.symbol) arg.symbol = security;
    this.title.replaceChildren(h('span.code', {}, `${this.i + 1}) ${fn} `), (arg.symbol ? arg.symbol + ' ' : '') + FN[fn][0]); this.sub.textContent = '';
    this.body.replaceChildren(h('div.pad.mute', {}, 'Loading...')); this.cleanup = null;
    this.stop = () => { dead = true; clearTimeout(timer); this.cleanup?.(); this.cleanup = null; };
    if (symFn && !arg.symbol) { this.body.replaceChildren(h('div.pad', {}, 'Type a share symbol in the command line, for example INFY ', h('span.amber', {}, fn), '.')); return; }
    const ctx = { p: this, arg, live: () => !dead && gen === this.gen, refresh: () => tick(true) };
    const tick = async (now) => {
      clearTimeout(timer); let every = 0;
      if (now || !document.hidden) {
        try { every = (await FN[fn][1](ctx)) || 0; } catch (e) { if (!ctx.live() || e.locked) return; this.sub.textContent = 'ERROR'; if (!ctx.drawn) this.body.replaceChildren(h('div.msg.bad', {}, e.message)); else toast(e.message, true); every = 30; }
        ctx.last = every;
      } else every = ctx.last;
      if (ctx.live() && every) timer = setTimeout(tick, every * 1000);
    };
    this.reload = () => tick(true); tick(true);
  }
  set(ctx, sub, ...kids) { if (!ctx.live()) return; ctx.drawn = true; this.sub.textContent = sub; const y = this.body.scrollTop, x = this.body.scrollLeft; this.body.replaceChildren(...kids.flat().filter(Boolean)); this.body.scrollTop = y; this.body.scrollLeft = x; }
}
const pace = () => (S?.market === 'CLOSED' ? 60 : 10);
function focusPanel(i) { active = i; panels.forEach((p, k) => p.el.classList.toggle('act', k === i)); }
function setLayout(n) { layout = n; const g = document.querySelector('.grid'); g.className = 'grid n' + n; panels.forEach((p, k) => p.el.classList.toggle('hide', n === 1 ? k !== active : n === 2 ? k !== active && k !== (active === 0 ? 1 : 0) : false)); }
/** Selecting a share updates open chart/quote panels, or opens a chart in the next panel. */
function select(symbol, from) {
  security = symbol; const linked = panels.filter((p) => FN[p.fn]?.[2]);
  if (linked.length) linked.forEach((p) => p.show(p.fn, { ...p.arg, symbol })); else panels[(from + 1) % panels.length].show('GP', { symbol });
}
const symBtn = (s, p, label = s) => (s ? h('button.lnk', { onclick: () => select(s, p.i), title: 'Chart and quote' }, label) : h('span', {}, label));

const seen = new Map();
function flashCell(id, v, el) { const o = seen.get(id); if (v !== null && o !== undefined && o !== v) el.classList.add(v > o ? 'flash-u' : 'flash-d'); if (v !== null) seen.set(id, v); return el; }
const sorts = {};
function table(id, cols, rows, redraw, empty = 'Nothing to show') {
  const s = sorts[id]; let list = rows;
  if (s) { const g = cols[s.c].v; list = [...rows].sort((a, b) => { const x = g(a), y = g(b); if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * s.d; }); }
  return h('table', {}, h('thead', {}, h('tr', {}, cols.map((c, i) => h('th', { cls: c.r ? 'r' : '', 'aria-sort': s?.c === i ? (s.d > 0 ? 'ascending' : 'descending') : null },
    c.v && redraw ? h('button', { onclick: () => { sorts[id] = { c: i, d: s?.c === i ? -s.d : c.r ? -1 : 1 }; redraw(); } }, c.t + (s?.c === i ? (s.d > 0 ? ' ▲' : ' ▼') : '')) : c.t)))),
  h('tbody', {}, list.length ? list.map((r) => h('tr', {}, cols.map((c) => h('td', { cls: c.r ? 'r' : '' }, c.f(r))))) : h('tr', {}, h('td.mute', { colSpan: cols.length }, empty))));
}
const kpi = (t, v, s) => h('div', {}, h('span', {}, t), h('b', {}, v), s && h('small', {}, s));
function notices(d, part) {
  const out = [];
  if (S && !S.brokers.kite.configured && !S.brokers.groww.configured) out.push(h('div.msg', {}, 'No broker connected yet. ', h('button', { onclick: () => run('BRK') }, 'Connect a broker')));
  for (const [id, s] of Object.entries(d.status)) {
    if (s.configured && !s.connected) out.push(h('div.msg.bad', {}, s.parts[part] ? `${s.label} is logged out. Its rows are from ${istT(s.parts[part])} and are not updating. ` : `${s.label} is logged out, so it is missing from these numbers. `, h('button', { onclick: () => run('BRK') }, 'Log in')));
    else if (s.errors[part]) out.push(h('div.msg.bad', {}, `${s.label}: ${s.errors[part]}${s.parts[part] ? `. Showing data from ${istT(s.parts[part])}` : '. Its rows are missing here'}`));
  }
  return out;
}

async function port({ p, live }) {
  const d = await call('portfolio'); if (!live()) return 0;
  const f = p.arg.broker, rows = d.holdings.filter((x) => !f || x.broker === f), t = f ? sum(rows) : d.totals;
  const draw = () => p.set(ctx, `as of ${istT(d.asOf)}`, notices(d, 'holdings'),
    d.liveNote && h('div.msg', {}, `${d.liveNote}. Groww shares use Zerodha's price or NSE's last close; see PRICE FROM.`),
    h('div.kpi', {}, kpi('CURRENT VALUE', '₹' + p0(t.value), t.unpriced ? `${t.unpriced} without a price left out` : `${t.count} holdings`), kpi('INVESTED', '₹' + p0(t.invested), t.noCost ? `${t.noCost} without a cost left out` : null),
      kpi('TOTAL P&L', tone(t.pnl, (v) => sg(v, 0)), pc(t.pnlPct)), kpi("DAY'S P&L", t.count && t.noDay === t.count ? DASH : tone(t.dayPnl, (v) => sg(v, 0)), t.noDay ? `${pc(t.dayPct)}, ${t.noDay} left out` : pc(t.dayPct))),
    h('div.row.seg.pad', {}, [[null, 'ALL'], ['kite', 'ZERODHA'], ['groww', 'GROWW']].map(([b, l]) => h('button', { 'aria-pressed': String((f || null) === b), onclick: () => p.show('PORT', { broker: b }) }, l))),
    table('port', [
      { t: '', f: (x) => bk(x.broker), v: (x) => x.broker }, { t: 'SHARE', v: (x) => x.symbol, f: (x) => [symBtn(x.nse || x.symbol, p, x.symbol), x.flags.map((y) => h('span.tag', {}, y))] },
      { t: 'QTY', r: 1, v: (x) => x.qty, f: (x) => qtyF(x.qty) }, { t: 'AVG', r: 1, v: (x) => x.avg, f: (x) => p2(x.avg) },
      { t: 'LAST', r: 1, v: (x) => x.ltp, f: (x) => flashCell(x.broker + x.symbol + x.product, x.ltp, h('span', {}, p2(x.ltp))) }, { t: 'DAY %', r: 1, v: (x) => x.dayPct, f: (x) => tone(x.dayPct, pc) }, { t: 'DAY P&L', r: 1, v: (x) => x.dayPnl, f: (x) => tone(x.dayPnl) },
      { t: 'VALUE', r: 1, v: (x) => x.value, f: (x) => p2(x.value) }, { t: 'P&L', r: 1, v: (x) => x.pnl, f: (x) => tone(x.pnl) }, { t: 'P&L %', r: 1, v: (x) => x.pnlPct, f: (x) => tone(x.pnlPct, pc) },
      { t: 'WGT', r: 1, v: (x) => x.value, f: (x) => (x.value && t.value ? nf(1).format((x.value / t.value) * 100) + '%' : DASH) }, { t: 'PRICE FROM', v: (x) => x.priceSource, f: (x) => h('span.mute', {}, x.priceSource || 'No price') },
    ], rows, draw, 'No holdings loaded'));
  const ctx = arguments[0]; draw(); return pace();
}
function sum(rows) {
  const t = { value: 0, invested: 0, pnl: 0, dayPnl: 0, count: rows.length, unpriced: 0, noCost: 0, noDay: 0 }; let pb = 0, db = 0;
  for (const x of rows) { x.value === null ? t.unpriced++ : (t.value += x.value); x.invested === null ? t.noCost++ : (t.invested += x.invested); if (x.pnl !== null) { t.pnl += x.pnl; pb += x.invested || 0; } if (x.dayPnl === null) t.noDay++; else { t.dayPnl += x.dayPnl; db += x.value - x.dayPnl; } }
  t.pnlPct = pb ? (t.pnl / pb) * 100 : null; t.dayPct = db ? (t.dayPnl / db) * 100 : null; return t;
}
async function pos(ctx) {
  const { p, live } = ctx, d = await call('portfolio'); if (!live()) return 0; const known = d.positions.filter((x) => x.pnl !== null), left = d.positions.length - known.length;
  const draw = () => p.set(ctx, `as of ${istT(d.asOf)}`, notices(d, 'positions'), h('div.kpi', {}, kpi('OPEN', String(d.positions.filter((x) => x.qty).length)), kpi('P&L', known.length ? tone(known.reduce((s, x) => s + x.pnl, 0)) : DASH, left ? `${left} without a price left out` : null)),
    table('pos', [{ t: '', f: (x) => bk(x.broker), v: (x) => x.broker }, { t: 'INSTRUMENT', v: (x) => x.symbol, f: (x) => (['NSE', 'BSE'].includes(x.exchange) && x.segment !== 'FNO' ? symBtn(x.symbol, p) : x.symbol) }, { t: 'EXCH', f: (x) => x.exchange }, { t: 'PRODUCT', f: (x) => x.product },
      { t: 'QTY', r: 1, v: (x) => x.qty, f: (x) => qtyF(x.qty) }, { t: 'AVG', r: 1, f: (x) => p2(x.avg) }, { t: 'LAST', r: 1, f: (x) => p2(x.ltp) }, { t: 'P&L', r: 1, v: (x) => x.pnl, f: (x) => tone(x.pnl) }, { t: 'PRICE FROM', f: (x) => h('span.mute', {}, x.priceSource || 'No price') }], d.positions, draw, 'No positions today'));
  draw(); return pace();
}
async function bal(ctx) {
  const d = await call('portfolio'); ctx.p.set(ctx, `as of ${istT(d.asOf)}`, notices(d, 'funds'), table('bal', [{ t: '', f: (x) => bk(x.broker) }, { t: 'SEGMENT', f: (x) => x.name }, { t: 'AVAILABLE', r: 1, f: (x) => p2(x.available) }, { t: 'CASH', r: 1, f: (x) => p2(x.cash) }, { t: 'USED', r: 1, f: (x) => p2(x.used) }, { t: 'COLLATERAL', r: 1, f: (x) => p2(x.collateral) }], d.funds, null, 'No funds loaded')); return pace() * 2;
}
async function mf(ctx) {
  const d = await call('portfolio'), r = d.mutualFunds, priced = r.filter((x) => x.value !== null), v = priced.reduce((s, x) => s + x.value, 0), g = priced.reduce((s, x) => s + x.pnl, 0);
  ctx.p.set(ctx, `as of ${istT(d.asOf)}`, notices(d, 'mutualFunds'), h('div.msg', {}, "Funds held through Zerodha Coin. Groww's API does not share mutual funds, so any you hold there are not shown."), h('div.kpi', {}, kpi('VALUE', '₹' + p0(v)), kpi('P&L', tone(g, (x) => sg(x, 0)))),
    table('mf', [{ t: 'FUND', f: (x) => x.name }, { t: 'UNITS', r: 1, f: (x) => qtyF(x.qty) }, { t: 'AVG NAV', r: 1, f: (x) => p2(x.avg) }, { t: 'NAV', r: 1, f: (x) => p2(x.ltp) }, { t: 'NAV DATE', f: (x) => x.navDate || DASH }, { t: 'VALUE', r: 1, f: (x) => p2(x.value) }, { t: 'P&L', r: 1, f: (x) => tone(x.pnl) }], r, null, 'No mutual funds')); return 300;
}
async function ord(ctx) {
  const { p, live } = ctx, d = await call('orders'); if (!live()) return 0;
  const draw = () => p.set(ctx, `as of ${istT(d.asOf)}`, Object.entries(d.errors).map(([b, e]) => h('div.msg.bad', {}, `${LOGO[b][1]}: ${e}`)),
    table('ord', [{ t: '', f: (x) => bk(x.broker) }, { t: 'TIME', v: (x) => x.time, f: (x) => (x.time || '').slice(11) || DASH }, { t: 'SIDE', v: (x) => x.side, f: (x) => h('span', { cls: x.side === 'BUY' ? 'up' : 'down' }, x.side) }, { t: 'INSTRUMENT', v: (x) => x.symbol, f: (x) => x.symbol }, { t: 'TYPE', f: (x) => `${x.type} ${x.product}` },
      { t: 'FILLED', r: 1, f: (x) => `${qtyF(x.filled)}/${qtyF(x.qty)}` }, { t: 'PRICE', r: 1, f: (x) => (x.price ? p2(x.price) : 'MKT') }, { t: 'AVG', r: 1, f: (x) => (x.avg ? p2(x.avg) : DASH) }, { t: 'STATUS', v: (x) => x.status, f: (x) => h('span', { title: x.note }, x.status) },
      { t: '', f: (x) => x.open && h('button', { onclick: act(async () => { if (!(await needArm())) return; if (!(await ask('Cancel order', `Cancel ${x.side} ${x.qty} ${x.symbol} at ${LOGO[x.broker][1]}?`, 'CANCEL ORDER', 'sell'))) return; await call('order/cancel', { broker: x.broker, id: x.id }); toast('Cancel sent. The status below is the broker\'s'); p.reload(); }) }, 'Cancel') }], d.rows, draw, 'No orders today'));
  draw(); return S?.market === 'CLOSED' ? 60 : 8;
}
const bars = (rows, f = (x) => nf(1).format(x.weight * 100) + '%') => { const m = Math.max(...rows.map((x) => x.weight)); return rows.map((x) => { const i = h('i'); i.style.width = (x.weight / m) * 100 + '%'; return h('div.bar', { title: `${x.name}: ₹${p0(x.value)}` }, h('span', {}, x.label || x.name), i, h('span.r', {}, f(x))); }); };
async function anly(ctx) {
  const { p } = ctx, d = await call('analysis'), k = d.risk; if (!d.total) { p.set(ctx, '', notices(d, 'holdings'), h('div.pad', {}, 'No priced holdings to analyse yet.')); return 20; }
  const pct = (v) => sg(v * 100, 1) + '%', movers = [...d.stocks].sort((a, b) => b.pnl - a.pnl), un = d.sectors.find((s) => s.name === 'Unclassified');
  const list = (r) => kv(r.flatMap((x) => [symBtn(x.nse, p, x.symbol), tone(x.pnl, (v) => sg(v, 0))]));
  p.set(ctx, `₹${p0(d.total)} across ${d.stocks.length} shares`, notices(d, 'holdings'), d.unpriced ? h('div.msg', {}, `${d.unpriced} holdings without a price are left out.`) : null, h('div.pad.cols', {},
    h('div', {}, h('h3', {}, 'SECTORS (NSE INDUSTRY)'), bars(d.sectors), un && h('p.mute', {}, 'Unclassified: not in the Nifty 500, so NSE\'s file gives no industry.')),
    h('div', {}, h('h3', {}, 'LARGEST HOLDINGS'), bars(d.stocks.slice(0, 10).map((x) => ({ ...x, label: x.symbol }))), kv('Top 5 weight', nf(1).format(d.top5 * 100) + '%', 'Behaves like this many equal holdings', nf(1).format(d.effective))),
    h('div', {}, h('h3', {}, 'GAINS, HIGHEST FIRST'), list(movers.filter((x) => x.pnl > 0).slice(0, 5)), h('h3', {}, 'LOSSES, LARGEST FIRST'), list(movers.filter((x) => x.pnl < 0).reverse().slice(0, 5))),
    h('div', {}, h('h3', {}, 'HELD AT BOTH BROKERS'), d.overlap.length ? kv(d.overlap.flatMap((x) => [symBtn(x.nse, p, x.symbol), `Z ₹${p0(x.brokers.kite)}  G ₹${p0(x.brokers.groww)}`])) : h('p.mute', {}, 'None')),
    h('div', {}, h('h3', {}, 'RISK, TODAY\'S MIX REPLAYED'), k.ready ? [kv('Yearly volatility', nf(1).format(k.vol * 100) + '%', 'Nifty 50 volatility', nf(1).format(k.niftyVol * 100) + '%', 'Beta to Nifty 50', p2(k.beta), 'Bad day (1 in 20)', pct(k.var95), `Worst day (${k.worstDate})`, pct(k.worst), 'Deepest fall', pct(k.drawdown), 'Period return', pct(k.ret), 'Nifty 50 return', pct(k.niftyRet)),
      h('p.mute', {}, `${k.sessions} sessions, ${k.from} to ${k.to}, covering ${nf(0).format(k.coverage * 100)}% of value. Past behaviour, not a forecast. Small bonus issues can distort it.`)] : h('p.mute', {}, `Loading NSE price history: ${d.progress ? `${d.progress.done}/${d.progress.total}` : 'starting'}. Needs 40 sessions.`))));
  return k.ready && d.progress?.complete ? 60 : 4;
}
async function wl(ctx) {
  const { p, live } = ctx, d = await call('watchlist'); if (!live()) return 0; if (p.body.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return 5;
  const inp = h('input', { placeholder: 'ADD SYMBOL', 'aria-label': 'Add symbol to watchlist', size: 14 });
  const draw = () => p.set(ctx, d.eodDate ? `last NSE file ${d.eodDate}` : '', h('form.row.pad', { onsubmit: act(async () => { await call('watchlist', { symbol: inp.value.trim() }); inp.blur(); p.reload(); }) }, inp, h('button', { type: 'submit' }, 'Add')),
    table('wl', [{ t: 'SHARE', v: (x) => x.symbol, f: (x) => symBtn(x.symbol, p) }, { t: 'NAME', v: (x) => x.name, f: (x) => h('span.mute', {}, x.name) }, { t: 'LAST', r: 1, v: (x) => x.ltp, f: (x) => flashCell('wl' + x.symbol, x.ltp, h('span', {}, p2(x.ltp))) }, { t: 'CHG', r: 1, v: (x) => x.change, f: (x) => tone(x.change) }, { t: 'CHG %', r: 1, v: (x) => x.pct, f: (x) => tone(x.pct, pc) }, { t: 'PRICE FROM', f: (x) => h('span.mute', {}, x.source || 'No price') },
      { t: '', f: (x) => h('button', { 'aria-label': `Remove ${x.symbol}`, onclick: act(async () => { await call('watchlist', { symbol: x.symbol, remove: true }); p.reload(); }) }, 'x') }], d.rows, draw, 'Empty. Add a share above'));
  draw(); return pace();
}
async function gp(ctx) {
  const { p, arg, live } = ctx, tf = arg.tf || '1D', d = await call(`candles?symbol=${encodeURIComponent(arg.symbol)}&tf=${tf}`); if (!live()) return 0;
  const busy = d.source !== 'Groww' && !d.progress?.complete;
  if (!ctx.chart) {
    ctx.read = h('span'); ctx.note = h('span.mute'); const box = h('div.cv');
    p.set(ctx, '', h('div.chart', {}, h('div.tb.row.seg', {}, ['5m', '15m', '1h', '1D', '1W'].map((t) => h('button', { 'aria-pressed': String(t === tf), onclick: () => p.show('GP', { ...arg, tf: t }) }, t)), h('button.buy', { onclick: () => run(`BUY ${arg.symbol}`) }, 'BUY'), h('button.sell', { onclick: () => run(`SELL ${arg.symbol}`) }, 'SELL'), ctx.read), h('div.tb', {}, ctx.note), box));
    ctx.chart = createChart(box, (c, a, b) => ctx.read.replaceChildren(istT(c.t, tf.endsWith('D') || tf.endsWith('W') ? { day: '2-digit', month: 'short', year: 'numeric' } : { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }), `  O ${p2(c.o)} H ${p2(c.h)} L ${p2(c.l)} C `, h('span', { cls: c.c >= c.o ? 'up' : 'down' }, p2(c.c)), c.v ? `  V ${p0(c.v)}` : '', '  ', h('span.amber', {}, `SMA20 ${p2(a)}`), '  ', h('span', { cls: 'sma50' }, `SMA50 ${p2(b)}`)));
    p.cleanup = () => ctx.chart.destroy();
  }
  p.sub.textContent = d.source;
  ctx.note.textContent = [d.note, busy && `Loading NSE history ${d.progress ? `${d.progress.done}/${d.progress.total}` : ''}`, d.adjusted?.length && `Earlier prices scaled for a likely split or bonus on ${d.adjusted.join(', ')}`, !d.candles.length && !busy && 'No price history found'].filter(Boolean).join('. ');
  if (d.candles.length) ctx.chart.set(d.candles, { intraday: !['1D', '1W'].includes(tf), label: `${arg.symbol} ${tf} candles, last close ${p2(d.candles.at(-1).c)}` });
  return busy ? 4 : ['1D', '1W'].includes(tf) ? 300 : 30;
}
async function des(ctx) {
  const { p, arg } = ctx, d = await call('quote?symbol=' + encodeURIComponent(arg.symbol)), q = d.quote || {}, inf = d.info;
  const side = (r, cls, l) => h('div', {}, h('h3', {}, l), kv(r.flatMap((x) => [qtyF(x.qty), h('span', { cls }, p2(x.price))])));
  p.set(ctx, d.source || 'no price', h('div.pad', {}, h('div.row', {}, h('b.amber', {}, `${d.symbol} ${d.exchange}`), h('span', {}, inf.name), h('span.mute', {}, [inf.industry, inf.isin].filter(Boolean).join(' | '))),
    h('div.kpi', {}, kpi('LAST', p2(q.ltp), d.source), kpi('CHANGE', tone(q.dayChange), pc(q.dayPct)), kpi('VOLUME', p0(q.volume))),
    d.note && h('div.msg', {}, `Groww live quote unavailable: ${d.note}`),
    h('div.row.pad', {}, h('button.buy', { onclick: () => run(`BUY ${d.symbol}`) }, 'BUY'), h('button.sell', { onclick: () => run(`SELL ${d.symbol}`) }, 'SELL'), h('button', { onclick: () => run(`${d.symbol} GP`) }, 'Chart'), h('button', { onclick: () => run(`${d.symbol} CN`) }, 'Filings'), h('button', { onclick: act(async () => { await call('watchlist', { symbol: d.symbol }); toast(`${d.symbol} added to watchlist`); }) }, '+ Watch')),
    h('div.cols', {}, h('div', {}, h('h3', {}, 'SESSION'), kv('Open', p2(q.open), 'High', p2(q.high), 'Low', p2(q.low), 'Close / prev', p2(q.close), 'Avg traded', p2(q.vwap), '52w high', p2(q.high52), '52w low', p2(q.low52), 'Upper circuit', p2(q.upper), 'Lower circuit', p2(q.lower))),
      h('div', {}, q.bids?.length || q.asks?.length ? h('div.depth', {}, side(q.bids, 'up', 'QTY / BID'), side(q.asks, 'down', 'QTY / ASK')) : [h('h3', {}, 'DEPTH'), h('p.mute', {}, "Needs Groww's live data.")],
        h('h3', {}, 'YOU HOLD'), d.held.length ? kv(d.held.flatMap((x) => [h('span', {}, bk(x.broker), ` ${qtyF(x.qty)} @ ${p2(x.avg)}`), tone(x.pnl)])) : h('p.mute', {}, 'None')))));
  return pace();
}
async function cn(ctx) {
  const { p, arg } = ctx, all = arg.scope === 'all', d = await call('news?' + (arg.symbol ? 'symbol=' + encodeURIComponent(arg.symbol) : all ? 'scope=all' : 'scope=mine'));
  p.set(ctx, `${p0(d.total)} items, NSE, ${istT(d.asOf)}`, h('div.row.seg.pad', {}, h('button', { 'aria-pressed': String(!all && !arg.symbol), onclick: () => p.show('CN', {}) }, 'MY SHARES'), h('button', { 'aria-pressed': String(all), onclick: () => p.show('CN', { scope: 'all' }) }, 'ALL NSE')),
    d.failed.length ? h('div.msg.bad', {}, `Could not refresh: ${d.failed.join(', ')}`) : null,
    d.items.length ? d.items.map((x) => h('div.news', {}, h('div', {}, h('span.mute', {}, istT(x.ts, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' '), x.symbol ? symBtn(x.symbol, p) : x.company, h('span.tag', {}, x.type), ' ', x.link ? h('a', { href: x.link, target: '_blank', rel: 'noopener noreferrer' }, x.title) : x.title), h('p', {}, x.body)))
      : h('div.pad.mute', {}, `Nothing filed since ${istT(d.oldest, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}. NSE's feed covers roughly the last day or two; older items build up here while you use the terminal.`)); return 300;
}

/* ---------- trading ---------- */
function dialog(title, ...kids) { const d = h('dialog', { onclose: () => d.remove() }, h('div.ph', {}, h('h2', {}, title)), h('div.in', {}, ...kids)); document.body.append(d); d.showModal(); return d; }
const ask = (title, text, yes, cls) => new Promise((ok) => { let v = false; const d = dialog(title, h('p', {}, text), h('div.row', {}, h('button', { cls, onclick: () => { v = true; d.close(); } }, yes), h('button', { autofocus: true, onclick: () => d.close() }, 'Go back'))); d.addEventListener('close', () => ok(v)); });
const passForm = (title, text, yes, fn) => new Promise((ok) => {
  let v = false; const i = h('input', { type: 'password', autocomplete: 'current-password', required: true, 'aria-label': 'Passphrase' }), err = h('div.msg.bad.hide', { role: 'alert' });
  const d = dialog(title, h('p', {}, text), h('form.row', { onsubmit: async (e) => { e.preventDefault(); e.submitter.disabled = true; try { await fn(i.value); v = true; d.close(); } catch (x) { err.textContent = x.message; err.classList.remove('hide'); i.select(); e.submitter.disabled = false; } } }, i, h('button.go', { type: 'submit' }, yes), h('button', { type: 'button', onclick: () => d.close() }, 'Go back')), err);
  d.addEventListener('close', () => ok(v)); i.focus();
});
async function needArm() {
  if (S.armedUntil > Date.now()) return true;
  return passForm('UNLOCK TRADING', 'Orders use real money. Trading stays unlocked for 15 minutes, then locks itself.', 'UNLOCK', async (passphrase) => { S.armedUntil = (await call('trading/arm', { passphrase })).armedUntil; paintTop(); });
}
async function trd(ctx) {
  const { p, arg } = ctx, st = (arg.st ??= { broker: S.brokers.kite.connected || !S.brokers.groww.connected ? 'kite' : 'groww', side: arg.side || 'BUY', type: 'LIMIT', product: 'CNC', exchange: 'NSE', qty: '', price: '', trigger: '', symbol: arg.symbol || '', amo: false });
  const redraw = () => trd(ctx), F = {};
  const seg = (k, opts) => h('div.row.seg', {}, opts.map(([v, l, c]) => h('button', { type: 'button', cls: st[k] === v && c ? c : '', 'aria-pressed': String(st[k] === v), onclick: () => { st[k] = v; redraw(); } }, l || v)));
  const inp = (k, o) => (F[k] = h('input', { id: `t-${p.i}-${k}`, value: st[k], autocomplete: 'off', oninput: (e) => { st[k] = e.target.value; }, ...o })), lab = (k, t) => h('label', { for: `t-${p.i}-${k}` }, t);
  p.set(ctx, 'REAL ORDERS', h('div.pad', {}, h('form.form', { onsubmit: act(async () => {
    if (!(await needArm())) return;
    const n = (v) => (v === '' ? null : Number(v)), t = await call('order/preview', { ...st, symbol: st.symbol.trim().toUpperCase(), qty: n(st.qty), price: n(st.price), trigger: n(st.trigger) }), o = t.order;
    const go = h('button', { cls: o.side === 'BUY' ? 'buy' : 'sell', onclick: async () => {
      go.disabled = true; clearInterval(tm); go.textContent = 'SENDING...';
      try { const r = await call('order/confirm', { ticket: t.ticket }); d.close(); toast(`Order ${r.id} accepted by ${LOGO[o.broker][1]}. This is not a fill: check ORD for its status`, false, 12000); st.qty = ''; redraw(); openIn('ORD', p.i); }
      catch (e) { d.close(); if (!e.locked) { const sure = ['rejected', 'input', 'locked'].includes(e.kind); await ask(sure ? 'ORDER NOT PLACED' : 'ORDER STATUS UNKNOWN', sure || e.kind === 'unknown' ? e.message : `${e.message}. The order MAY have gone through. Check your broker's app before trying again`, 'OPEN ORDERS').then((y) => y && openIn('ORD', p.i)); } }
    } }, `CONFIRM ${o.side}`);
    let left = Math.floor(t.expiresIn / 1000); const cd = h('span.mute', {}, `expires in ${left}s`);
    const d = dialog(`CHECK THIS ${o.side} ORDER`, S.demo && h('div.msg', {}, 'Demo: nothing is sent to a broker.'), kv('Broker', LOGO[o.broker][1], 'Share', `${o.symbol} (${o.exchange})`, 'Side', h('b', { cls: o.side === 'BUY' ? 'up' : 'down' }, o.side), 'Quantity', p0(o.qty), 'Type', { LIMIT: 'Limit', MARKET: 'Market', SL: 'Stop-loss limit' }[o.type], o.price ? 'Limit price' : 'Price', o.price ? p2(o.price) : 'At market', ...(o.trigger ? ['Trigger', p2(o.trigger)] : []), 'Product', o.product === 'CNC' ? 'CNC (delivery)' : 'MIS (intraday)', ...(o.amo ? ['Session', 'After-market order'] : []), 'Reference price', t.ref ? `${p2(t.ref.ltp)} (${t.ref.source})` : DASH, 'Value checked against limit', h('b', {}, '₹' + p2(t.value)), 'Orders sent today', `${t.sentToday} of ${t.maxOrdersPerDay}`),
      h('p.mute', {}, 'Brokerage, taxes and charges are extra.'), t.warnings.map((w) => h('div.msg.bad', {}, w)), h('div.row', {}, go, h('button', { autofocus: true, onclick: () => d.close() }, 'Go back'), cd));
    const tm = setInterval(() => { cd.textContent = `expires in ${--left}s`; if (left <= 0) d.close(); }, 1000); d.addEventListener('close', () => clearInterval(tm));
  }) },
  h('span.amber', {}, 'BROKER'), seg('broker', [['kite', 'ZERODHA'], ['groww', 'GROWW']]), h('span.amber', {}, 'SIDE'), seg('side', [['BUY', 'BUY', 'buy'], ['SELL', 'SELL', 'sell']]),
  lab('symbol', 'SHARE'), h('div.row', {}, inp('symbol', { required: true, size: 14 }), seg('exchange', [['NSE'], ['BSE']])), lab('qty', 'QUANTITY'), inp('qty', { required: true, inputmode: 'numeric', pattern: '[0-9]+' }),
  h('span.amber', {}, 'TYPE'), seg('type', [['LIMIT'], ['MARKET'], ['SL', 'STOP-LOSS']]), st.type !== 'MARKET' && [lab('price', 'PRICE'), inp('price', { required: true, inputmode: 'decimal' })], st.type === 'SL' && [lab('trigger', 'TRIGGER'), inp('trigger', { required: true, inputmode: 'decimal' })],
  h('span.amber', {}, 'PRODUCT'), seg('product', [['CNC', 'DELIVERY'], ['MIS', 'INTRADAY']]),
  st.broker === 'kite' && [lab('amo', 'AFTER-MARKET'), h('div', {}, h('input', { type: 'checkbox', id: `t-${p.i}-amo`, checked: st.amo, onchange: (e) => { st.amo = e.target.checked; } }), h('span.mute', {}, ' queue for the next session'))],
  h('button.full', { type: 'submit', cls: st.side === 'BUY' ? 'buy' : 'sell' }, `REVIEW ${st.side} ORDER`)),
  h('div.msg', {}, `Your limits: ₹${p0(S.settings.maxOrderValue)} per order, ${S.settings.maxOrdersPerDay} orders a day. Brokers accept API orders only from a static IP address registered with them.`)));
  return 0;
}

/* ---------- connections and settings ---------- */
async function brk(ctx) {
  await poll(); const { p } = ctx, K = S.brokers.kite, G = S.brokers.groww, val = (o) => h('input', { required: true, autocomplete: 'off', spellcheck: false, ...o });
  const kk = val({ 'aria-label': 'Kite API key', placeholder: 'API KEY' }), ks = val({ type: 'password', 'aria-label': 'Kite API secret', placeholder: 'API SECRET' }), gk = val({ type: 'password', 'aria-label': 'Groww API key', placeholder: 'API KEY' }), gs = val({ type: 'password', 'aria-label': 'Groww API secret', placeholder: 'API SECRET' }), code = val({ inputmode: 'numeric', maxLength: 6, size: 8, 'aria-label': 'Authenticator code', placeholder: '6 DIGITS' });
  const mode = ctx.mode || G.mode || 'approval', again = () => brk(ctx);
  const head = (b, x) => h('div.row', {}, bk(b), h('b', {}, x.label), h('span', { cls: x.connected ? 'up' : 'mute' }, x.connected ? `● connected until ${istT(x.expiresAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : x.configured ? '○ logged out' : '○ not set up'), x.keyHint && h('span.mute', {}, `key ${x.keyHint}`));
  const out = (b, x) => [x.connected && h('button', { onclick: act(async () => { await call('broker/logout', { broker: b }); again(); }) }, 'Log out'), x.configured && h('button', { onclick: act(async () => { if (await ask('Remove keys', `Delete the saved ${x.label} keys from this computer?`, 'DELETE KEYS', 'sell')) { await call('broker/remove', { broker: b }); again(); } }) }, 'Remove keys')];
  p.set(ctx, '', h('div.pad', {}, h('h3', {}, 'ZERODHA KITE'), head('kite', K), h('div.row.pad', {}, K.configured && !K.connected && h('button.go', { onclick: act(async () => { location.href = (await call('kite/login', {})).url; }) }, 'LOG IN ON ZERODHA'), out('kite', K)),
    !K.configured && [h('p.mute', {}, 'At developers.kite.trade create a Personal (free) app with this redirect URL: '), h('p.amber', {}, S.redirectUrl), h('form.row', { onsubmit: act(async () => { await call('kite/config', { apiKey: kk.value, apiSecret: ks.value }); again(); }) }, kk, ks, h('button.go', { type: 'submit' }, 'SAVE'))],
    h('h3', {}, 'GROWW'), head('groww', G), G.liveNote && h('div.msg', {}, G.liveNote), h('div.row.pad', {}, G.configured && !G.connected && h('form.row', { onsubmit: act(async () => { await call('groww/login', { totp: code.value }); toast('Groww connected'); again(); }) }, G.mode === 'totp' ? code : h('span.mute', {}, "Approve today's access on groww.in/trade-api/api-keys, then"), h('button.go', { type: 'submit' }, 'CONNECT')), out('groww', G)),
    !G.configured && [h('p.mute', {}, 'At groww.in/trade-api/api-keys generate an API key. Pick the kind you made:'), h('div.row.seg', {}, [['approval', 'KEY + SECRET'], ['totp', 'KEY + AUTHENTICATOR CODE']].map(([v, l]) => h('button', { 'aria-pressed': String(mode === v), onclick: () => { ctx.mode = v; again(); } }, l))),
      h('form.row.pad', { onsubmit: act(async () => { await call('groww/config', { mode, apiKey: gk.value, apiSecret: gs.value }); again(); }) }, gk, mode === 'approval' && gs, h('button.go', { type: 'submit' }, 'SAVE'))],
    h('div.msg', {}, 'Never type your Zerodha or Groww password, PIN or OTP into this terminal. Zerodha login happens on zerodha.com. Both brokers end every session at 6 AM, so you log in once a day.'))); return 0;
}
async function set(ctx) {
  const { p } = ctx, v = h('input', { id: 's1', value: String(S.settings.maxOrderValue), inputmode: 'numeric' }), n = h('input', { id: 's2', value: String(S.settings.maxOrdersPerDay), inputmode: 'numeric' });
  p.set(ctx, '', h('div.pad', {}, h('h3', {}, 'TRADING LIMITS'), h('form.form', { onsubmit: act(async () => { if (await passForm('CHANGE LIMITS', 'Enter your passphrase to change trading limits.', 'SAVE', async (passphrase) => { S.settings = await call('settings', { maxOrderValue: v.value, maxOrdersPerDay: n.value, passphrase }); })) { toast('Limits saved'); set(ctx); } }) }, h('label', { for: 's1' }, 'MAX PER ORDER ₹'), v, h('label', { for: 's2' }, 'ORDERS PER DAY'), n, h('button.full.go', { type: 'submit' }, 'SAVE LIMITS')),
    h('h3', {}, 'HOW YOUR DATA IS PROTECTED'), h('ul', {}, ['Keys and sessions are encrypted on this computer with your passphrase.', 'The terminal answers only on 127.0.0.1, so other devices cannot reach it.', 'It can contact only Zerodha, Groww and NSE. There is no tracking and no outside code.', 'It locks after 30 idle minutes, or 12 minutes after you close the page.', 'It cannot protect you from malware on this computer. Keep the computer itself secure.'].map((x) => h('li', {}, x))))); return 0;
}
async function help(ctx) {
  ctx.p.set(ctx, '', h('div.pad', {}, h('h3', {}, 'COMMAND LINE'), kv('INFY', 'chart of a share', 'INFY DES', 'quote, depth, what you hold', 'INFY CN', 'its filings', 'BUY INFY / SELL INFY', 'order ticket', '/ or `', 'jump to the command line', 'ALT + 1 to 4', 'choose a panel', 'ESC', 'clear the command line', 'Double-click a panel title', 'full size and back'),
    h('h3', {}, 'FUNCTIONS'), kv(Object.entries(FN).flatMap(([k, v]) => [h('button.lnk', { onclick: () => run(k) }, k), v[0]])), h('p.mute', {}, 'Commands run in the panel with the amber border. Every price shows where it came from.'))); return 0;
}

/* ---------- command line ---------- */
function openIn(fn, from) { const i = panels.findIndex((p) => p.fn === fn); const k = i >= 0 ? i : layout === 1 ? from : (from + 1) % panels.length; panels[k].show(fn); if (layout !== 4) { focusPanel(k); setLayout(layout); } }
function run(text) {
  const w = text.trim().toUpperCase().replace(/<GO>/g, '').split(/\s+/).filter((x, i) => x && !(i && ['EQUITY', 'IN', 'NSE'].includes(x))); if (!w.length) return;
  const fnOf = (x) => (FN[x] ? x : ALIAS[x]), P = panels[active];
  if (w[0] === 'LOCK') return void act(async () => { await call('lock', {}); store.removeItem(KEY); gate(); })();
  if (w[0] === 'BUY' || w[0] === 'SELL') return P.show('TRD', { side: w[0], symbol: w[1] || security || '' });
  if (w.length === 1 && fnOf(w[0])) return P.show(fnOf(w[0]));
  const f = fnOf(w[1]) || (w.length === 1 ? 'GP' : null); if (!f) return toast(`Unknown function ${w[1]}. Type HELP`, true);
  if (!/^[A-Z0-9&-]{1,25}$/.test(w[0])) return toast(`${w[0]} is not a share symbol`, true);
  security = w[0]; P.show(f, { symbol: w[0] });
}
function commandLine() {
  const inp = h('input', { placeholder: 'SHARE OR FUNCTION, E.G. INFY GP', 'aria-label': 'Command line', autocomplete: 'off', spellcheck: false, id: 'cmd' }), sug = h('div.sug.hide'); let on = -1, items = [], seq = 0;
  const close = () => { sug.classList.add('hide'); on = -1; items = []; seq++; }, go = (t) => { inp.value = ''; close(); run(t); };
  const paint = () => { sug.replaceChildren(...items.map((x, i) => h('div', { cls: i === on ? 'on' : '', onpointerdown: (e) => { e.preventDefault(); go(x.run); } }, h('b.amber', {}, x.a), h('span', {}, x.b), h('span.mute', {}, x.c)))); sug.classList.toggle('hide', !items.length); };
  inp.addEventListener('input', async () => {
    const q = inp.value.trim(), id = ++seq; on = -1; if (!q || /\s/.test(q)) { items = []; return paint(); }
    items = Object.entries(FN).filter(([k]) => k.startsWith(q.toUpperCase())).map(([k, v]) => ({ a: k, b: v[0], c: 'function', run: k })); paint();
    try { const r = await call('search?q=' + encodeURIComponent(q)); if (id !== seq) return; items.push(...r.map((x) => ({ a: x.symbol, b: x.name, c: 'NSE', run: x.symbol + ' GP' }))); paint(); } catch { /* typing continues */ }
  });
  inp.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { on = (on + (e.key === 'ArrowDown' ? 1 : items.length || 1) + (on < 0 && e.key === 'ArrowUp' ? 1 : 0)) % items.length; paint(); } } else if (e.key === 'Enter') { e.preventDefault(); go(on >= 0 ? items[on].run : inp.value); } else if (e.key === 'Escape') { inp.value = ''; close(); } });
  inp.addEventListener('blur', close);
  return h('div.cmd', {}, inp, h('button.go', { onclick: () => go(inp.value) }, 'GO'), sug);
}

/* ---------- shell ---------- */
let stat, idx;
function paintTop() {
  if (!S || !stat) return; const left = Math.max(0, S.armedUntil - Date.now());
  stat.replaceChildren(h('span.clk', {}, istT(Date.now()) + ' IST'), h('span', { cls: S.market === 'OPEN' ? 'up' : 'mute', title: 'By clock and weekday; exchange holidays are not checked' }, 'MKT ' + S.market), ...['kite', 'groww'].map((b) => h('button', { onclick: () => run('BRK'), title: `${S.brokers[b].label}: ${S.brokers[b].connected ? 'connected' : 'not connected'}` }, bk(b), h('span', { cls: S.brokers[b].connected ? 'up' : 'down' }, S.brokers[b].connected ? ' ON' : ' OFF'))),
    left ? h('button.arm', { onclick: act(async () => { await call('trading/disarm', {}); S.armedUntil = 0; paintTop(); }), title: 'Click to lock trading' }, `TRADING ON ${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`) : h('span.mute', {}, 'TRADING LOCKED'), h('button', { onclick: () => run('LOCK') }, 'LOCK'));
}
async function poll() { S = await call('status'); if (S.flash) toast(S.flash.text, !S.flash.ok); paintTop(); }
async function pollIdx() { try { const d = await call('indices'); idx.replaceChildren(...d.rows.map((x) => h('span', {}, h('b.amber', {}, x.name.toUpperCase() + ' '), p2(x.last), ' ', tone(x.change), ' ', tone(x.pct, pc), h('span.mute', {}, x.live ? ' LIVE' : ' CLOSE ' + d.date)))); } catch (e) { if (!e.locked) idx.textContent = 'Indices unavailable: ' + e.message; } }
async function start() {
  await poll(); stat = h('div.stat'); idx = h('div.idx', {}, 'Loading indices...'); panels = [0, 1, 2, 3].map((i) => new Panel(i));
  root.replaceChildren(h('div.app', {}, h('header', {}, S.demo && h('div.demo', {}, 'DEMO: INVENTED COMPANIES, PRICES AND ACCOUNTS'), h('div.top', {}, h('span.brand', {}, 'DALAL'), commandLine(), stat)),
    h('nav.fns', {}, Object.keys(FN).map((k, i) => h('button', { onclick: () => run(k), title: FN[k][0] }, h('b', {}, i + 1 + ') '), k)), h('button.sp', { onclick: () => setLayout(4) }, '4 PANELS'), h('button', { onclick: () => setLayout(2) }, '2'), h('button', { onclick: () => setLayout(1) }, '1')), idx,
    h('main.grid', {}, panels.map((p) => p.el)), h('footer.foot', {}, h('span', {}, 'Data: Zerodha, Groww, NSE. Each price names its source.'), h('span', {}, 'Not investment advice.'))));
  focusPanel(0); setLayout(4); paintTop();
  const first = S.brokers.kite.connected || S.brokers.groww.connected;
  panels[0].show(first ? 'PORT' : 'BRK');
  const hold = first ? (await call('portfolio').catch(() => null))?.holdings.filter((x) => x.nse).sort((a, b) => (b.value || 0) - (a.value || 0))[0]?.nse : null; security = security || hold;
  panels[1].show(security ? 'GP' : 'HELP'); panels[2].show(first ? 'ANLY' : 'WL'); panels[3].show('CN', first ? {} : { scope: 'all' });
  pollIdx(); timers.forEach(clearInterval);
  timers = [setInterval(paintTop, 1000), setInterval(() => { if (Date.now() - lastInput > 30 * 60e3) run('LOCK'); else poll().catch(() => {}); }, 20e3), setInterval(pollIdx, 30e3)];
}
for (const e of ['pointerdown', 'keydown', 'wheel']) addEventListener(e, () => { lastInput = Date.now(); }, { passive: true, capture: true });
addEventListener('keydown', (e) => {
  if (e.altKey && /^Digit[1-4]$/.test(e.code) && panels.length) { e.preventDefault(); focusPanel(+e.code.slice(5) - 1); setLayout(layout); }
  else if ((e.key === '/' || e.key === '`') && !/INPUT|SELECT/.test(document.activeElement.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); document.getElementById('cmd')?.focus(); }
});
if (store.getItem(KEY)) start().catch((e) => { if (!e.locked) gate(e.message); }); else gate();
