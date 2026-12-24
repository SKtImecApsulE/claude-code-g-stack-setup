import { createHash } from 'node:crypto';
import { AppError, nextSixAm, num, pool } from './util.mjs';

const BASE = 'https://api.groww.in/v1';
const DONE = new Set(['REJECTED', 'FAILED', 'EXECUTED', 'DELIVERY_AWAITED', 'CANCELLED', 'COMPLETED']);
const qs = (o) => '?' + new URLSearchParams(o);

/** Groww sends OHLC as "{open: 149.50,high: 150.50,...}", which is not JSON. */
export function parseOhlc(v) {
  if (v && typeof v === 'object') return { open: num(v.open), high: num(v.high), low: num(v.low), close: num(v.close) };
  const get = (k) => num(new RegExp(`"?${k}"?\\s*:\\s*(-?[\\d.]+)`).exec(v || '')?.[1]);
  return { open: get('open'), high: get('high'), low: get('low'), close: get('close') };
}

export class Groww {
  id = 'groww'; label = 'Groww';
  #prev = new Map(); #noLiveUntil = 0; liveNote = null;
  constructor(net, vault) { this.net = net; this.vault = vault; }
  reset() { this.#prev.clear(); this.#noLiveUntil = 0; this.liveNote = null; }
  get cfg() { return this.vault.data?.groww ?? {}; }
  get configured() { return !!(this.cfg.apiKey && (this.cfg.mode === 'totp' || this.cfg.apiSecret)); }
  get connected() { return this.configured && !!this.cfg.accessToken && Date.now() < this.cfg.expiresAt; }
  get live() { return this.connected && Date.now() > this.#noLiveUntil; }

  async login(totp) {
    const { apiKey, apiSecret, mode } = this.cfg;
    let body;
    if (mode === 'totp') {
      if (!/^\d{6}$/.test(totp || '')) throw new AppError('input', 'Enter the 6-digit code from your authenticator app');
      body = { key_type: 'totp', totp };
    } else {
      const timestamp = String(Math.floor(Date.now() / 1000));
      body = { key_type: 'approval', checksum: createHash('sha256').update(apiSecret + timestamp).digest('hex'), timestamp };
    }
    const d = await this.#call('POST', '/token/api/access', body, apiKey);
    const token = d?.token ?? d?.payload?.token;
    if (!token) throw new AppError('auth', 'Groww did not return a session. Approve the key for today on the Groww API keys page, then retry');
    Object.assign(this.cfg, { accessToken: token, expiresAt: nextSixAm(Date.now()) });
    this.reset();
    await this.vault.save();
  }
  async logout() { this.reset(); delete this.cfg.accessToken; delete this.cfg.expiresAt; await this.vault.save(); }

  async #call(method, path, body, loginKey) {
    if (!loginKey && !this.connected) throw new AppError('auth', 'Groww login needed (sessions end daily at 6 AM)');
    const used = this.cfg.accessToken, headers = { Accept: 'application/json', 'X-API-VERSION': '1.0', Authorization: `Bearer ${loginKey || used}` };
    if (body) headers['Content-Type'] = 'application/json';
    const r = await this.net(BASE + path, { method, headers, body: body && JSON.stringify(body) });
    let j; try { j = JSON.parse(r.text); } catch { /* handled below */ }
    if (r.ok && loginKey && j && j.status !== 'FAILURE') return j;
    if (r.ok && j?.status === 'SUCCESS') return j.payload;
    const msg = String(j?.error?.message || j?.message || `Groww returned HTTP ${r.status}`).slice(0, 400);
    if (r.status === 401) {
      if (!loginKey && this.vault.unlocked && this.cfg.accessToken === used) { delete this.cfg.accessToken; delete this.cfg.expiresAt; await this.vault.save(); }
      throw new AppError('auth', msg);
    }
    if (r.status === 403) throw new AppError('perm', msg);
    // Only an explicit FAILURE proves nothing happened. GA007 means this order reference already exists at Groww.
    if (r.status >= 500 || [408, 409].includes(r.status) || j?.status !== 'FAILURE' || ['GA000', 'GA003', 'GA007'].includes(j.error?.code)) throw new AppError('unknown', msg);
    if (j.error?.code === 'GA005') throw new AppError('perm', msg);
    throw new AppError('rejected', msg);
  }
  /** Live prices are a paid add-on. If Groww refuses, stop asking for a while and say so. */
  async #liveCall(path) {
    if (!this.live) throw new AppError('perm', this.liveNote || 'Groww live prices unavailable');
    try { const d = await this.#call('GET', path); this.liveNote = null; return d; } catch (e) {
      if (e.kind === 'perm') { this.#noLiveUntil = Date.now() + 10 * 60e3; this.liveNote = 'Groww refused live prices: ' + e.message; }
      throw e;
    }
  }

  async holdings() {
    const d = await this.#call('GET', '/holdings/user');
    return (d.holdings || []).filter((h) => num(h.quantity) > 0).map((h) => {
      const flags = [];
      if (num(h.t1_quantity)) flags.push(`T1:${num(h.t1_quantity)}`);
      if (num(h.pledge_quantity)) flags.push(`PLEDGED:${num(h.pledge_quantity)}`);
      const avg = num(h.average_price) || null;
      if (!avg) flags.push('NO AVG');
      return { broker: 'groww', symbol: h.trading_symbol, exchange: null, isin: h.isin || null, product: 'CNC', qty: num(h.quantity), avg,
        ltp: null, prevClose: null, dayChange: null, dayPct: null, pnl: null, priceSource: null, flags };
    });
  }
  async positions() {
    const parts = await Promise.all(['CASH', 'FNO'].map(async (segment) =>
      ((await this.#call('GET', '/positions/user' + qs({ segment }))).positions || []).map((p) => ({
        broker: 'groww', symbol: p.trading_symbol, exchange: p.exchange, segment, product: p.product, qty: num(p.quantity),
        avg: num(p.net_price), realised: num(p.realised_pnl), ltp: null, pnl: null, priceSource: null }))));
    return parts.flat();
  }
  async funds() {
    const m = await this.#call('GET', '/margins/detail/user');
    return [{ broker: 'groww', name: 'Equity', available: num(m.equity_margin_details?.cnc_balance_available), cash: num(m.clear_cash),
      used: num(m.net_margin_used), collateral: num(m.collateral_available) }];
  }
  async orders() {
    const parts = await Promise.all(['CASH', 'FNO'].map(async (segment) => {
      const all = [];
      for (let page = 0; page < 10; page++) {
        const l = (await this.#call('GET', '/order/list' + qs({ segment, page, page_size: 100 }))).order_list || [];
        all.push(...l); if (l.length < 100) break;
      }
      return all.map((o) => ({ broker: 'groww', id: String(o.groww_order_id), time: String(o.created_at || '').replace('T', ' ').slice(0, 19),
        symbol: o.trading_symbol, exchange: o.exchange, side: o.transaction_type, type: o.order_type, product: o.product, qty: num(o.quantity),
        filled: num(o.filled_quantity), price: num(o.price), trigger: num(o.trigger_price), avg: num(o.average_fill_price), status: o.order_status,
        note: o.remark || '', open: !DONE.has(o.order_status), segment }));
    }));
    return parts.flat();
  }
  /** keys such as NSE_RELIANCE -> Map(key -> price); 50 per request */
  async ltp(keys, segment = 'CASH') {
    const out = new Map(), uniq = [...new Set(keys)], chunks = [];
    for (let i = 0; i < uniq.length; i += 50) chunks.push(uniq.slice(i, i + 50));
    for (const c of chunks) {
      const d = await this.#liveCall('/live-data/ltp' + qs({ segment, exchange_symbols: c.join(',') }));
      for (const [k, v] of Object.entries(d || {})) { const p = num(v?.ltp ?? v); if (p) out.set(k, p); }
    }
    return out;
  }
  async quote(exchange, symbol, segment = 'CASH') {
    const q = await this.#liveCall('/live-data/quote' + qs({ exchange, segment, trading_symbol: symbol }));
    const side = (l) => (l || []).map((x) => ({ price: num(x.price), qty: num(x.quantity) })).filter((x) => x.price);
    return { ltp: num(q.last_price), dayChange: num(q.day_change), dayPct: num(q.day_change_perc), ...parseOhlc(q.ohlc), volume: num(q.volume),
      vwap: num(q.average_price), upper: num(q.upper_circuit_limit), lower: num(q.lower_circuit_limit), high52: num(q.week_52_high), low52: num(q.week_52_low),
      marketCap: num(q.market_cap), bids: side(q.depth?.buy), asks: side(q.depth?.sell), ts: num(q.last_trade_time) };
  }
  /** Previous close from Groww's own day change; it only moves once a day, so keep it 10 minutes. */
  async prevCloses(keys) {
    const now = Date.now(), need = keys.filter((k) => !(this.#prev.get(k)?.until > now));
    await pool(need, 4, async (k) => {
      const i = k.indexOf('_');
      try {
        const q = await this.quote(k.slice(0, i), k.slice(i + 1));
        const v = q.ltp !== null && q.dayChange !== null ? q.ltp - q.dayChange : null;
        this.#prev.set(k, { v, until: now + 600e3 });
      } catch { this.#prev.set(k, { v: null, until: now + 60e3 }); }
    });
    return new Map(keys.map((k) => [k, this.#prev.get(k)?.v ?? null]));
  }
  async candles(exchange, symbol, interval, fromMs, toMs) {
    const spanDays = /^\d+minute$/.test(interval) ? (parseInt(interval) <= 5 ? 30 : 90) : 180;
    const stamp = (ms) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
    const out = [];
    for (let a = fromMs; a < toMs; a += spanDays * 864e5) {
      const d = await this.#call('GET', '/historical/candles' + qs({ exchange, segment: 'CASH', groww_symbol: `${exchange}-${symbol}`,
        start_time: stamp(a), end_time: stamp(Math.min(toMs, a + spanDays * 864e5 - 1000)), candle_interval: interval }));
      for (const c of d.candles || []) {
        const t = typeof c[0] === 'number' ? c[0] * 1000 : Date.parse(String(c[0]).replace(' ', 'T') + '+05:30');
        if (Number.isFinite(t) && num(c[4]) !== null) out.push({ t, o: num(c[1]), h: num(c[2]), l: num(c[3]), c: num(c[4]), v: num(c[5]) });
      }
    }
    return out.sort((x, y) => x.t - y.t).filter((c, i, a) => !i || c.t !== a[i - 1].t);
  }
  async place(o) {
    const b = { trading_symbol: o.symbol, quantity: o.qty, validity: 'DAY', exchange: o.exchange, segment: 'CASH', product: o.product,
      order_type: o.type, transaction_type: o.side, order_reference_id: o.ref, price: o.type === 'MARKET' ? 0 : o.price };
    if (o.type === 'SL') b.trigger_price = o.trigger;
    const d = await this.#call('POST', '/order/create', b);
    if (['REJECTED', 'FAILED'].includes(d?.order_status)) throw new AppError('rejected', d.remark || 'Groww rejected the order');
    if (!d?.groww_order_id) throw new AppError('unknown', 'Groww sent no order number');
    return String(d.groww_order_id);
  }
  cancel(o) { return this.#call('POST', '/order/cancel', { segment: o.segment || 'CASH', groww_order_id: o.id }); }
}
