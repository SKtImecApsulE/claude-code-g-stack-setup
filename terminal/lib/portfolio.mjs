import { gapFactor } from './market.mjs';
import { isoDay } from './util.mjs';

const PARTS = ['holdings', 'positions', 'funds', 'mutualFunds'];

export class Portfolio {
  #good = { kite: {}, groww: {} }; #cache = null; #job = null; #gen = 0;
  constructor(brokers, market) { this.brokers = brokers; this.market = market; }
  clear() { this.#good = { kite: {}, groww: {} }; this.#cache = null; this.#job = null; this.#gen++; }
  forget(id) { this.#good[id] = {}; this.#cache = null; this.#job = null; this.#gen++; }

  get({ maxAge = 8000 } = {}) {
    if (this.#cache && Date.now() - this.#cache.asOf < maxAge) return Promise.resolve(this.#cache);
    if (!this.#job) {
      const gen = this.#gen, job = this.#build().then((v) => { if (gen === this.#gen) this.#cache = v; return v; })
        .finally(() => { if (this.#job === job) this.#job = null; });
      this.#job = job;
    }
    return this.#job;
  }

  async #build() {
    const good = { ...this.#good }, gen = this.#gen, status = {}; // the copy keeps a late reply out of a newly connected account
    await Promise.all(Object.values(this.brokers).map(async (b) => {
      const s = (status[b.id] = { label: b.label, configured: b.configured, connected: b.connected, errors: {}, parts: {}, asOf: null, stale: false });
      if (b.connected) {
        await Promise.all(PARTS.filter((p) => b[p]).map(async (p) => {
          try { good[b.id][p] = { at: Date.now(), rows: await b[p]() }; } catch (e) { s.errors[p] = e.message; }
        }));
      }
      s.connected = b.connected;
      for (const p of PARTS) s.parts[p] = good[b.id][p]?.at ?? null;
      const h = good[b.id].holdings;
      s.asOf = h?.at ?? null;
      s.stale = !!h && (!b.connected || !!s.errors.holdings);
    }));
    const rows = (p) => Object.values(good).flatMap((g) => (g[p]?.rows || []).map((r) => ({ ...r })));
    const holdings = rows('holdings'), positions = rows('positions'), funds = rows('funds'), mutualFunds = rows('mutualFunds');

    if (gen !== this.#gen) return this.get();
    const eq = await this.market.equities().catch(() => null);
    for (const h of holdings) {
      const m = (h.isin && eq?.byIsin.get(h.isin)) || eq?.bySymbol.get(h.symbol);
      h.nse = m?.symbol ?? null; h.name = m?.name ?? h.symbol; h.industry = m?.industry ?? null;
      if (!h.exchange) h.exchange = m ? 'NSE' : 'BSE';
    }
    await this.#priceGroww(holdings, positions, !status.kite.stale);
    if (status.kite.stale) for (const h of holdings) if (h.broker === 'kite') h.priceSource = 'Zerodha, old';

    for (const h of holdings) {
      h.invested = h.avg !== null ? h.qty * h.avg : null;
      h.value = h.ltp !== null ? h.qty * h.ltp : null;
      if (h.pnl === null && h.value !== null && h.invested !== null) h.pnl = h.value - h.invested;
      h.pnlPct = h.pnl !== null && h.invested ? (h.pnl / h.invested) * 100 : null;
      h.dayPnl = h.dayChange !== null ? h.dayChange * h.qty : null;
    }
    return { asOf: Date.now(), holdings, positions, funds, mutualFunds, status, totals: totals(holdings),
      liveNote: this.brokers.groww.liveNote };
  }

  /** Groww's holdings carry no prices. Use Groww live, else Zerodha's price for the same share, else NSE's last close. */
  async #priceGroww(holdings, positions, kiteFresh) {
    const g = this.brokers.groww;
    const mine = holdings.filter((h) => h.broker === 'groww'), pos = positions.filter((p) => p.broker === 'groww');
    if (!mine.length && !pos.length) return;
    const key = (h) => (h.nse ? `NSE_${h.nse}` : `${h.exchange}_${h.symbol}`);
    if (g.live) {
      try {
        const cash = pos.filter((p) => p.segment !== 'FNO'), fno = pos.filter((p) => p.segment === 'FNO');
        const px = await g.ltp([...mine.map(key), ...cash.map((p) => `${p.exchange}_${p.symbol}`)]);
        const fx = fno.length ? await g.ltp(fno.map((p) => `${p.exchange}_${p.symbol}`), 'FNO') : new Map();
        const prev = await g.prevCloses(mine.map(key).filter((k) => px.has(k)));
        for (const h of mine) {
          const k = key(h), p = px.get(k); if (!p) continue;
          h.ltp = p; h.priceSource = 'Groww'; h.prevClose = prev.get(k) ?? null;
          if (h.prevClose) { h.dayChange = p - h.prevClose; h.dayPct = (h.dayChange / h.prevClose) * 100; }
        }
        for (const p of pos) { const v = (p.segment === 'FNO' ? fx : px).get(`${p.exchange}_${p.symbol}`); if (v) { p.ltp = v; p.priceSource = 'Groww'; } }
      } catch { /* fall through to the other sources; the reason is in liveNote */ }
    }
    const kite = new Map(holdings.filter((h) => kiteFresh && h.broker === 'kite' && h.ltp && h.isin).map((h) => [h.isin, h]));
    const day = mine.some((h) => h.ltp === null) || pos.some((p) => p.ltp === null) ? await this.market.latest().catch(() => null) : null;
    for (const h of mine) {
      if (h.ltp !== null) continue;
      const k = h.isin && kite.get(h.isin), r = h.nse && day?.eq[h.nse];
      if (k) Object.assign(h, { ltp: k.ltp, prevClose: k.prevClose, dayChange: k.dayChange, dayPct: k.dayPct, priceSource: 'Zerodha' });
      else if (r) {
        h.ltp = r[3]; h.priceSource = `NSE close ${day.date}`;
        // A close from an earlier date says nothing about today, so leave the day change blank then.
        if (day.date === isoDay() && r[4] && gapFactor(r[0], r[4]) === 1) { h.prevClose = r[4]; h.dayChange = r[3] - r[4]; h.dayPct = (h.dayChange / r[4]) * 100; }
      }
    }
    for (const p of pos) {
      if (p.ltp === null && p.segment === 'CASH') { const r = day?.eq[p.symbol]; if (r) { p.ltp = r[3]; p.priceSource = `NSE close ${day.date}`; } }
      if (p.qty === 0) p.pnl = p.realised;
      else if (p.ltp !== null && p.avg) p.pnl = (p.realised || 0) + (p.ltp - p.avg) * p.qty;
    }
  }
}

/** Sums only rows with known numbers and reports how many were left out. */
export function totals(rows) {
  const t = { value: 0, invested: 0, pnl: 0, dayPnl: 0, count: rows.length, unpriced: 0, noCost: 0, noDay: 0, pnlBase: 0, dayBase: 0 };
  for (const h of rows) {
    if (h.value === null) t.unpriced++; else t.value += h.value;
    if (h.invested === null) t.noCost++; else t.invested += h.invested;
    if (h.pnl !== null) { t.pnl += h.pnl; t.pnlBase += h.invested || 0; }
    if (h.dayPnl === null) t.noDay++; else { t.dayPnl += h.dayPnl; t.dayBase += h.value - h.dayPnl; }
  }
  t.pnlPct = t.pnlBase ? (t.pnl / t.pnlBase) * 100 : null;
  t.dayPct = t.dayBase ? (t.dayPnl / t.dayBase) * 100 : null;
  return t;
}

export function analyse(pf, sessions) {
  const by = new Map();
  for (const h of pf.holdings) {
    if (h.value === null) continue;
    const k = h.isin || h.symbol;
    const x = by.get(k) || by.set(k, { symbol: h.nse || h.symbol, nse: h.nse, name: h.name, industry: h.industry || 'Unclassified', value: 0, invested: 0, pnl: 0, dayPnl: 0, brokers: {} }).get(k);
    x.value += h.value; x.invested += h.invested || 0; x.pnl = h.pnl === null || x.pnl === null ? null : x.pnl + h.pnl; x.dayPnl += h.dayPnl || 0;
    x.brokers[h.broker] = (x.brokers[h.broker] || 0) + h.value;
  }
  const stocks = [...by.values()].sort((a, b) => b.value - a.value);
  const total = stocks.reduce((s, x) => s + x.value, 0);
  const meta = { status: pf.status, unpriced: pf.totals.unpriced };
  if (!total) return { total: 0, stocks: [], ...meta };
  const sec = new Map();
  for (const x of stocks) { x.weight = x.value / total; const s = sec.get(x.industry) || { name: x.industry, value: 0, count: 0 }; s.value += x.value; s.count++; sec.set(x.industry, s); }
  const hhi = stocks.reduce((s, x) => s + x.weight ** 2, 0);
  return { ...meta, total, stocks, sectors: [...sec.values()].map((s) => ({ ...s, weight: s.value / total })).sort((a, b) => b.value - a.value),
    top5: stocks.slice(0, 5).reduce((s, x) => s + x.weight, 0), effective: 1 / hhi, overlap: stocks.filter((x) => Object.keys(x.brokers).length > 1),
    risk: risk(stocks, sessions) };
}

/** What today's mix would have done over the loaded sessions. Stocks lacking full history are left out and counted. */
export function risk(stocks, sessions) {
  const days = sessions.filter(([, d]) => d.idx['Nifty 50']);
  if (days.length < 40) return { ready: false, sessions: days.length };
  const dayReturn = (r) => { const base = gapFactor(r[0], r[4]) === 1 ? r[4] : r[0]; return base ? r[3] / base - 1 : 0; };
  const usable = stocks.filter((x) => x.nse && days.filter(([, d]) => d.eq[x.nse]).length >= days.length * 0.95);
  const w = usable.reduce((s, x) => s + x.weight, 0);
  if (!w) return { ready: false, sessions: days.length };
  const p = [], m = [];
  for (const [, d] of days) {
    p.push(usable.reduce((s, x) => s + (d.eq[x.nse] ? (x.weight / w) * dayReturn(d.eq[x.nse]) : 0), 0));
    const n = d.idx['Nifty 50']; m.push(n[3] / n[4] - 1);
  }
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length, mp = mean(p), mm = mean(m);
  const cov = (a, ma, b, mb) => a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0) / (a.length - 1);
  let peak = 1, eq = 1, dd = 0; for (const r of p) { eq *= 1 + r; peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1); }
  const sorted = [...p].sort((a, b) => a - b), worst = p.indexOf(sorted[0]), vm = cov(m, mm, m, mm);
  return { ready: true, sessions: days.length, from: days[0][0], to: days.at(-1)[0], coverage: w, vol: Math.sqrt(cov(p, mp, p, mp) * 252),
    niftyVol: Math.sqrt(vm * 252), beta: vm ? cov(p, mp, m, mm) / vm : null, var95: sorted[Math.floor(p.length * 0.05)],
    worst: sorted[0], worstDate: days[worst][0], drawdown: dd, ret: eq - 1, niftyRet: m.reduce((s, r) => s * (1 + r), 1) - 1 };
}
