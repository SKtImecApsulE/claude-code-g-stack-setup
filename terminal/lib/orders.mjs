import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError, isoDay } from './util.mjs';

const ARM_MS = 15 * 60e3, TICKET_MS = 60e3;
const pick = (v, list, what) => { if (!list.includes(v)) throw new AppError('input', `Invalid ${what}`); return v; };
const price = (v, what) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) throw new AppError('input', `${what} must be a positive amount with at most 2 decimals`);
  return v;
};

/**
 * Nothing reaches a broker unless: trading was unlocked with the passphrase in the last 15 minutes, the server priced
 * and checked the exact order, and that one-use ticket was confirmed within 60 seconds. Orders are never retried.
 */
export class Orders {
  #armedUntil = 0; #tickets = new Map(); #busy = false;
  constructor({ brokers, vault, market, portfolio, priceOf, dir }) { Object.assign(this, { brokers, vault, market, portfolio, priceOf, log: path.join(dir, 'orders.jsonl') }); }
  get sending() { return this.#busy; }
  get armedUntil() { return this.#armedUntil > Date.now() ? this.#armedUntil : 0; }
  async arm(pass) { await this.vault.verify(pass); this.#armedUntil = Date.now() + ARM_MS; return this.#armedUntil; }
  disarm() { this.#armedUntil = 0; this.#tickets.clear(); }
  /** Ties a ticket to the login it was checked against. */
  #login(id) { const c = this.brokers[id].cfg; return `${c.apiKey}:${c.accessToken}`; }
  #needArmed() { if (!this.armedUntil) throw new AppError('locked', 'Trading is locked. Unlock it with your passphrase first'); }

  async #audit(event, o) {
    await fs.appendFile(this.log, JSON.stringify({ at: new Date().toISOString(), event, ...o }) + '\n', { mode: 0o600 });
  }
  async #sentToday() {
    let t = ''; try { t = await fs.readFile(this.log, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const today = isoDay();
    return t.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } })
      .filter((x) => x.event === 'SENDING' && isoDay(Date.parse(x.at)) === today).length;
  }

  async preview(i) {
    this.#needArmed();
    const broker = this.brokers[pick(i.broker, Object.keys(this.brokers), 'broker')];
    if (!broker.connected) throw new AppError('auth', `Log in to ${broker.label} first`);
    const o = { broker: broker.id, exchange: pick(i.exchange, ['NSE', 'BSE'], 'exchange'), symbol: String(i.symbol || '').toUpperCase(),
      side: pick(i.side, ['BUY', 'SELL'], 'side'), type: pick(i.type, ['LIMIT', 'MARKET', 'SL'], 'order type'),
      product: pick(i.product, ['CNC', 'MIS'], 'product'), qty: i.qty, amo: broker.id === 'kite' && i.amo === true };
    if (!Number.isSafeInteger(o.qty) || o.qty < 1) throw new AppError('input', 'Quantity must be a whole number of shares');
    if (o.type !== 'MARKET') o.price = price(i.price, 'Price');
    if (o.type === 'SL') {
      o.trigger = price(i.trigger, 'Trigger');
      if (o.side === 'BUY' ? o.trigger > o.price : o.trigger < o.price) throw new AppError('input', o.side === 'BUY' ? 'For a buy stop, trigger must not be above the price' : 'For a sell stop, trigger must not be below the price');
    }
    const pf = await this.portfolio.get(), { bySymbol } = await this.market.equities();
    const held = pf.holdings.filter((h) => h.broker === o.broker && (h.symbol === o.symbol || h.nse === o.symbol));
    if (o.exchange === 'NSE' ? !bySymbol.has(o.symbol) : !pf.holdings.some((h) => h.exchange === 'BSE' && h.symbol === o.symbol)) {
      throw new AppError('input', o.exchange === 'NSE' ? `${o.symbol} is not on NSE's listed companies file` : 'BSE orders are limited to BSE shares you already hold');
    }
    const ref = await this.priceOf(o.symbol, o.exchange).catch(() => null);
    const warnings = [];
    if (o.type === 'MARKET' && !ref?.live) throw new AppError('input', 'No live price for this share, so a market order cannot be checked. Use a limit order');
    const value = o.qty * (o.side === 'SELL' ? Math.max(o.price ?? 0, ref?.ltp ?? 0) : o.price ?? ref.ltp), // a sell below the market fills at the market
       { maxOrderValue, maxOrdersPerDay } = this.vault.data.settings;
    if (value > maxOrderValue) throw new AppError('input', `Order value ₹${Math.round(value).toLocaleString('en-IN')} is above your ₹${maxOrderValue.toLocaleString('en-IN')} per-order limit (change it in SET)`);
    const sent = await this.#sentToday();
    if (sent >= maxOrdersPerDay) throw new AppError('input', `Daily limit of ${maxOrdersPerDay} orders reached`);
    if (o.type === 'MARKET') warnings.push('Market order: the fill price can differ from the price shown');
    if (!ref) warnings.push('No reference price available; check the price yourself');
    else if (o.price && Math.abs(o.price / ref.ltp - 1) > 0.05) warnings.push(`Price is ${((o.price / ref.ltp - 1) * 100).toFixed(1)}% away from ${ref.ltp} (${ref.source})`);
    if (o.side === 'SELL' && o.product === 'CNC') {
      const bought = pf.positions.filter((p) => p.broker === o.broker && p.symbol === o.symbol && p.product === 'CNC').reduce((s, p) => s + p.qty, 0);
      const have = held.reduce((s, h) => s + h.qty, 0) + bought;
      if (have < o.qty) warnings.push(`You appear to hold ${have} at ${broker.label}, less than ${o.qty}`);
    }
    if (o.side === 'SELL' && o.product === 'MIS') warnings.push('Intraday sell: opens a short if you hold no position, and must be closed today');
    if (pf.status[o.broker].stale || Object.keys(pf.status[o.broker].errors).length) warnings.push('Your account data may be out of date');
    const id = randomBytes(18).toString('base64url');
    o.ref = 'DT' + randomBytes(8).toString('hex'); // 18 characters, valid as a Kite tag and a Groww reference
    for (const [k, t] of this.#tickets) if (t.until < Date.now()) this.#tickets.delete(k);
    this.#tickets.set(id, { o, value, login: this.#login(o.broker), until: Date.now() + TICKET_MS });
    return { ticket: id, order: o, value, ref, warnings, expiresIn: TICKET_MS, sentToday: sent, maxOrdersPerDay };
  }

  async confirm(ticket) {
    this.#needArmed();
    const t = this.#tickets.get(ticket);
    this.#tickets.delete(ticket); // consumed before anything else, so a double click cannot send twice
    if (!t || t.until < Date.now()) throw new AppError('input', 'This ticket expired or was already used. Review the order again');
    if (t.login !== this.#login(t.o.broker)) throw new AppError('input', 'The broker login changed since you reviewed this order. Review it again');
    if (this.#busy) throw new AppError('input', 'Another order is being sent. Review this one again');
    this.#busy = true;
    try {
      const { maxOrderValue, maxOrdersPerDay } = this.vault.data.settings;
      if (t.value > maxOrderValue || (await this.#sentToday()) >= maxOrdersPerDay) throw new AppError('input', 'Your trading limits no longer allow this order');
      await this.#audit('SENDING', t.o); // no record, no order
      try {
        const id = await this.brokers[t.o.broker].place(t.o);
        await this.#audit('ACCEPTED', { ref: t.o.ref, id }).catch(() => {});
        return { id, order: t.o };
      } catch (e) {
        const sure = e instanceof AppError && ['rejected', 'perm', 'auth'].includes(e.kind);
        await this.#audit(sure ? 'REJECTED' : 'UNKNOWN', { ref: t.o.ref, message: e.message }).catch(() => {});
        if (sure) throw new AppError('rejected', e.message + (/\bip\b/i.test(e.message) ? ' (API orders must come from the static IP registered with your broker)' : ''));
        throw new AppError('unknown', `No clear answer from the broker: ${e instanceof AppError ? e.message : 'unexpected reply'}. The order MAY have gone through. Check ORD and your broker's app before trying again`);
      }
    } finally { this.#busy = false; }
  }

  async cancel(brokerId, id) {
    this.#needArmed();
    const b = this.brokers[pick(brokerId, Object.keys(this.brokers), 'broker')];
    const o = (await b.orders()).find((x) => x.id === id);
    if (!o?.open) throw new AppError('input', 'That order is no longer open');
    await this.#audit('CANCEL', { broker: b.id, id });
    await b.cancel(o);
  }
}
