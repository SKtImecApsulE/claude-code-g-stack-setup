const C = { up: '#35d07f', down: '#ff6159', grid: '#1a1f27', ink: '#8f959e', amber: '#ffa22b', s50: '#79b0ff' };
const fmtP = (v) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ist = (t, o) => new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...o });
const sma = (a, n) => { let s = 0; return a.map((x, i) => { s += x.c; if (i >= n) s -= a[i - n].c; return i >= n - 1 ? s / n : null; }); };

/** Candles, volume, 20/50 averages and a crosshair. onHover(candle|null, sma20, sma50) feeds the readout. */
export function createChart(box, onHover) {
  const cv = document.createElement('canvas'); cv.tabIndex = 0; cv.setAttribute('role', 'img'); box.append(cv);
  const g = cv.getContext('2d'); let all = [], intraday = false, n = 120, off = 0, hover = null, a20 = [], a50 = [], drag = null;
  const AX = 66, BT = 18;
  const view = () => { const end = all.length - off, start = Math.max(0, end - n); return { start, end }; };
  function draw() {
    const w = box.clientWidth, h = box.clientHeight, d = devicePixelRatio || 1; if (!w || !h) return;
    cv.width = w * d; cv.height = h * d; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    const { start, end } = view(), v = all.slice(start, end); if (!v.length) return;
    const pw = w - AX, vh = Math.min(70, h * 0.18), ph = h - BT - vh - 8, step = pw / Math.max(v.length, 20);
    let lo = Infinity, hi = -Infinity, mv = 1;
    v.forEach((c, i) => { lo = Math.min(lo, c.l, a20[start + i] ?? c.l, a50[start + i] ?? c.l); hi = Math.max(hi, c.h, a20[start + i] ?? c.h, a50[start + i] ?? c.h); mv = Math.max(mv, c.v || 0); });
    const pad = (hi - lo || hi * 0.01) * 0.06; lo -= pad; hi += pad;
    const y = (p) => 4 + ((hi - p) / (hi - lo)) * (ph - 4), x = (i) => i * step + step / 2;
    g.font = '11px monospace'; g.lineWidth = 1; g.textBaseline = 'middle';
    const raw = (hi - lo) / Math.max(2, ph / 45), mag = 10 ** Math.floor(Math.log10(raw)), tick = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw);
    for (let p = Math.ceil(lo / tick) * tick; p < hi; p += tick) { g.strokeStyle = C.grid; g.beginPath(); g.moveTo(0, y(p)); g.lineTo(pw, y(p)); g.stroke(); g.fillStyle = C.ink; g.textAlign = 'left'; g.fillText(fmtP(p), pw + 5, y(p)); }
    g.textAlign = 'center'; let lastX = -99;
    v.forEach((c, i) => { if (x(i) - lastX < (intraday ? 105 : 80) || x(i) < 45 || x(i) > pw - 45) return; lastX = x(i); g.fillStyle = C.ink; g.fillText(ist(c.t, intraday ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false } : { day: '2-digit', month: 'short', year: '2-digit' }), x(i), h - BT / 2); });
    const bw = Math.max(1, Math.min(14, step * 0.66));
    v.forEach((c, i) => {
      const col = c.c >= c.o ? C.up : C.down; g.fillStyle = col; g.strokeStyle = col;
      g.beginPath(); g.moveTo(x(i), y(c.h)); g.lineTo(x(i), y(c.l)); g.stroke();
      const top = y(Math.max(c.o, c.c)), ht = Math.max(1, Math.abs(y(c.o) - y(c.c)));
      if (c.c >= c.o && bw > 4) { g.fillStyle = '#07090c'; g.fillRect(x(i) - bw / 2, top, bw, ht); g.strokeRect(x(i) - bw / 2, top, bw, ht); } else g.fillRect(x(i) - bw / 2, top, bw, ht);
      if (c.v) { g.globalAlpha = 0.45; g.fillStyle = col; const b = (c.v / mv) * vh; g.fillRect(x(i) - bw / 2, h - BT - b, bw, b); g.globalAlpha = 1; }
    });
    for (const [arr, col] of [[a20, C.amber], [a50, C.s50]]) { g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); let on = false; v.forEach((_, i) => { const p = arr[start + i]; if (p == null) return; on ? g.lineTo(x(i), y(p)) : g.moveTo(x(i), y(p)); on = true; }); g.stroke(); }
    const last = all.at(-1).c;
    if (last > lo && last < hi) { g.setLineDash([3, 3]); g.strokeStyle = C.amber; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y(last)); g.lineTo(pw, y(last)); g.stroke(); g.setLineDash([]); g.fillStyle = C.amber; g.fillRect(pw, y(last) - 8, AX, 16); g.fillStyle = '#000'; g.textAlign = 'left'; g.fillText(fmtP(last), pw + 5, y(last)); }
    if (hover) {
      const i = Math.max(0, Math.min(v.length - 1, Math.floor(hover.x / step)));
      g.strokeStyle = '#6b7280'; g.beginPath(); g.moveTo(x(i), 0); g.lineTo(x(i), h - BT); if (hover.y !== null && hover.y < ph) { g.moveTo(0, hover.y); g.lineTo(pw, hover.y); } g.stroke();
      if (hover.y !== null && hover.y < ph) { g.fillStyle = '#39404b'; g.fillRect(pw, hover.y - 8, AX, 16); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(fmtP(hi - ((hover.y - 4) / (ph - 4)) * (hi - lo)), pw + 5, hover.y); }
      hover.step = step; onHover(v[i], a20[start + i], a50[start + i]);
    } else onHover(all.at(-1), a20.at(-1), a50.at(-1));
  }
  const clamp = () => { n = Math.max(15, Math.min(Math.max(15, all.length), n)); off = Math.max(0, Math.min(Math.max(0, all.length - n), off)); };
  cv.addEventListener('pointermove', (e) => { const r = cv.getBoundingClientRect(); hover = { x: e.clientX - r.left, y: e.clientY - r.top }; if (drag) { off = Math.round(drag.off + (e.clientX - drag.x) / ((r.width - AX) / n)); clamp(); } draw(); });
  cv.addEventListener('pointerleave', () => { hover = null; draw(); });
  cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, off }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointerup', () => { drag = null; });
  cv.addEventListener('pointercancel', () => { drag = null; });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); n = Math.round(n * (e.deltaY > 0 ? 1.15 : 0.87)); clamp(); draw(); }, { passive: false });
  cv.addEventListener('keydown', (e) => { if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); const s = (box.clientWidth - AX) / Math.max(Math.min(n, all.length), 20); hover = { x: Math.max(0, (hover?.x ?? box.clientWidth - AX) + (e.key === 'ArrowLeft' ? -s : s)), y: null }; draw(); });
  const ro = new ResizeObserver(draw); ro.observe(box);
  return { set(c, { intraday: i, label }) { const fresh = c.length !== all.length || i !== intraday; all = c; intraday = i; a20 = sma(c, 20); a50 = sma(c, 50); if (fresh) { n = Math.min(130, Math.max(15, c.length)); off = 0; } cv.setAttribute('aria-label', label); draw(); }, destroy() { ro.disconnect(); } };
}
