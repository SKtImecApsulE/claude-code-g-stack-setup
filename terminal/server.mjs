import http from 'node:http';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError, marketState } from './lib/util.mjs';
import { createNet } from './lib/net.mjs';
import { Vault } from './lib/vault.mjs';
import { Kite } from './lib/kite.mjs';
import { Groww } from './lib/groww.mjs';
import { Market, INDICES, gapFactor } from './lib/market.mjs';
import { Portfolio, analyse } from './lib/portfolio.mjs';
import { Orders } from './lib/orders.mjs';

const HOST = '127.0.0.1';
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const STATIC = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/chart.js': ['chart.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
const HTTP_CODE = { auth: 409, perm: 403, rejected: 422, unknown: 502, network: 502, input: 400, locked: 423 };
const IDLE_MS = 12 * 60e3;
const SYMBOL = /^[A-Z0-9&\-]{1,25}$/;
const SECURITY = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-store', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
const hash = (s) => createHash('sha256').update(String(s)).digest();

export function createApp({ dir, port, fetchImpl, demo = null }) {
  const net = createNet(fetchImpl), vault = new Vault(dir), market = new Market(net, dir);
  const brokers = { kite: new Kite(net, vault), groww: new Groww(net, vault) };
  const portfolio = new Portfolio(brokers, market);
  let sessions = [], loginState = null, flash = null, lastSeen = 0;

  /** Best available price for one share, always with its source. */
  async function priceOf(symbol, exchange = 'NSE') {
    if (brokers.groww.live) {
      try { const p = (await brokers.groww.ltp([`${exchange}_${symbol}`])).get(`${exchange}_${symbol}`); if (p) return { ltp: p, source: 'Groww live', live: true }; } catch { /* next */ }
    }
    const pf = await portfolio.get();
    const h = !pf.status.kite.stale && pf.holdings.find((x) => x.broker === 'kite' && x.exchange === exchange && x.symbol === symbol && x.ltp);
    if (h) return { ltp: h.ltp, source: 'Zerodha', live: marketState() === 'OPEN' };
    if (exchange !== 'NSE') return null;
    const d = await market.latest(), r = d.eq[symbol];
    return r ? { ltp: r[3], source: `NSE close ${d.date}`, live: false } : null;
  }
  const orders = new Orders({ brokers, vault, market, portfolio, priceOf, dir });

  function lock() { orders.disarm(); vault.lock(); portfolio.clear(); brokers.groww.reset(); sessions = []; loginState = null; flash = null; }
  const newSession = () => { const t = randomBytes(32).toString('base64url'); sessions.push(hash(t)); if (sessions.length > 8) sessions.shift(); lastSeen = Date.now(); return t; };
  const idle = setInterval(() => { if (vault.unlocked && Date.now() - lastSeen > IDLE_MS) lock(); }, 15e3); idle.unref();

  const sym = (q) => { const s = String(q.get('symbol') || '').toUpperCase(); if (!SYMBOL.test(s)) throw new AppError('input', 'Unknown symbol'); return s; };
  const secret = (v, name) => { if (typeof v !== 'string' || !/^[\x21-\x7e]{6,2000}$/.test(v.trim())) throw new AppError('input', `${name} does not look right`); return v.trim(); };
  const settings = () => ({ ...vault.data.settings });
  const status = () => ({
    demo: !!demo, market: marketState(), now: Date.now(), armedUntil: orders.armedUntil, settings: settings(), history: market.progress,
    brokers: Object.fromEntries(Object.values(brokers).map((b) => [b.id, { label: b.label, configured: b.configured, connected: b.connected,
      expiresAt: b.connected ? b.cfg.expiresAt : null, keyHint: b.cfg.apiKey ? '••••' + b.cfg.apiKey.slice(-4) : null, mode: b.cfg.mode, liveNote: b.liveNote ?? null }])),
    redirectUrl: `http://${HOST}:${port}/kite/callback`, flash,
  });

  // open: reachable before unlocking. Everything else needs the session header.
  const open = {
    'GET /api/hello': async () => ({ exists: await vault.exists(), unlocked: vault.unlocked, demo: !!demo, demoPass: demo?.pass }),
    'POST /api/create': async (_, b) => { await vault.create(b.passphrase); return { token: newSession() }; },
    'POST /api/unlock': async (_, b) => { await vault.unlock(b.passphrase); return { token: newSession() }; },
  };
  const api = {
    'GET /api/status': async () => { const s = status(); flash = null; return s; },
    'POST /api/lock': async () => { lock(); return {}; },
    'GET /api/portfolio': async (q) => portfolio.get({ maxAge: q.get('fresh') ? 1500 : 8000 }),
    'GET /api/orders': async () => {
      const errors = {}, rows = [];
      for (const b of Object.values(brokers)) if (b.configured && !b.connected) errors[b.id] = 'logged out, so its orders are not shown here. Check the broker\'s own app';
      await Promise.all(Object.values(brokers).filter((b) => b.connected).map(async (b) => { try { rows.push(...await b.orders()); } catch (e) { errors[b.id] = e.message; } }));
      return { rows: rows.sort((a, b) => (a.time < b.time ? 1 : -1)), errors, asOf: Date.now() };
    },
    'GET /api/analysis': async () => { market.loadHistory().catch(() => {}); return { ...analyse(await portfolio.get({ maxAge: 60e3 }), market.sessions()), progress: market.progress }; },
    'GET /api/search': async (q) => market.search(String(q.get('q') || '').slice(0, 40)),
    'GET /api/quote': async (q) => {
      const s = sym(q), { bySymbol } = await market.equities(), info = bySymbol.get(s) || null, pf = await portfolio.get({ maxAge: 30e3 });
      const row = pf.holdings.find((h) => h.symbol === s || h.nse === s), exchange = info ? 'NSE' : row?.exchange || 'NSE';
      const out = { symbol: s, exchange, info: info || (row && { symbol: s, name: row.name, isin: row.isin }), held: pf.holdings.filter((h) => h.symbol === s || h.nse === s) };
      if (!out.info) throw new AppError('input', `${s} was not found`);
      if (brokers.groww.live) { try { return { ...out, quote: await brokers.groww.quote(exchange, s), source: 'Groww live' }; } catch (e) { out.note = e.message; } }
      const d = await market.latest().catch(() => null), r = d?.eq[s], p = await priceOf(s, exchange).catch(() => null);
      if (!r && !p) return { ...out, quote: null, source: null };
      const same = r && r[4] && gapFactor(r[0], r[4]) === 1; // on a split day the previous close is not comparable
      const quote = r ? { open: r[0], high: r[1], low: r[2], close: r[4], ltp: r[3], volume: r[5], dayChange: same ? r[3] - r[4] : null, dayPct: same ? (r[3] / r[4] - 1) * 100 : null } : {};
      if (p && !p.source.startsWith('NSE')) return { ...out, quote: { ltp: p.ltp, dayChange: row?.dayChange ?? null, dayPct: row?.dayPct ?? null }, source: p.source };
      return { ...out, quote, source: `NSE end of day ${d.date}` };
    },
    'GET /api/candles': async (q) => {
      const s = sym(q), tf = q.get('tf') || '1D', now = Date.now();
      const groww = { '5m': ['5minute', 5], '15m': ['15minute', 20], '1h': ['1hour', 90], '1D': ['1day', 365], '1W': ['1week', 1500] }[tf];
      if (!groww) throw new AppError('input', 'Unknown timeframe');
      let note = null;
      if (brokers.groww.connected) {
        try { const c = await brokers.groww.candles('NSE', s, groww[0], now - groww[1] * 864e5, now); if (c.length) return { candles: c, source: 'Groww', tf }; note = 'Groww returned no candles'; }
        catch (e) { note = 'Groww: ' + e.message; }
      }
      if (!['1D', '1W'].includes(tf)) throw new AppError('perm', `Intraday charts need Groww's paid data. ${note || 'Groww is not connected'}`);
      market.loadHistory().catch(() => {});
      const { candles, adjusted } = market.candles(s);
      return { candles: tf === '1W' ? weekly(candles) : candles, adjusted, source: 'NSE end of day', tf, note, progress: market.progress };
    },
    'GET /api/watchlist': async () => {
      const list = vault.data.watchlist, d = await market.latest().catch(() => null), { bySymbol } = await market.equities();
      let live = new Map(), prev = new Map();
      if (list.length && brokers.groww.live) { try { const k = list.map((s) => 'NSE_' + s); live = await brokers.groww.ltp(k); prev = await brokers.groww.prevCloses(k); } catch { /* end of day */ } }
      return { rows: list.map((s) => {
        const r = d?.eq[s], l = live.get('NSE_' + s), pc = l ? prev.get('NSE_' + s) ?? null : r && gapFactor(r[0], r[4]) === 1 ? r[4] : null, ltp = l ?? r?.[3] ?? null;
        return { symbol: s, name: bySymbol.get(s)?.name || s, ltp, change: ltp && pc ? ltp - pc : null, pct: ltp && pc ? (ltp / pc - 1) * 100 : null,
          high: r?.[1] ?? null, low: r?.[2] ?? null, volume: r?.[5] ?? null, source: l ? 'Groww live' : r ? `NSE close ${d.date}` : null };
      }), eodDate: d?.date };
    },
    'POST /api/watchlist': async (_, b) => {
      const s = String(b.symbol || '').toUpperCase(), { bySymbol } = await market.equities(), cur = vault.data.watchlist;
      if (b.remove) vault.data.watchlist = cur.filter((x) => x !== s);
      else { if (!bySymbol.has(s)) throw new AppError('input', `${s || 'Symbol'} is not listed on NSE`); if (cur.length >= 50) throw new AppError('input', 'Watchlist is full (50)'); if (!cur.includes(s)) cur.push(s); }
      await vault.save(); return {};
    },
    'GET /api/indices': async () => {
      const d = await market.latest(); let live = new Map(); const keys = { 'Nifty 50': 'NSE_NIFTY', 'Nifty Bank': 'NSE_BANKNIFTY' }; let prev = new Map();
      if (brokers.groww.live) { try { live = await brokers.groww.ltp(Object.values(keys)); prev = await brokers.groww.prevCloses(Object.values(keys)); } catch { /* end of day */ } }
      return { date: d.date, rows: INDICES.filter((n) => d.idx[n]).map((n) => {
        const l = live.get(keys[n]), last = l ?? d.idx[n][3], pc = l ? prev.get(keys[n]) : d.idx[n][4];
        return { name: n, last, change: pc ? last - pc : null, pct: pc ? (last / pc - 1) * 100 : null, live: !!l };
      }) };
    },
    'GET /api/news': async (q) => {
      const n = await market.news(), only = q.get('symbol') ? new Set([sym(q)]) : null;
      const mine = new Set((await portfolio.get({ maxAge: 300e3 })).holdings.map((h) => h.nse).filter(Boolean));
      const scope = only || (q.get('scope') === 'mine' ? mine : null);
      const hit = n.items.filter((x) => !scope || scope.has(x.symbol));
      return { items: hit.slice(0, 250).map((x) => ({ ...x, mine: mine.has(x.symbol) })), total: hit.length, asOf: n.asOf, failed: n.failed, oldest: n.items.at(-1)?.ts ?? null };
    },

    'POST /api/kite/config': async (_, b) => { vault.data.kite = { apiKey: secret(b.apiKey, 'API key'), apiSecret: secret(b.apiSecret, 'API secret') }; portfolio.forget('kite'); await vault.save(); return {}; },
    'POST /api/kite/login': async () => {
      if (!brokers.kite.configured) throw new AppError('input', 'Save your Kite API key first');
      const state = randomBytes(24).toString('base64url'); loginState = { h: hash(state), until: Date.now() + 10 * 60e3 };
      return { url: demo ? `/kite/callback?status=success&request_token=demo&state=${state}` : brokers.kite.loginUrl(state) };
    },
    'POST /api/groww/config': async (_, b) => {
      const mode = b.mode === 'totp' ? 'totp' : 'approval';
      vault.data.groww = { mode, apiKey: secret(b.apiKey, 'API key'), ...(mode === 'approval' && { apiSecret: secret(b.apiSecret, 'API secret') }) };
      brokers.groww.reset(); portfolio.forget('groww'); await vault.save(); return {};
    },
    'POST /api/groww/login': async (_, b) => { if (!brokers.groww.configured) throw new AppError('input', 'Save your Groww API key first'); await brokers.groww.login(b.totp); portfolio.forget('groww'); return {}; },
    'POST /api/broker/logout': async (_, b) => { const x = brokers[b.broker === 'groww' ? 'groww' : 'kite']; await x.logout(); portfolio.forget(x.id); return {}; },
    'POST /api/broker/remove': async (_, b) => { const x = brokers[b.broker === 'groww' ? 'groww' : 'kite']; await x.logout(); vault.data[x.id] = {}; portfolio.forget(x.id); await vault.save(); return {}; },

    'POST /api/settings': async (_, b) => {
      const v = Number(b.maxOrderValue), n = Number(b.maxOrdersPerDay);
      if (!Number.isInteger(v) || v < 1 || v > 1e7 || !Number.isInteger(n) || n < 1 || n > 200) throw new AppError('input', 'Limits: ₹1 to ₹1,00,00,000 per order and 1 to 200 orders a day');
      await vault.verify(b.passphrase); vault.data.settings = { maxOrderValue: v, maxOrdersPerDay: n }; await vault.save(); return settings();
    },
    'POST /api/trading/arm': async (_, b) => ({ armedUntil: await orders.arm(b.passphrase) }),
    'POST /api/trading/disarm': async () => { orders.disarm(); return {}; },
    'POST /api/order/preview': async (_, b) => orders.preview(b),
    'POST /api/order/confirm': async (_, b) => orders.confirm(String(b.ticket || '')),
    'POST /api/order/cancel': async (_, b) => { await orders.cancel(b.broker, String(b.id || '')); return {}; },
  };

  async function readBody(req) {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new AppError('input', 'JSON expected');
    const parts = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > 20000) throw new AppError('input', 'Request too large'); parts.push(c); }
    let v; try { v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { throw new AppError('input', 'Invalid JSON'); }
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new AppError('input', 'Invalid request');
    return v;
  }
  const authed = (req) => { const h = hash(req.headers['x-session'] || ''); return vault.unlocked && sessions.some((s) => timingSafeEqual(s, h)); };

  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'application/json', extra = {}) => { res.writeHead(code, { ...SECURITY, 'Content-Type': type + '; charset=utf-8', ...extra }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    try {
      // The exact Host check stops DNS-rebinding pages from reaching this server through a name they control.
      if (req.headers.host !== `${HOST}:${port}`) {
        if (req.headers.host === `localhost:${port}` && req.method === 'GET' && req.url === '/') return send(302, '', 'text/plain', { Location: `http://${HOST}:${port}/` });
        return send(421, { error: 'Wrong host' });
      }
      const url = new URL(req.url, `http://${HOST}:${port}`), key = `${req.method} ${url.pathname}`;

      if (key === 'GET /kite/callback') { // arrives from kite.zerodha.com, so it proves itself with the one-use state instead of the session
        const st = loginState;
        if (!vault.unlocked || !st || st.until < Date.now() || !timingSafeEqual(st.h, hash(url.searchParams.get('state')))) flash = { ok: false, text: 'Zerodha login was not started from this terminal or it expired. Try again' };
        else {
          loginState = null; // used up only by the right state, so a stray request cannot cancel a real login
          try {
            const t = url.searchParams.get('request_token');
            if (url.searchParams.get('status') !== 'success' || !/^\w{1,64}$/.test(t || '')) throw new AppError('auth', 'Zerodha login was cancelled');
            await brokers.kite.exchange(t); portfolio.forget('kite'); flash = { ok: true, text: 'Zerodha connected' };
          } catch (e) { flash = { ok: false, text: 'Zerodha: ' + (e instanceof AppError ? e.message : 'login failed') }; }
        }
        return send(302, '', 'text/plain', { Location: '/' });
      }
      if (url.pathname.startsWith('/api/')) {
        const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
        if ((origin && origin !== `http://${HOST}:${port}`) || (site && site !== 'same-origin')) return send(403, { error: 'Cross-site request refused' });
        const handler = open[key] || api[key];
        if (!handler) return send(404, { error: 'Not found' });
        if (!open[key]) { if (!authed(req)) return send(401, { error: 'Locked' }); lastSeen = Date.now(); }
        const body = req.method === 'POST' ? await readBody(req) : null;
        return send(200, await handler(url.searchParams, body));
      }
      const f = req.method === 'GET' && Object.hasOwn(STATIC, url.pathname) && STATIC[url.pathname];
      if (!f) return send(404, 'Not found', 'text/plain');
      return send(200, await fs.readFile(path.join(PUBLIC, f[0])), f[1]);
    } catch (e) {
      if (res.headersSent) return res.end();
      if (e instanceof AppError) return send(HTTP_CODE[e.kind] || 500, { error: e.message, kind: e.kind });
      console.error('Unexpected error:', e?.name, e?.stack?.split('\n')[1]?.trim()); // never the message: it could hold account data
      send(500, { error: 'Something went wrong in the terminal' });
    }
  });
  server.on('close', () => clearInterval(idle));
  return { server, vault, brokers, market, portfolio, orders, lock, listen: () => new Promise((ok, no) => { server.once('error', no); server.listen(port, HOST, ok); }) };
}

export function weekly(c) {
  const out = []; let key = null;
  for (const x of c) {
    const d = new Date(x.t + 5.5 * 3600e3), k = Math.floor((d.getTime() / 864e5 + 3) / 7); // weeks start on Monday
    if (k !== key) { out.push({ ...x }); key = k; } else { const w = out.at(-1); w.h = Math.max(w.h, x.h); w.l = Math.min(w.l, x.l); w.c = x.c; w.v = (w.v || 0) + (x.v || 0); }
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const isDemo = process.argv.includes('--demo'), port = isDemo ? 4874 : 4873;
  let opts = { dir: path.join(os.homedir(), '.dalal-terminal'), port };
  if (isDemo) {
    const { demoFetch } = await import('./lib/demo.mjs');
    opts = { dir: await fs.mkdtemp(path.join(os.tmpdir(), 'dalal-demo-')), port, fetchImpl: demoFetch(), demo: { pass: 'demo-passphrase' } };
  }
  const app = createApp(opts);
  if (isDemo) {
    await app.vault.create('demo-passphrase');
    Object.assign(app.vault.data, { kite: { apiKey: 'demokey1', apiSecret: 'demosecret1' }, groww: { mode: 'approval', apiKey: 'demokey2', apiSecret: 'demosecret2' }, watchlist: ['DEMOBANK', 'DEMOSOFT', 'DEMOSTEEL', 'DEMOPHARM'] });
    await app.brokers.kite.exchange('demo'); await app.brokers.groww.login(); app.vault.lock();
  }
  try { await app.listen(); } catch (e) { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Is the terminal already running? http://${HOST}:${port}` : e.message); process.exit(1); }
  console.log(`${isDemo ? 'DEMO (invented data) ' : ''}Dalal Terminal: http://${HOST}:${port}`);
  const bye = async () => {
    app.orders.disarm();
    if (app.orders.sending) console.log('Waiting for the broker to answer an order...');
    for (let i = 0; i < 100 && app.orders.sending; i++) await new Promise((r) => setTimeout(r, 200)); // an order request times out at 15s
    app.lock(); if (isDemo) await fs.rm(opts.dir, { recursive: true, force: true }); process.exit(0); };
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
}
