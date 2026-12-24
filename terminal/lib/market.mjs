import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { AppError, addDays, isWeekday, isoDay, num, parseIstStamp, pool } from './util.mjs';

const BASE = 'https://nsearchives.nseindia.com';
const HDR = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' };
const EQUITY = ['EQ', 'BE', 'BZ', 'SM', 'ST', 'SZ'];
export const INDICES = ['Nifty 50', 'Nifty Bank', 'Nifty IT', 'Nifty Next 50', 'Nifty 500', 'India VIX'];
const FEEDS = [['FILING', 'Online_announcements'], ['RESULT', 'Financial_Results'], ['ACTION', 'Corporate_action'], ['BOARD', 'Board_Meetings']];

export function csv(text) {
  return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur.trim()); cur = ''; } else cur += c;
    }
    out.push(cur.trim()); return out;
  });
}
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unxml = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return entities[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
}).replace(/\s+/g, ' ').trim();
export const companyKey = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/\b(limited|ltd|the)\b/g, '').replace(/[^a-z0-9]/g, '');

export function parseRss(xml, type) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, b]) => {
    const g = (t) => unxml(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(b)?.[1] || '');
    const [company, ex] = g('title').split(/ - (?=Ex-Date)/);
    const desc = g('description'), subject = /\|?SUBJECT:\s*(.*)$/.exec(desc)?.[1];
    let link = null;
    try { const u = new URL(g('link')); if (u.protocol === 'https:' && /(^|\.)nseindia\.(com|in)$/.test(u.hostname)) link = u.href; } catch { /* no link */ }
    const body = desc.replace(/\s*\|SUBJECT:.*$/, '');
    const title = [ex, subject || /PURPOSE:([^|]*)/.exec(desc)?.[1]?.trim() || body.split('|')[0]].filter(Boolean).join(' | ');
    return { id: createHash('sha1').update(type + company + g('pubDate') + desc).digest('hex').slice(0, 16), type, company, title,
      body: body.replace(/\s*\|/g, ' | ').slice(0, 1500), link, ts: parseIstStamp(g('pubDate')) };
  }).filter((x) => x.company && x.ts);
}

/** NSE full bhavcopy -> { SYMBOL: [open, high, low, close, prevClose, volume] }, or null when the file is for another date. */
export function parseBhav(text, iso) {
  const [head, ...rows] = csv(text);
  if (!head?.includes('CLOSE_PRICE')) return null;
  const c = Object.fromEntries(head.map((h, i) => [h, i])), out = {}, rank = {};
  for (const r of rows) {
    const ts = parseIstStamp(r[c.DATE1]);
    // On holidays NSE serves the previous session's file under the holiday's name.
    if (ts === null || isoDay(ts) !== iso) return null;
    const k = EQUITY.indexOf(r[c.SERIES]);
    if (k < 0 || rank[r[c.SYMBOL]] <= k) continue;
    const v = ['OPEN_PRICE', 'HIGH_PRICE', 'LOW_PRICE', 'CLOSE_PRICE', 'PREV_CLOSE', 'TTL_TRD_QNTY'].map((n) => num(r[c[n]]));
    if (v[3] > 0) { out[r[c.SYMBOL]] = v; rank[r[c.SYMBOL]] = k; }
  }
  return Object.keys(out).length ? out : null;
}
export function parseIndices(text, iso) {
  const out = {};
  for (const r of csv(text).slice(1)) {
    const [d, m, y] = (r[1] || '').split('-');
    if (`${y}-${m}-${d}` !== iso) continue;
    const name = INDICES.find((n) => n.toLowerCase() === r[0].toLowerCase());
    if (name) out[name] = [num(r[2]), num(r[3]), num(r[4]), num(r[5]), num(r[5]) - num(r[6])];
  }
  return out;
}

/**
 * NSE does not restate previous closes for splits and bonuses, so a 1:1 bonus looks like a 50% crash.
 * An overnight gap this large is treated as a corporate action: returns the factor for earlier prices, else 1.
 */
export function gapFactor(open, prev) {
  if (!open || !prev) return 1;
  const r = open / prev;
  return r < 0.72 || r > 1.45 ? r : 1;
}

export class Market {
  days = new Map(); progress = null;
  #equity = null; #news = null; #loading = null; #latest = null; #newsJob = null;
  constructor(net, dir) { this.net = net; this.dir = path.join(dir, 'market'); }
  async #get(p) {
    const r = await this.net(BASE + p, { headers: HDR, timeout: 30000 });
    if (r.status === 404) return null;
    if (!r.ok) throw new AppError('network', `NSE returned HTTP ${r.status}`);
    return r.text;
  }
  async #cached(name, maxAge, make) {
    const f = path.join(this.dir, name);
    const read = async () => JSON.parse(await fs.readFile(f, 'utf8'));
    try { if (Date.now() - (await fs.stat(f)).mtimeMs < maxAge) return await read(); } catch { /* fetch it */ }
    try {
      const v = await make();
      await this.#write(name, v); return v;
    } catch (e) { try { return await read(); } catch { throw e; } }
  }
  async #write(name, v) {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const f = path.join(this.dir, name), t = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.writeFile(t, JSON.stringify(v)); await fs.rename(t, f);
  }

  /** Listed companies with ISIN and, for Nifty 500 names, NSE's industry. */
  equities() {
    return (this.#equity ??= (async () => {
      const list = await this.#cached('equities.json', 24 * 3600e3, async () => {
        const [eq, n500] = await Promise.all([this.#get('/content/equities/EQUITY_L.csv'), this.#get('/content/indices/ind_nifty500list.csv')]);
        if (!eq) throw new AppError('network', 'NSE company list unavailable');
        const ind = new Map(csv(n500 || '').slice(1).map((r) => [r[4], r[1]]));
        return csv(eq).slice(1).map((r) => ({ symbol: r[0], name: r[1], series: r[2], isin: r[6], industry: ind.get(r[6]) || null }));
      });
      const by = (k) => new Map(list.map((x) => [k(x), x]));
      setTimeout(() => { this.#equity = null; }, 24 * 3600e3).unref();
      return { list, bySymbol: by((x) => x.symbol), byIsin: by((x) => x.isin), byName: by((x) => companyKey(x.name)) };
    })().catch((e) => { this.#equity = null; throw e; }));
  }
  async search(q) {
    const s = q.trim().toUpperCase(); if (!s) return [];
    const { list } = await this.equities(), scored = [];
    for (const x of list) {
      const n = x.name.toUpperCase();
      const k = x.symbol === s ? 0 : x.symbol.startsWith(s) ? 1 : n.startsWith(s) ? 2 : n.includes(' ' + s) ? 3 : x.symbol.includes(s) ? 4 : -1;
      if (k >= 0) scored.push([k, x]);
    }
    return scored.sort((a, b) => a[0] - b[0] || a[1].symbol.length - b[1].symbol.length).slice(0, 12).map(([, x]) => x);
  }

  /** One session's official prices, or null when the exchange was shut or has not published yet. */
  async day(iso) {
    if (this.days.has(iso)) return this.days.get(iso);
    const name = `day-${iso}.json`;
    try { const v = JSON.parse(await fs.readFile(path.join(this.dir, name), 'utf8')); this.days.set(iso, v); return v; } catch { /* fetch */ }
    const [y, m, d] = iso.split('-');
    const text = await this.#get(`/products/content/sec_bhavdata_full_${d}${m}${y}.csv`);
    const eq = text && parseBhav(text, iso);
    if (!eq) {
      if (iso < addDays(isoDay(), -3)) { this.days.set(iso, null); await this.#write(name, null); } // settled: a holiday
      return null;
    }
    const it = await this.#get(`/content/indices/ind_close_all_${d}${m}${y}.csv`).catch(() => null);
    const idx = it ? parseIndices(it, iso) : {};
    const v = { eq, idx };
    if (Object.keys(idx).length) { this.days.set(iso, v); await this.#write(name, v); }
    return v;
  }
  async latest() {
    if (this.#latest?.until > Date.now()) return this.#latest.v;
    let iso = isoDay();
    for (let i = 0; i < 12; i++, iso = addDays(iso, -1)) {
      if (!isWeekday(iso)) continue;
      const d = await this.day(iso);
      if (d) { const v = { date: iso, ...d }; this.#latest = { v, until: Date.now() + 10 * 60e3 }; return v; }
    }
    throw new AppError('network', 'No recent NSE price file found');
  }
  /** Load past sessions in the background; callers read whatever has arrived. */
  loadHistory(sessions = 125) {
    return (this.#loading ??= (async () => {
      const want = []; let iso = isoDay();
      while (want.length < sessions * 1.06) { if (isWeekday(iso)) want.push(iso); iso = addDays(iso, -1); }
      this.progress = { done: 0, total: want.length, failed: 0 };
      await pool(want, 4, async (d) => { await this.day(d).catch(() => { this.progress.failed++; }); this.progress.done++; });
      this.progress.complete = true;
    })().finally(() => { setTimeout(() => { this.#loading = null; }, 30 * 60e3).unref(); }));
  }
  sessions() { return [...this.days].filter(([, v]) => v).sort(([a], [b]) => (a < b ? -1 : 1)); }
  /** Daily candles with earlier prices scaled across split/bonus gaps. */
  candles(symbol) {
    const out = [], adjusted = [];
    for (const [iso, d] of this.sessions()) {
      const r = d.eq[symbol] || d.idx[symbol];
      if (!r) continue;
      const [o, h, l, c, prev, v] = r;
      const f = d.eq[symbol] ? gapFactor(o, prev) : 1;
      if (f !== 1 && out.length) { for (const x of out) { x.o *= f; x.h *= f; x.l *= f; x.c *= f; if (x.v) x.v /= f; } adjusted.push(iso); }
      out.push({ t: Date.parse(iso + 'T00:00:00+05:30'), o: o ?? c, h: h ?? c, l: l ?? c, c, v: v ?? null });
    }
    return { candles: out, adjusted };
  }

  news() {
    if (this.#news?.until > Date.now()) return Promise.resolve(this.#news);
    return (this.#newsJob ??= this.#loadNews().finally(() => { this.#newsJob = null; }));
  }
  async #loadNews() {
    let old = [];
    try { old = JSON.parse(await fs.readFile(path.join(this.dir, 'news.json'), 'utf8')); } catch { /* first run */ }
    const { byName } = await this.equities().catch(() => ({ byName: new Map() }));
    const failed = [], seen = new Map(old.map((x) => [x.id, x]));
    await Promise.all(FEEDS.map(async ([type, file]) => {
      try {
        const xml = await this.#get(`/content/RSS/${file}.xml`);
        if (!xml) throw new Error('missing');
        for (const x of parseRss(xml, type)) seen.set(x.id, { ...x, symbol: byName.get(companyKey(x.company))?.symbol || null });
      } catch { failed.push(type); }
    }));
    const cut = Date.now() - 45 * 864e5;
    const items = [...seen.values()].filter((x) => x.ts > cut).sort((a, b) => b.ts - a.ts).slice(0, 15000);
    if (failed.length < FEEDS.length) await this.#write('news.json', items);
    return (this.#news = { items, failed, asOf: Date.now(), until: Date.now() + (failed.length ? 60e3 : 300e3) });
  }
}
