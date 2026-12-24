/** Invented companies and accounts for `npm run demo` and the tests. Nothing here talks to a network. */
import { isWeekday, isoDay, addDays } from './util.mjs';

export const COMPANIES = [
  ['DEMOBANK', 'Demo Bank Limited', 'Financial Services', 812], ['DEMOSOFT', 'Demo Software Limited', 'Information Technology', 1540],
  ['DEMOOIL', 'Demo Oil & Gas Limited', 'Oil Gas & Consumable Fuels', 1290], ['DEMOPHARM', 'Demo Pharma Limited', 'Healthcare', 1105],
  ['DEMOAUTO', 'Demo Motors Limited', 'Automobile and Auto Components', 2410], ['DEMOSTEEL', 'Demo Steel Limited', 'Metals & Mining', 148],
  ['DEMOFOOD', 'Demo Foods Limited', 'Fast Moving Consumer Goods', 455], ['DEMOPOWER', 'Demo Power Limited', 'Power', 332],
  ['DEMOINFRA', 'Demo Infra Limited', 'Construction', 3120], ['DEMOTINY', 'Demo Tiny Limited', null, 64],
].map(([symbol, name, industry, px], i) => ({ symbol, name, industry, px, isin: `INE${String(i).padStart(3, '0')}D01011` }));
const S = Object.fromEntries(COMPANIES.map((c) => [c.symbol, c]));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const rnd = (seed) => { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const r2 = (x) => Math.round(x * 100) / 100;

/** options.on(url, init) may return {status, body} to override a response in tests. */
export function demoFetch({ on } = {}) {
  const start = addDays(isoDay(), -230), walk = new Map(), placed = [];
  const close = (sym, iso) => {
    let w = walk.get(sym); if (!w) walk.set(sym, w = new Map());
    if (w.has(iso)) return w.get(iso);
    let p = (S[sym]?.px ?? 24000) * 0.9, d = start;
    while (d <= iso) { if (isWeekday(d)) { const mkt = rnd('m' + d) - 0.485, own = rnd(sym + d) - 0.49; p *= 1 + 0.018 * mkt + (S[sym] ? 0.026 * own : 0); } w.set(d, p); d = addDays(d, 1); }
    return w.get(iso) ?? p;
  };
  const prevDay = (iso) => { let d = addDays(iso, -1); while (!isWeekday(d)) d = addDays(d, -1); return d; };
  const today = () => { let d = isoDay(); while (!isWeekday(d)) d = addDays(d, -1); return d; };
  const last = (s) => r2(close(s, today()) * (1 + 0.002 * Math.sin(Date.now() / 9000 + (S[s]?.px || 1))));
  const prev = (s) => r2(close(s, prevDay(today())));
  const stamp = (iso) => { const [y, m, d] = iso.split('-'); return `${d}-${MON[m - 1]}-${y}`; };
  const json = (body, status = 200) => ({ status, body: JSON.stringify(body) });
  const K = [['DEMOBANK', 120, 640], ['DEMOSOFT', 45, 1680], ['DEMOOIL', 60, 1010], ['DEMOSTEEL', 900, 112.4], ['DEMOFOOD', 150, 498]];
  const G = [['DEMOBANK', 40, 705.5], ['DEMOPHARM', 70, 880], ['DEMOAUTO', 18, 2105], ['DEMOPOWER', 210, 268.2], ['DEMOTINY', 500, 71]];

  function route(u, init) {
    const p = u.pathname, q = u.searchParams;
    if (u.hostname === 'api.kite.trade') {
      const ok = (data) => json({ status: 'success', data });
      if (p === '/session/token') return ok(init.method === 'DELETE' ? true : { access_token: 'demo-access', user_id: 'DEMO01' });
      if (p === '/portfolio/holdings') return ok(K.map(([s, qty, avg]) => { const l = last(s), c = prev(s); return { tradingsymbol: s, exchange: 'NSE', isin: S[s].isin, product: 'CNC', quantity: qty, t1_quantity: 0, collateral_quantity: 0, average_price: avg, last_price: l, close_price: c, pnl: (l - avg) * qty, day_change: l - c, day_change_percentage: (l / c - 1) * 100, mtf: { quantity: 0 } }; }));
      if (p === '/portfolio/positions') { const l = last('DEMOINFRA'); return ok({ net: [{ tradingsymbol: 'DEMOINFRA', exchange: 'NSE', product: 'MIS', quantity: 10, average_price: r2(l * 0.994), last_price: l, pnl: (l - r2(l * 0.994)) * 10 }], day: [] }); }
      if (p === '/user/margins') return ok({ equity: { enabled: true, net: 84210.5, available: { cash: 91200, collateral: 0 }, utilised: { debits: 6989.5 } }, commodity: { enabled: false } });
      if (p === '/mf/holdings') return ok([{ folio: 'DEMO/1', fund: 'Demo Index Fund - Direct Growth', tradingsymbol: 'INF000D01010', average_price: 118.2, last_price: 141.77, last_price_date: prevDay(today()), quantity: 812.44, pnl: 0 }]);
      if (p === '/orders' && init.method === 'GET') return ok([{ order_id: '900001', order_timestamp: today() + ' 09:31:12', tradingsymbol: 'DEMOINFRA', exchange: 'NSE', transaction_type: 'BUY', order_type: 'LIMIT', product: 'MIS', quantity: 10, filled_quantity: 10, price: 3100, average_price: 3098, status: 'COMPLETE', variety: 'regular' }, ...placed.filter((o) => o.k)]);
      if (p.startsWith('/orders/') && init.method === 'POST') { const f = Object.fromEntries(new URLSearchParams(init.body)), id = String(900100 + placed.length); placed.push({ ...f, k: 1, order_id: id, order_timestamp: today() + ' 10:00:00', status: 'OPEN', variety: 'regular', filled_quantity: 0 }); return ok({ order_id: id }); }
      if (p.startsWith('/orders/') && init.method === 'DELETE') { const o = placed.find((x) => x.order_id === p.split('/')[3]); if (o) o.status = 'CANCELLED'; return ok({}); }
    }
    if (u.hostname === 'api.groww.in') {
      const ok = (payload) => json({ status: 'SUCCESS', payload }), b = p.slice(3);
      if (b === '/token/api/access') return json({ token: 'demo-groww', isActive: true });
      if (b === '/holdings/user') return ok({ holdings: G.map(([s, qty, avg]) => ({ isin: S[s].isin, trading_symbol: s, quantity: qty, average_price: avg, t1_quantity: 0, pledge_quantity: 0 })) });
      if (b === '/positions/user') return ok({ positions: [] });
      if (b === '/margins/detail/user') return ok({ clear_cash: 15300, net_margin_used: 0, collateral_available: 0, equity_margin_details: { cnc_balance_available: 15300 } });
      if (b === '/order/list') return ok({ order_list: q.get('segment') === 'CASH' ? placed.filter((o) => !o.k) : [] });
      if (b === '/order/create') { const f = JSON.parse(init.body), id = 'GDEMO' + placed.length; placed.push({ ...f, groww_order_id: id, order_status: 'APPROVED', created_at: today() + 'T10:00:00', filled_quantity: 0 }); return ok({ groww_order_id: id, order_status: 'APPROVED' }); }
      if (b === '/order/cancel') { const f = JSON.parse(init.body), o = placed.find((x) => x.groww_order_id === f.groww_order_id); if (o) o.order_status = 'CANCELLED'; return ok({}); }
      const name = (k) => k.replace(/^(NSE|BSE)[_-]/, '');
      if (b === '/live-data/ltp') return ok(Object.fromEntries(q.get('exchange_symbols').split(',').map((k) => [k, last(name(k))])));
      if (b === '/live-data/quote') { const s = q.get('trading_symbol'), l = last(s), c = prev(s); return ok({ last_price: l, day_change: l - c, day_change_perc: (l / c - 1) * 100, ohlc: `{open: ${r2(c * 1.003)},high: ${r2(Math.max(l, c) * 1.008)},low: ${r2(Math.min(l, c) * 0.993)},close: ${c}}`, volume: 1284000, average_price: r2((l + c) / 2), upper_circuit_limit: r2(c * 1.1), lower_circuit_limit: r2(c * 0.9), week_52_high: r2(l * 1.2), week_52_low: r2(l * 0.7), market_cap: null, last_trade_time: Date.now(),
        depth: { buy: [1, 2, 3, 4, 5].map((i) => ({ price: r2(l - i * 0.05), quantity: Math.round(rnd(s + 'b' + i) * 4000) })), sell: [1, 2, 3, 4, 5].map((i) => ({ price: r2(l + i * 0.05), quantity: Math.round(rnd(s + 's' + i) * 4000) })) } }); }
      if (b === '/historical/candles') {
        const s = name(q.get('groww_symbol')), from = q.get('start_time').slice(0, 10), to = q.get('end_time').slice(0, 10), iv = q.get('candle_interval'), out = [];
        for (let d = from > start ? from : addDays(start, 1); d <= to; d = addDays(d, 1)) {
          if (!isWeekday(d)) continue;
          const a = close(s, prevDay(d)), z = close(s, d), n = { '5minute': 75, '15minute': 25, '1hour': 6 }[iv] || 1;
          for (let i = 0; i < n; i++) { const w = (k) => (k === 0 || k === n ? 0 : (rnd(s + d + k) - 0.5) * a * 0.006), o = a + ((z - a) * i) / n + w(i), c = a + ((z - a) * (i + 1)) / n + w(i + 1), wick = a * 0.005 * rnd(s + 'w' + d + i) * (n > 1 ? 0.3 : 1); const mins = 555 + Math.floor((i * 375) / n);
            out.push([`${d}T${n === 1 ? '00:00' : String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0')}:00`, r2(o), r2(Math.max(o, c) + wick), r2(Math.min(o, c) - wick), r2(c), Math.round(2e5 + rnd('v' + s + d + i) * 9e5), null]); }
        }
        return ok({ candles: out });
      }
    }
    if (u.hostname === 'nsearchives.nseindia.com') {
      if (p.endsWith('EQUITY_L.csv')) return { status: 200, body: 'SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOT, ISIN NUMBER, FACE VALUE\n' + COMPANIES.map((c) => `${c.symbol},${c.name},EQ,01-JAN-2010,10,1,${c.isin},10`).join('\n') };
      if (p.endsWith('ind_nifty500list.csv')) return { status: 200, body: 'Company Name,Industry,Symbol,Series,ISIN Code\n' + COMPANIES.filter((c) => c.industry).map((c) => `${c.name},${c.industry},${c.symbol},EQ,${c.isin}`).join('\n') };
      const m = /_(\d\d)(\d\d)(\d{4})\.csv$/.exec(p);
      if (m) {
        const iso = `${m[3]}-${m[2]}-${m[1]}`; if (iso >= today() || !isWeekday(iso)) return { status: 404, body: '' };
        if (p.includes('ind_close_all')) return { status: 200, body: 'h\n' + ['Nifty 50', 'Nifty Bank', 'Nifty IT'].map((n) => { const c = close(n, iso), pc = close(n, prevDay(iso)); return `${n},${m[1]}-${m[2]}-${m[3]},${r2(pc)},${r2(c * 1.004)},${r2(c * 0.996)},${r2(c)},${r2(c - pc)},0`; }).join('\n') };
        return { status: 200, body: 'SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY\n' + COMPANIES.map((c) => { const z = close(c.symbol, iso), a = close(c.symbol, prevDay(iso)); return [c.symbol, 'EQ', stamp(iso), r2(a), r2(a), r2(Math.max(a, z) * 1.004), r2(Math.min(a, z) * 0.996), r2(z), r2(z), r2(z), 500000].join(', '); }).join('\n') };
      }
      if (p.includes('/RSS/')) {
        const it = (c, t, d, h) => `<item><title>${c}</title><link>https://nsearchives.nseindia.com/</link><description>${d} |SUBJECT: ${t}</description><pubDate>${stamp(today())} ${h}</pubDate></item>`;
        const items = { Online_announcements: [it('Demo Bank Limited', 'Demo filing: Investor Presentation', 'Invented announcement for the demo', '11:20:00'), it('Demo Software Limited', 'Demo filing: Press Release', 'Invented announcement for the demo', '10:05:00'), it('Demo Infra Limited', 'Demo filing: Trading Window', 'Invented announcement for the demo', '09:40:00')], Corporate_action: [`<item><title>Demo Oil &amp; Gas Limited - Ex-Date: 05-Jan-2027</title><link>https://www.nseindia.com/x</link><description>SERIES:EQ |PURPOSE:DEMO DIVIDEND - RS 4 PER SHARE</description><pubDate>${stamp(today())} 09:00:00</pubDate></item>`] };
        return { status: 200, body: `<rss>${(items[p.split('/').pop().replace('.xml', '')] || []).join('')}</rss>` };
      }
    }
    return json({ status: 'FAILURE', message: 'demo: no such endpoint ' + p }, 404);
  }
  return async (href, init = {}) => {
    const u = new URL(href), r = on?.(u, init) || route(u, { method: 'GET', ...init });
    return new Response(r.status === 204 ? null : r.body, { status: r.status });
  };
}
