import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createApp, weekly } from '../server.mjs';
import { createNet } from '../lib/net.mjs';
import { Vault } from '../lib/vault.mjs';
import { demoFetch } from '../lib/demo.mjs';
import { gapFactor, parseBhav, parseRss, companyKey } from '../lib/market.mjs';
import { risk, totals } from '../lib/portfolio.mjs';
import { parseOhlc } from '../lib/groww.mjs';
import { nextSixAm } from '../lib/util.mjs';

const PASS = 'correct horse battery';
let nextPort = 48730;
async function boot(t, on) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dt-')), port = nextPort++, sent = [];
  const app = createApp({ dir, port, fetchImpl: demoFetch({ on: (u, i) => { sent.push({ url: u.href, ...i }); return on?.(u, i); } }) });
  await app.listen(); t.after(async () => { app.server.closeAllConnections(); app.server.close(); if (app.market.progress) await app.market.loadHistory(); await fs.rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`; let token = '';
  const req = async (p, body, headers = {}) => { const r = await fetch(base + p, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { 'X-Session': token, ...(body && { 'Content-Type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) }); const x = await r.text(); let j; try { j = JSON.parse(x); } catch { j = x; } return { status: r.status, body: j, headers: r.headers }; };
  token = (await req('/api/create', { passphrase: PASS })).body.token;
  const login = async () => {
    await req('/api/kite/config', { apiKey: 'kitekey1', apiSecret: 'kitesecret1' }); await req('/api/groww/config', { mode: 'approval', apiKey: 'growwkey1', apiSecret: 'growwsecret1' });
    const { url } = (await req('/api/kite/login', {})).body, state = new URLSearchParams(new URL(url).searchParams.get('redirect_params')).get('state');
    await req(`/kite/callback?status=success&request_token=abc&state=${state}`); assert.equal((await req('/api/groww/login', {})).status, 200);
  };
  return { app, dir, port, base, req, login, sent, token: () => token };
}
const order = (o = {}) => ({ broker: 'kite', exchange: 'NSE', symbol: 'DEMOSTEEL', side: 'BUY', type: 'LIMIT', product: 'CNC', qty: 10, price: 150, ...o });
const posts = (s, re) => s.filter((x) => x.method === 'POST' && re.test(x.url));

test('network: only the three allowed hosts, https, no redirects', async () => {
  let opts; const net = createNet(async (u, o) => { opts = o; return new Response('ok'); });
  for (const u of ['https://evil.example/', 'http://api.kite.trade/', 'https://api.kite.trade.evil.example/', 'https://api.kite.trade:8443/', 'https://api.kite.trade@evil.example/']) await assert.rejects(net(u), /Blocked/);
  await net('https://api.kite.trade/x'); assert.equal(opts.redirect, 'error');
});
test('vault: encrypted, wrong passphrase and tampering fail, guesses slow down', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dv-')); t.after(() => fs.rm(dir, { recursive: true }));
  const v = new Vault(dir); await v.create(PASS); v.data.kite.apiSecret = 'TOPSECRET'; await v.save(); v.lock(); assert.equal(v.data, null);
  const raw = await fs.readFile(v.file, 'utf8'); assert.ok(!raw.includes('TOPSECRET') && !raw.includes('kite'));
  assert.equal((await fs.stat(v.file)).mode & 0o777, 0o600);
  await v.unlock(PASS); assert.equal(v.data.kite.apiSecret, 'TOPSECRET'); v.lock();
  const j = JSON.parse(raw); const ct = Buffer.from(j.ct, 'base64'); ct[0] ^= 1; await fs.writeFile(v.file, JSON.stringify({ ...j, ct: ct.toString('base64') })); await assert.rejects(v.unlock(PASS), /Wrong passphrase/);
  await fs.writeFile(v.file, raw);
  const g = new Vault(dir), many = await Promise.allSettled(Array.from({ length: 8 }, () => g.unlock('nope'))); assert.ok(many.some((x) => /Too many/.test(x.reason.message)));
});
test('server: sessions, host, origin and headers', async (t) => {
  const { req, port, base } = await boot(t);
  assert.equal((await req('/api/portfolio', null, { 'X-Session': 'bad' })).status, 401); assert.equal((await req('/api/portfolio', null, { 'X-Session': '' })).status, 401);
  assert.equal((await req('/api/lock', {}, { Origin: 'https://evil.example' })).status, 403); assert.equal((await req('/api/status', null, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  const status = await new Promise((ok) => http.get({ host: '127.0.0.1', port, path: '/api/hello', headers: { Host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode); })); assert.equal(status, 421);
  const page = await req('/'); assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  for (const p of ['/../server.mjs', '/%2e%2e/server.mjs', '/lib/vault.mjs', '/constructor']) assert.equal((await req(p)).status, 404);
  assert.equal((await fetch(base + '/api/unlock', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' })).status, 400);
});
test('kite login: checksum, one-use state, secrets never returned', async (t) => {
  const { req, sent, app } = await boot(t);
  await req('/api/kite/config', { apiKey: 'kitekey1', apiSecret: 'kitesecret1' });
  await req('/kite/callback?status=success&request_token=evil&state=guess'); assert.equal(app.brokers.kite.connected, false);
  const { url } = (await req('/api/kite/login', {})).body; assert.ok(url.startsWith('https://kite.zerodha.com/connect/login?')); assert.ok(!url.includes('kitesecret1'));
  const state = new URLSearchParams(new URL(url).searchParams.get('redirect_params')).get('state');
  await req(`/kite/callback?status=success&request_token=tok1&state=${state}`); assert.equal(app.brokers.kite.connected, true);
  const f = new URLSearchParams(sent.find((x) => x.url.endsWith('/session/token')).body); assert.equal(f.get('checksum'), createHash('sha256').update('kitekey1tok1kitesecret1').digest('hex'));
  const s = JSON.stringify((await req('/api/status')).body); for (const x of ['kitekey1', 'kitesecret1', 'demo-access']) assert.ok(!s.includes(x));
  await req(`/kite/callback?status=success&request_token=tok2&state=${state}`); assert.equal(sent.filter((x) => x.url.endsWith('/session/token')).length, 1);
});
test('portfolio: broker numbers pass through and totals add up', async (t) => {
  const { req, login } = await boot(t); await login();
  const p = (await req('/api/portfolio')).body; assert.equal(p.holdings.length, 10); assert.deepEqual(p.status.kite.errors, {});
  const sum = p.holdings.reduce((s, h) => s + h.qty * h.ltp, 0); assert.ok(Math.abs(sum - p.totals.value) < 0.01); assert.equal(p.totals.unpriced, 0);
  assert.ok(p.holdings.filter((h) => h.broker === 'groww').every((h) => h.priceSource === 'Groww'));
  const a = (await req('/api/analysis')).body; assert.deepEqual(a.overlap.map((x) => x.symbol), ['DEMOBANK']); assert.ok(Math.abs(a.sectors.reduce((s, x) => s + x.weight, 0) - 1) < 1e-9);
});
test('portfolio: no Groww live plan falls back to labelled sources, never zero', async (t) => {
  const { req, login } = await boot(t, (u) => u.pathname.includes('/live-data/') && { status: 403, body: '{"status":"FAILURE","error":{"code":"GA005","message":"no plan"}}' }); await login();
  const p = (await req('/api/portfolio')).body, g = p.holdings.filter((h) => h.broker === 'groww');
  assert.equal(g.find((h) => h.symbol === 'DEMOBANK').priceSource, 'Zerodha'); assert.match(g.find((h) => h.symbol === 'DEMOPHARM').priceSource, /^NSE close/); assert.equal(g.find((h) => h.symbol === 'DEMOPHARM').dayPnl, null); assert.match(p.liveNote, /no plan/);
});
test('portfolio: expired session keeps old rows and marks them stale', async (t) => {
  let dead = false; const { req, login, app } = await boot(t, (u) => dead && u.hostname === 'api.kite.trade' && { status: 403, body: '{"status":"error","error_type":"TokenException","message":"expired"}' }); await login();
  await req('/api/portfolio'); dead = true; const p = await app.portfolio.get({ maxAge: 0 }); assert.equal(p.status.kite.stale, true); assert.equal(p.status.kite.connected, false); assert.equal(p.holdings.filter((h) => h.broker === 'kite').length, 5);
});
test('kite holdings: T1, pledged and MTF quantities', async (t) => {
  const row = (x) => ({ tradingsymbol: 'DEMOBANK', exchange: 'NSE', isin: 'INE000D01011', product: 'CNC', average_price: 100, last_price: 110, close_price: 108, day_change: 2, day_change_percentage: 1.85, quantity: 10, t1_quantity: 0, collateral_quantity: 0, ...x });
  const data = [row({ t1_quantity: 5, pnl: 150 }), row({ collateral_quantity: 20, pnl: 300 }), row({ collateral_quantity: 4, pnl: 100 }), row({ quantity: 0, pnl: 0, mtf: { quantity: 7, average_price: 90 } })];
  const { app, login } = await boot(t, (u) => u.pathname === '/portfolio/holdings' && { status: 200, body: JSON.stringify({ status: 'success', data }) }); await login();
  assert.deepEqual((await app.brokers.kite.holdings()).map((h) => [h.product, h.qty]), [['CNC', 15], ['CNC', 30], ['CNC', 10], ['MTF', 7]]);
});
test('orders: locked by default, one-use ticket, exact fields sent', async (t) => {
  const { req, login, sent } = await boot(t); await login();
  assert.equal((await req('/api/order/preview', order())).status, 423); assert.equal((await req('/api/trading/arm', { passphrase: 'wrong wrong wrong' })).status, 423);
  assert.equal((await req('/api/trading/arm', { passphrase: PASS })).status, 200);
  const p = (await req('/api/order/preview', order())).body; assert.equal(posts(sent, /\/orders\//).length, 0);
  const two = await Promise.all([req('/api/order/confirm', { ticket: p.ticket }), req('/api/order/confirm', { ticket: p.ticket })]); assert.deepEqual(two.map((x) => x.status).sort(), [200, 400]);
  const out = posts(sent, /\/orders\//); assert.equal(out.length, 1); const f = Object.fromEntries(new URLSearchParams(out[0].body));
  assert.deepEqual({ ...f, tag: 0 }, { tradingsymbol: 'DEMOSTEEL', exchange: 'NSE', transaction_type: 'BUY', order_type: 'LIMIT', quantity: '10', product: 'CNC', validity: 'DAY', price: '150', tag: 0 }); assert.match(f.tag, /^[A-Za-z0-9]{1,20}$/);
  const g = (await req('/api/order/preview', order({ broker: 'groww', type: 'SL', side: 'SELL', symbol: 'DEMOPOWER', price: 300, trigger: 301 }))).body; await req('/api/order/confirm', { ticket: g.ticket });
  const b = JSON.parse(posts(sent, /order\/create/)[0].body); assert.equal(b.trigger_price, 301); assert.equal(b.transaction_type, 'SELL'); assert.match(b.order_reference_id, /^[A-Za-z0-9]{8,20}$/);
  const all = (await req('/api/orders')).body.rows, mine = all.find((x) => x.open && x.broker === 'kite'); assert.equal((await req('/api/order/cancel', { broker: 'kite', id: mine.id })).status, 200);
  await req('/api/trading/disarm', {}); assert.equal((await req('/api/order/cancel', { broker: 'kite', id: mine.id })).status, 423);
});
test('orders: limits and bad input are refused before any broker call', async (t) => {
  const { req, login, sent } = await boot(t); await login(); await req('/api/trading/arm', { passphrase: PASS });
  for (const bad of [{ qty: 1000 }, { qty: 0 }, { qty: -5 }, { qty: 1.5 }, { qty: '10' }, { price: null }, { price: 150.123 }, { side: 'HOLD' }, { symbol: 'NOPE' }, { type: 'SL', price: 150, trigger: 151 }, { exchange: 'BSE' }, { broker: '__proto__' }, { product: 'NRML' }]) assert.equal((await req('/api/order/preview', order(bad))).status, 400, JSON.stringify(bad));
  assert.equal((await req('/api/settings', { maxOrderValue: 1e6, maxOrdersPerDay: 1, passphrase: 'bad bad bad bad' })).status, 423);
  await req('/api/settings', { maxOrderValue: 5000, maxOrdersPerDay: 1, passphrase: PASS });
  const a = (await req('/api/order/preview', order())).body, b = (await req('/api/order/preview', order())).body; assert.equal((await req('/api/order/confirm', { ticket: a.ticket })).status, 200); assert.equal((await req('/api/order/confirm', { ticket: b.ticket })).status, 400);
  assert.equal(posts(sent, /\/orders\//).length, 1);
});
test('orders: a lost reply is reported as unknown and never retried', async (t) => {
  const { req, login, sent } = await boot(t, (u, i) => { if (u.pathname === '/orders/regular' && i.method === 'POST') throw new Error('socket closed'); }); await login(); await req('/api/trading/arm', { passphrase: PASS });
  const p = (await req('/api/order/preview', order())).body, r = await req('/api/order/confirm', { ticket: p.ticket }); assert.equal(r.status, 502); assert.match(r.body.error, /MAY have gone through/); assert.equal(posts(sent, /\/orders\//).length, 1);
});
test('orders: market orders carry protection', async (t) => {
  const { req, login, sent } = await boot(t); await login(); await req('/api/trading/arm', { passphrase: PASS });
  const p = (await req('/api/order/preview', order({ type: 'MARKET', price: null, qty: 5 }))).body; assert.ok(p.ref.live); await req('/api/order/confirm', { ticket: p.ticket });
  const f = new URLSearchParams(posts(sent, /\/orders\//)[0].body); assert.equal(f.get('market_protection'), '-1'); assert.equal(f.get('price'), null);
});
test('lock wipes the session', async (t) => { const { req, app } = await boot(t); await req('/api/lock', {}); assert.equal(app.vault.data, null); assert.equal((await req('/api/status')).status, 401); });
test('NSE files: holiday copy ignored, series ranked, gaps detected', () => {
  const head = 'SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY\n', body = 'ABC, GB, 18-Dec-2026, 1, 1, 1, 1, 1, 1, 1, 1\nABC, EQ, 18-Dec-2026, 100, 101, 103, 99, 102, 102, 101, 500';
  assert.deepEqual(parseBhav(head + body, '2026-12-18'), { ABC: [101, 103, 99, 102, 100, 500] }); assert.equal(parseBhav(head + body, '2026-12-20'), null);
  assert.equal(gapFactor(95, 100), 1); assert.equal(gapFactor(50, 100), 0.5); assert.equal(gapFactor(null, 100), 1);
});
test('NSE feed: decoding, matching and link safety', () => {
  const [a, b] = parseRss('<item><title>Godrej Seeds &amp; Genetics Limited</title><link>javascript:alert(1)</link><description>x &lt;b&gt; |SUBJECT: Results</description><pubDate>24-Dec-2026 14:13:17</pubDate></item><item><title>A Limited - Ex-Date: 29-Dec-2026 </title><link>https://nseindia.com.evil.example/</link><description>PURPOSE:DIVIDEND |X:1</description><pubDate>24-Dec-2026 12:00:00</pubDate></item>', 'FILING');
  assert.equal(a.company, 'Godrej Seeds & Genetics Limited'); assert.equal(a.link, null); assert.equal(a.title, 'Results'); assert.equal(b.link, null); assert.equal(b.title, 'Ex-Date: 29-Dec-2026 | DIVIDEND'); assert.equal(companyKey('ABC Ltd.'), companyKey('ABC Limited'));
});
test('risk: a split does not read as a crash; index clone has beta 1', () => {
  let p = 100; const days = Array.from({ length: 60 }, (_, i) => { const r = i % 2 ? 0.01 : -0.008, n = p * (1 + r), split = i === 30; const row = split ? [p / 2, n / 2, p / 2, n / 2, p, 1] : [p, n, p, n, p, 1]; const d = [`d${i}`, { eq: { A: row }, idx: { 'Nifty 50': [p, n, p, n, p] } }]; p = n; return d; });
  const r = risk([{ nse: 'A', weight: 1 }], days); assert.ok(Math.abs(r.beta - 1) < 1e-9); assert.ok(r.worst > -0.01);
});
test('small helpers', () => {
  assert.deepEqual(parseOhlc('{open: 149.50,high: 150.50,low: 148.50,close: 149.50}'), { open: 149.5, high: 150.5, low: 148.5, close: 149.5 });
  assert.equal(new Date(nextSixAm(Date.parse('2026-12-24T09:00:00+05:30'))).toISOString(), '2026-12-25T00:30:00.000Z'); assert.equal(new Date(nextSixAm(Date.parse('2026-12-24T01:00:00+05:30'))).toISOString(), '2026-12-24T00:30:00.000Z');
  const t = totals([{ value: 10, invested: 5, pnl: 5, dayPnl: 1 }, { value: null, invested: 7, pnl: null, dayPnl: null }]); assert.equal(t.value, 10); assert.equal(t.unpriced, 1); assert.equal(t.pnlPct, 100);
  const c = (d) => ({ t: Date.parse(d + 'T00:00:00+05:30'), o: 1, h: 2, l: 1, c: 1, v: 1 }); assert.equal(weekly([c('2026-12-18'), c('2026-12-21'), c('2026-12-24')]).length, 2);
});
