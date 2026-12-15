
// ---------- workbench sliders, formats and drawings
const WB_PARAMS = ['wb_g', 'wb_m', 'wb_cx', 'wb_tax', 'wb_rate', 'wb_payout', 'wb_rf', 'wb_beta', 'wb_erp', 'wb_kd', 'wb_dw', 'wb_tg', 'wb_exit',
  'wb_evx', 'wb_pex', 'wb_prem', 'wb_srx', 'wb_srr', 'wb_sram', 'wb_jrx', 'wb_jrr', 'wb_fees', 'wb_sweep', 'wb_lexit', 'wb_years'];
fm.f.yrs = (v) => Math.round(v) + (Math.round(v) === 1 ? ' year' : ' years');
Object.assign(fm.LEVERS, {
  wb_g: {fixed: 0, fmt: 'sppt'}, wb_m: {fixed: 0, fmt: 'sppt'}, wb_cx: {fixed: 0, fmt: 'sppt'},
  wb_tax: {src: 'wb_base', row: 0, field: 'tax0', fmt: 'pct'}, wb_rate: {src: 'wb_base', row: 0, field: 'rate0', fmt: 'pct2'},
  wb_payout: {src: 'wb_base', row: 0, field: 'payout0', fmt: 'pct0'},
  wb_rf: {src: 'wb_base', row: 0, field: 'rf', fmt: 'pct2'}, wb_beta: {src: 'wb_base', row: 0, field: 'beta', fmt: 'num2'},
  wb_erp: {src: 'wb_base', row: 0, field: 'erp', fmt: 'pct2'}, wb_kd: {src: 'wb_base', row: 0, field: 'kd', fmt: 'pct2'},
  wb_dw: {src: 'wb_base', row: 0, field: 'dw', fmt: 'pct0'}, wb_tg: {src: 'wb_base', row: 0, field: 'tg', fmt: 'pct'},
  wb_exit: {src: 'wb_base', row: 0, field: 'exit', fmt: 'x'},
  wb_evx: {src: 'wb_comps_val', row: 0, field: 'median_ev', fmt: 'x'}, wb_pex: {src: 'wb_comps_val', row: 0, field: 'median_pe', fmt: 'x'},
  wb_prem: {src: 'wb_base', row: 0, field: 'l_prem', fmt: 'pct0'}, wb_srx: {src: 'wb_base', row: 0, field: 'l_sr_x', fmt: 'x'},
  wb_srr: {src: 'wb_base', row: 0, field: 'l_sr_rate', fmt: 'pct2'}, wb_sram: {src: 'wb_base', row: 0, field: 'l_sr_am', fmt: 'pct'},
  wb_jrx: {src: 'wb_base', row: 0, field: 'l_jr_x', fmt: 'x'}, wb_jrr: {src: 'wb_base', row: 0, field: 'l_jr_rate', fmt: 'pct2'},
  wb_fees: {src: 'wb_base', row: 0, field: 'l_fees', fmt: 'pct'}, wb_sweep: {src: 'wb_base', row: 0, field: 'l_sweep', fmt: 'pct0'},
  wb_lexit: {src: 'wb_lbo', row: 0, field: 'exit_default', fmt: 'x'}, wb_years: {src: 'wb_base', row: 0, field: 'l_years', fmt: 'yrs'},
});

const WBF = (() => {
  const base = () => { const d = dash.data('wb_base'); return d.status === 'ok' && d.data && d.data[0] ? d.data[0] : null; };
  const big = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : (v < 0 ? '−' : '') + d3.format(',.0f')(Math.abs(v)));
  const ps = (v) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const b = base(), cur = b ? b.currency : '';
    try { return new Intl.NumberFormat('en', {style: 'currency', currency: cur, maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0}).format(v); }
    catch { return (cur ? cur + ' ' : '') + (Math.abs(v) < 100 ? v.toFixed(2) : d3.format(',.0f')(v)); }
  };
  const fmt = (name, v) => {
    if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return '—';
    if (name === 'ps') return ps(v);
    if (name === 'amt') return big(v);
    if (name === 'text') return String(v);
    return fm.f[name](v);
  };
  return {base, big, ps, fmt};
})();

// a figure from a workbench calc: data-src, data-f, data-fmt (ps, amt, text or a page format), data-row-i
dash.draw('wbv', (el) => {
  const d = dash.data(el.dataset.src);
  fm.unskel(el, d.status);
  el.classList.remove('good', 'bad');
  const row = d.status === 'ok' && d.data ? d.data[Number(el.dataset.rowI || 0)] : null;
  if (!row) { el.textContent = '—'; return; }
  const v = row[el.dataset.f];
  el.textContent = WBF.fmt(el.dataset.fmt, v);
  if (el.dataset.fmt === 'spct' && typeof v === 'number') el.classList.add(v >= 0 ? 'good' : 'bad');
});

dash.draw('wb-pick', (sel) => {
  const d = dash.data('companies'), b = WBF.base();
  const rows = d.status === 'ok' ? d.data.filter((r) => r && r.company) : [];
  const name = (r) => { const c = wb.obj(r.company); return (c.name || r.id) + (c.ticker ? ' (' + c.ticker + ')' : ''); };
  sel.replaceChildren(...rows.map((r) => new Option(name(r), r.id)));
  if (!rows.length) sel.appendChild(new Option(d.status === 'loading' ? 'Loading…' : 'No companies saved yet', ''));
  sel.value = b ? b.id : '';
  sel.onchange = () => dash.setParams({wb_co: sel.value, ...Object.fromEntries(WB_PARAMS.map((k) => [k, null]))});
});

dash.draw('wb-meta', (el) => {
  const b = WBF.base();
  el.replaceChildren();
  if (!b) { el.textContent = dash.data('companies').status === 'loading' ? '' : 'The library is empty: upload a company on the template below.'; return; }
  const bits = ['Figures in ' + b.currency + ' ' + b.units, b.years.length + ' year' + (b.years.length > 1 ? 's' : '') + ' of history (' + b.years.join(', ') + ')',
    'price ' + WBF.ps(b.price) + (b.price_date ? ' at ' + b.price_date : ''), b.peers.length + ' peer' + (b.peers.length === 1 ? '' : 's')];
  if (b.saved_at) bits.push('saved ' + String(b.saved_at).slice(0, 10) + (b.file ? ' from ' + b.file : ''));
  el.textContent = bits.join(' · ') + '.' + (b.source ? ' Source: ' + b.source + '.' : '');
});

dash.draw('wb-assumed', (el) => {
  const b = WBF.base();
  el.replaceChildren();
  if (!b || !b.assumed.length) { el.hidden = true; return; }
  el.hidden = false;
  const s = document.createElement('b'); s.textContent = 'Not in the file, so defaults are used: ';
  el.append(s, b.assumed.join('; ') + '.');
});

// upload, preview, save, remove, template download
dash.draw('wb-upload', {
  mount(el) {
    const box = el.closest('#wb-library') || document;
    const state = {pending: null, confirmDel: false};
    const msg = (text, bad) => {
      el.replaceChildren();
      const p = document.createElement('p'); p.textContent = text; if (bad) p.className = 'bad'; el.appendChild(p);
    };
    const preview = (res) => {
      el.replaceChildren();
      const d = res.doc, c = d.company, n = d.years.length;
      const h = document.createElement('p');
      h.textContent = 'Read ' + c.name + (c.ticker ? ' (' + c.ticker + ')' : '') + ': ' + n + ' year' + (n > 1 ? 's' : '') + ' (' + d.years.join(', ') + '), '
        + d.peers.length + ' peer' + (d.peers.length === 1 ? '' : 's') + ', revenue ' + WBF.big(d.hist.rev[n - 1]) + ' and EBITDA ' + WBF.big(d.hist.ebitda[n - 1])
        + ' ' + c.currency + ' ' + c.units + ' in ' + d.years[n - 1] + '.';
      el.appendChild(h);
      if (res.notes.length) { const q = document.createElement('p'); q.className = 'muted'; q.textContent = res.notes.join('; ') + '.'; el.appendChild(q); }
      const exists = (dash.data('companies').data || []).some((r) => r.id === res.id);
      const row = document.createElement('div'); row.className = 'row'; row.style.justifyContent = 'flex-start';
      const save = document.createElement('button'); save.type = 'button'; save.className = 'btn';
      save.textContent = exists ? 'Replace the saved ' + c.name : 'Save to the library';
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn'; cancel.textContent = 'Cancel';
      row.append(save, cancel); el.appendChild(row);
      cancel.onclick = () => { state.pending = null; el.replaceChildren(); };
      save.onclick = async () => {
        save.disabled = true;
        try {
          const db = await claude.use('db');
          if (!db) throw new Error('no db');
          await db.doc('data/library/companies/' + res.id).set(res.doc);
          state.pending = null;
          msg('Saved ' + c.name + ' to the library.');
          dash.setParams({wb_co: res.id, ...Object.fromEntries(WB_PARAMS.map((k) => [k, null]))});
        } catch (e) {
          save.disabled = false;
          msg('Not saved: saving companies needs edit access to this dashboard.', true);
        }
      };
    };
    const onFile = async (input) => {
      const file = input.files && input.files[0];
      if (!file) return;
      msg('Reading ' + file.name + '…');
      try {
        const grid = /\.csv$|\.txt$/i.test(file.name) ? wb.readCsv(await file.text()) : await wb.readXlsx(await file.arrayBuffer());
        const res = wb.parse(grid, file.name);
        if (res.errors.length) {
          el.replaceChildren();
          const p = document.createElement('p'); p.className = 'bad'; p.textContent = file.name + ' can\'t be used yet:'; el.appendChild(p);
          const ul = document.createElement('ul'); res.errors.forEach((t) => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
          el.appendChild(ul);
        } else { state.pending = res; preview(res); }
      } catch (e) {
        msg('Could not read ' + file.name + ': ' + (e && e.message ? e.message : 'unknown error') + ' Save it as .xlsx or .csv from the template.', true);
      }
      input.value = '';
    };
    box.querySelectorAll('input[type=file][data-wb-file]').forEach((i) => i.addEventListener('change', () => onFile(i)));
    box.querySelectorAll('[data-wb-template]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        const downloads = await claude.use('downloads');
        if (!downloads) throw {code: 'unavailable'};
        const bin = atob(WB_TEMPLATE_B64), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        await downloads.save({filename: btn.dataset.wbTemplate === 'example' ? 'reliance_example.xlsx' : 'company_template.xlsx',
          data: btn.dataset.wbTemplate === 'example' ? Uint8Array.from(atob(WB_EXAMPLE_B64), (ch) => ch.charCodeAt(0)) : bytes});
      } catch (e) {
        if (e && e.code === 'declined') return;
        msg('The template could not be downloaded here' + (e && e.code ? ' (' + e.code + ')' : '') + '. It is also in the repository at templates/company_template.xlsx.', true);
      }
    }));
    box.querySelectorAll('[data-wb-remove]').forEach((btn) => btn.addEventListener('click', async () => {
      const b = WBF.base();
      if (!b) return;
      if (!state.confirmDel) { state.confirmDel = true; msg('Press "Remove" again to delete ' + b.name + ' from the library for everyone.'); setTimeout(() => { state.confirmDel = false; }, 8000); return; }
      state.confirmDel = false;
      try {
        const db = await claude.use('db');
        if (!db) throw new Error('no db');
        await db.doc('data/library/companies/' + b.id).delete();
        msg('Removed ' + b.name + '.');
        dash.setParams({wb_co: '', ...Object.fromEntries(WB_PARAMS.map((k) => [k, null]))});
      } catch { msg('Not removed: removing companies needs edit access to this dashboard.', true); }
    }));
    return state;
  },
  update() {},
});

const wbTable = (name, src, cols, opts = {}) => dash.draw(name, (tb) => {
  const d = dash.data(src);
  tb.replaceChildren();
  if (d.status !== 'ok' || !d.data || !d.data.length) { if (d.status === 'error') { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = cols.length; td.textContent = 'This table failed to load.'; } return; }
  (opts.rows ? opts.rows(d.data) : d.data).forEach((r) => {
    const tr = tb.insertRow();
    if (opts.strong && opts.strong(r)) tr.style.fontWeight = '600';
    cols.forEach(([f, fmtName, cls]) => {
      const td = tr.insertCell();
      const v = typeof f === 'function' ? f(r) : r[f];
      td.textContent = fmtName ? WBF.fmt(fmtName, v) : (v ?? '');
      if (fmtName && fmtName !== 'text') td.className = 'n';
      if (cls) { const c = cls(r, v); if (c) td.classList.add(c); }
    });
  });
});
wbTable('wb-proj-table', 'wb_proj', [['year', 'text'], ['revenue', 'amt'], ['ebitda', 'amt'], ['margin', 'pct'], ['net_profit', 'amt'], ['eps', 'num2'],
  ['cash', 'amt', (r, v) => (v < 0 ? 'bad' : '')], ['debt', 'amt'], ['ufcf', 'amt'], [(r) => (r.check === 0 ? 'OK' : WBF.big(r.check)), 'text', (r) => (r.check === 0 ? 'good' : 'bad')]],
  {strong: (r) => r.actual});
wbTable('wb-comps-table', 'wb_comps', [['company', 'text'], ['ticker', 'text'], ['ev', 'amt'], ['ev_ebitda', 'x'], ['pe', 'x']], {strong: (r) => r.role !== 'Peer'});
wbTable('wb-lbo-table', 'wb_lbo_sched', [['year', 'text'], ['ebitda', 'amt'], ['interest', 'amt'], ['fcf', 'amt'], ['senior', 'amt'], ['junior', 'amt'],
  ['cash', 'amt', (r, v) => (v < 0 ? 'bad' : '')], ['leverage', 'x'], ['cover', 'x']]);

dash.draw('wb-warn', (el) => {
  const d = dash.data('wb_proj'), l = dash.data('wb_lbo'), s = dash.data('wb_lbo_sched'), dc = dash.data('wb_dcf');
  el.replaceChildren(); el.classList.remove('bad');
  const msgs = [];
  if (d.status === 'ok' && d.data) { const neg = d.data.filter((r) => !r.actual && r.cash < 0).map((r) => r.year); if (neg.length) msgs.push('Projected cash goes negative in ' + neg.join(', ') + ': the projection holds debt flat, so this needs new borrowing.'); }
  if (dc.status === 'ok' && dc.data && dc.data[0] && dc.data[0].vps_perp === null) msgs.push('Terminal growth is at or above the WACC, so the perpetuity value can\'t be worked out.');
  if (s.status === 'ok' && s.data && l.status === 'ok' && l.data && l.data[0]) {
    const yrs = l.data[0].years, neg = s.data.slice(1, yrs + 1).filter((r) => r.cash < 0).map((r) => r.year);
    if (neg.length) msgs.push('In the LBO, cash goes negative in ' + neg.join(', ') + ': the debt can\'t be serviced on these terms.');
    if (l.data[0].equity <= 0) msgs.push('In the LBO, debt covers the whole price, so there is no equity cheque and no IRR.');
  }
  if (msgs.length) { el.classList.add('bad'); el.textContent = msgs.join(' '); }
});

dash.draw('wb-lbo-chart', (el) => {
  const d = dash.data('wb_lbo_sched'), l = dash.data('wb_lbo');
  if (d.status !== 'ok' || !d.data || !d.data.length || l.status !== 'ok' || !l.data || !l.data.length) { el.replaceChildren(); if (d.status === 'error') { const p = document.createElement('p'); p.textContent = 'This chart failed to load.'; el.appendChild(p); } return; }
  const rows = d.data.slice(0, l.data[0].years + 1), keys = [['senior', 'Senior debt'], ['junior', 'Junior debt']];
  const W = el.clientWidth || 400, H = 200, m = {t: 10, r: 10, b: 24, l: 64};
  const x = d3.scaleBand().domain(rows.map((r) => r.year)).range([m.l, W - m.r]).padding(0.3);
  const y = d3.scaleLinear().domain([Math.min(0, d3.min(rows, (r) => r.cash)), d3.max(rows, (r) => Math.max(r.debt, r.cash)) * 1.08 || 1]).nice().range([H - m.b, m.t]);
  el.replaceChildren();
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', 'LBO debt by tranche and cash at each year end');
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(d3.format('~s')))
    .call((g) => g.selectAll('line').style('stroke', 'var(--cds-chart-grid)')).call((g) => g.select('.domain').remove());
  svg.append('g').attr('transform', `translate(0,${y(0)})`).call(d3.axisBottom(x).tickSize(0)).call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis)'));
  const T = fm.tip(el);
  d3.stack().keys(keys.map(([k]) => k))(rows).forEach((s, i) => {
    svg.append('g').selectAll('rect').data(s).join('rect').attr('x', (q) => x(q.data.year)).attr('width', x.bandwidth())
      .attr('y', (q) => y(q[1])).attr('height', (q) => Math.max(0, y(q[0]) - y(q[1]))).style('fill', dash.colors[i])
      .on('pointermove', (ev, q) => T.show(ev, [q.data.year + ': ' + keys[i][1], WBF.big(q.data[keys[i][0]]), 'Cash ' + WBF.big(q.data.cash)])).on('pointerleave', () => T.hide());
  });
  svg.append('path').datum(rows).attr('d', d3.line().x((r) => x(r.year) + x.bandwidth() / 2).y((r) => y(r.cash))).style('fill', 'none').style('stroke', 'var(--cds-chart-reference)').style('stroke-width', 2);
  svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', (r) => x(r.year) + x.bandwidth() / 2).attr('cy', (r) => y(r.cash)).attr('r', 3.5)
    .style('fill', (r) => (r.cash < 0 ? 'var(--cds-chart-status-critical)' : 'var(--cds-chart-reference)'))
    .on('pointermove', (ev, r) => T.show(ev, [r.year + ': cash', WBF.big(r.cash)])).on('pointerleave', () => T.hide());
});
dash.draw('wb-sw', (el) => { el.style.background = dash.colors[Number(el.dataset.i)] || 'var(--cds-chart-muted)'; });

dash.draw('wb-methods-chart', (el) => {
  const d = dash.data('wb_methods');
  if (d.status !== 'ok' || !d.data || !d.data.length) { el.replaceChildren(); if (d.status === 'error') { const p = document.createElement('p'); p.textContent = 'This chart failed to load.'; el.appendChild(p); } return; }
  const rows = d.data.filter((r) => r.value !== null && Number.isFinite(r.value)), price = d.data.find((r) => r.price).value;
  const W = el.clientWidth || 400, barH = 22, gap = 8;
  el.replaceChildren();
  const svg = d3.select(el).append('svg').attr('role', 'img').attr('aria-label', 'Value per share by method against the share price');
  const labs = svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'lab').text((q) => q.method);
  let lw = 0; labs.each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
  lw = Math.min(lw + 10, W * 0.45);
  const x = d3.scaleLinear().domain([Math.min(0, d3.min(rows, (q) => q.value)), d3.max(rows, (q) => q.value) * 1.1]).range([lw, W - 70]);
  const H = rows.length * (barH + gap) + 4;
  svg.attr('viewBox', `0 0 ${W} ${H}`).attr('height', H);
  labs.attr('x', lw - 8).attr('y', (q, i) => i * (barH + gap) + barH / 2 + 4).attr('text-anchor', 'end');
  const T = fm.tip(el);
  svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (q) => x(Math.min(0, q.value))).attr('y', (q, i) => i * (barH + gap)).attr('height', barH).attr('rx', 3)
    .attr('width', (q) => Math.max(1, Math.abs(x(q.value) - x(0)))).style('fill', (q) => (q.price ? 'var(--cds-chart-muted)' : dash.colors[0]))
    .on('pointermove', (ev, q) => T.show(ev, [q.method, WBF.ps(q.value), q.price ? 'Today' : (q.value / price - 1 >= 0 ? '+' : '') + ((q.value / price - 1) * 100).toFixed(1) + '% against the price'])).on('pointerleave', () => T.hide());
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'lab num').attr('x', (q) => x(Math.max(0, q.value)) + 6).attr('y', (q, i) => i * (barH + gap) + barH / 2 + 4).text((q) => WBF.ps(q.value));
  svg.append('line').attr('x1', x(price)).attr('x2', x(price)).attr('y1', 0).attr('y2', H).style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '4 3');
});

// tabs: listen, set hidden and aria-selected, and remember the open view in the link
document.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
  document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
  document.querySelectorAll('.fm-pane').forEach((p) => { p.hidden = p.id !== btn.dataset.tab; });
  dash.setLink(btn.dataset.tab);
}));
