import { createHash } from 'node:crypto';
import { AppError, nextSixAm, num } from './util.mjs';

const BASE = 'https://api.kite.trade';
const DONE = new Set(['COMPLETE', 'CANCELLED', 'REJECTED']);

export class Kite {
  id = 'kite'; label = 'Zerodha';
  constructor(net, vault) { this.net = net; this.vault = vault; }
  get cfg() { return this.vault.data?.kite ?? {}; }
  get configured() { return !!(this.cfg.apiKey && this.cfg.apiSecret); }
  get connected() { return this.configured && !!this.cfg.accessToken && Date.now() < this.cfg.expiresAt; }
  loginUrl(state) {
    return 'https://kite.zerodha.com/connect/login?v=3&api_key=' + encodeURIComponent(this.cfg.apiKey)
      + '&redirect_params=' + encodeURIComponent('state=' + state);
  }
  async exchange(requestToken) {
    const { apiKey, apiSecret } = this.cfg;
    const checksum = createHash('sha256').update(apiKey + requestToken + apiSecret).digest('hex');
    const d = await this.#call('POST', '/session/token', { api_key: apiKey, request_token: requestToken, checksum }, false);
    Object.assign(this.cfg, { accessToken: d.access_token, userId: d.user_id, expiresAt: nextSixAm(Date.now()) });
    await this.vault.save();
  }
  async logout() {
    const { apiKey, accessToken } = this.cfg;
    if (accessToken) {
      await this.#call('DELETE', `/session/token?api_key=${encodeURIComponent(apiKey)}&access_token=${encodeURIComponent(accessToken)}`).catch(() => {});
    }
    await this.#drop();
  }
  /** `used` is the token the failing request carried: a late reply to an old session must not end a newer one. */
  async #drop(used = this.cfg.accessToken) { if (this.vault.unlocked && this.cfg.accessToken === used) { delete this.cfg.accessToken; delete this.cfg.expiresAt; await this.vault.save(); } }

  async #call(method, path, form, auth = true) {
    if (auth && !this.connected) throw new AppError('auth', 'Zerodha login needed (sessions end daily at 6 AM)');
    const headers = { 'X-Kite-Version': '3' }, used = this.cfg.accessToken;
    if (auth) headers.Authorization = `token ${this.cfg.apiKey}:${this.cfg.accessToken}`;
    if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    const r = await this.net(BASE + path, { method, headers, body: form && new URLSearchParams(form).toString() });
    let j; try { j = JSON.parse(r.text); } catch { /* handled below */ }
    if (r.ok && j?.status === 'success') return j.data;
    const msg = String(j?.message || `Zerodha returned HTTP ${r.status}`).slice(0, 400);
    if (j?.error_type === 'TokenException') { if (auth) await this.#drop(used); throw new AppError('auth', msg); }
    // Only a well-formed 4xx error proves nothing happened. 408 and 409 do not.
    if (r.status >= 500 || r.ok || j?.status !== 'error' || [408, 409].includes(r.status)) throw new AppError('unknown', msg);
    throw new AppError(j.error_type === 'PermissionException' ? 'perm' : 'rejected', msg);
  }

  async holdings() {
    const rows = [];
    for (const h of await this.#call('GET', '/portfolio/holdings')) {
      const avg = num(h.average_price) || null, ltp = num(h.last_price) || null, pnl = ltp && avg ? num(h.pnl) : null;
      const pledged = num(h.collateral_quantity) || 0, t1 = num(h.t1_quantity) || 0;
      let qty = (num(h.quantity) || 0) + t1;
      // Zerodha reports pledged shares separately. Its own P&L tells us whether they are already in the quantity.
      if (pledged && !(pnl !== null && ltp && avg !== ltp
        && Math.abs(pnl - (ltp - avg) * qty) < Math.abs(pnl - (ltp - avg) * (qty + pledged)))) qty += pledged;
      const base = { broker: 'kite', symbol: h.tradingsymbol, exchange: h.exchange, isin: h.isin || null, ltp,
        prevClose: num(h.close_price) || null, dayChange: ltp ? num(h.day_change) : null, dayPct: ltp ? num(h.day_change_percentage) : null,
        priceSource: 'Zerodha', flags: [] };
      if (qty > 0) {
        const flags = [];
        if (t1) flags.push(`T1:${t1}`);
        if (pledged) flags.push(`PLEDGED:${pledged}`);
        if (h.discrepancy) flags.push('CHECK AVG');
        rows.push({ ...base, product: h.product, qty, avg, pnl, flags });
      }
      const mq = num(h.mtf?.quantity) || 0;
      if (mq > 0) rows.push({ ...base, product: 'MTF', qty: mq, avg: num(h.mtf.average_price) || null, pnl: null, flags: ['MTF'] });
    }
    return rows;
  }
  async positions() {
    return (await this.#call('GET', '/portfolio/positions')).net.map((p) => ({
      broker: 'kite', symbol: p.tradingsymbol, exchange: p.exchange, product: p.product, qty: num(p.quantity),
      avg: num(p.average_price), ltp: num(p.last_price) || null, pnl: num(p.pnl), priceSource: 'Zerodha' }));
  }
  async funds() { // these GETs are small and independent
    const m = await this.#call('GET', '/user/margins');
    const row = (name, s) => s?.enabled && { broker: 'kite', name, available: num(s.net), cash: num(s.available?.cash),
      used: num(s.utilised?.debits), collateral: num(s.available?.collateral) };
    return [row('Equity', m.equity), row('Commodity', m.commodity)].filter(Boolean);
  }
  async mutualFunds() {
    return (await this.#call('GET', '/mf/holdings')).map((f) => {
      const qty = num(f.quantity), avg = num(f.average_price), nav = num(f.last_price) || null;
      return { broker: 'kite', name: f.fund, folio: f.folio, isin: f.tradingsymbol, qty, avg, ltp: nav, navDate: f.last_price_date || null,
        invested: qty * avg, value: nav && qty * nav, pnl: nav && qty * (nav - avg) };
    });
  }
  async orders() {
    return (await this.#call('GET', '/orders')).map((o) => ({
      broker: 'kite', id: String(o.order_id), time: o.order_timestamp, symbol: o.tradingsymbol, exchange: o.exchange, side: o.transaction_type,
      type: o.order_type, product: o.product, qty: num(o.quantity), filled: num(o.filled_quantity), price: num(o.price), trigger: num(o.trigger_price),
      avg: num(o.average_price), status: o.status, note: o.status_message || '', open: !DONE.has(o.status), variety: o.variety }));
  }
  async place(o) {
    const f = { tradingsymbol: o.symbol, exchange: o.exchange, transaction_type: o.side, order_type: o.type,
      quantity: String(o.qty), product: o.product, validity: 'DAY', tag: o.ref };
    if (o.type !== 'MARKET') f.price = String(o.price);
    if (o.type === 'SL') f.trigger_price = String(o.trigger);
    if (o.type === 'MARKET') f.market_protection = '-1'; // exchanges reject unprotected market orders sent by API
    const id = (await this.#call('POST', `/orders/${o.amo ? 'amo' : 'regular'}`, f))?.order_id;
    if (!id) throw new AppError('unknown', 'Zerodha sent no order number');
    return String(id);
  }
  cancel(o) { return this.#call('DELETE', `/orders/${encodeURIComponent(o.variety)}/${encodeURIComponent(o.id)}`); }
}
