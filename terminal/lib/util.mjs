export class AppError extends Error {
  // kind: auth | perm | rejected | unknown | network | input | locked
  constructor(kind, message, extra = {}) { super(message); this.kind = kind; Object.assign(this, extra); }
}
export const num = (v) => {
  if (v === null || v === undefined || v === '' || v === '-') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
};

const IST = 5.5 * 3600e3;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Date whose UTC getters read as India time. */
export const ist = (ms = Date.now()) => new Date(ms + IST);
export const isoDay = (ms = Date.now()) => ist(ms).toISOString().slice(0, 10);
export const isWeekday = (iso) => ![0, 6].includes(new Date(iso + 'T00:00:00Z').getUTCDay());
export const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/** "23-Dec-2026" or "24-Dec-2026 14:13:52" (India time) -> epoch ms */
export function parseIstStamp(s) {
  const m = /^\s*(\d{1,2})-([A-Za-z]{3})-(\d{4})(?:\s+(\d\d):(\d\d)(?::(\d\d))?)?/.exec(s || '');
  if (!m) return null;
  const mo = MON.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
  return mo < 0 ? null : Date.UTC(+m[3], mo, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - IST;
}
/** Broker sessions end at 6:00 AM India time after the login. */
export function nextSixAm(ms) {
  const d = ist(ms);
  const six = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 6) - IST;
  return ms < six ? six : six + 864e5;
}
export function marketState(ms = Date.now()) {
  const d = ist(ms), mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (!isWeekday(isoDay(ms))) return 'CLOSED';
  if (mins >= 540 && mins < 555) return 'PRE-OPEN';
  return mins >= 555 && mins < 930 ? 'OPEN' : 'CLOSED';
}
export async function pool(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}
