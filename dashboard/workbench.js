// ---------- Company workbench: any company on the template, saved to a shared library
// Reads an uploaded .xlsx (or .csv) of the template in the browser, saves it to data/library/companies,
// and re-runs a 3-statement projection, DCF, comps and an LBO on the chosen company with the sliders.
window.wb = (() => {
  // ---- template labels (column A), as tools/make_company_template.py writes them
  const COMPANY = {'company name': 'name', ticker: 'ticker', 'currency code': 'currency', 'units of figures': 'units', 'share price': 'price',
    'shares outstanding': 'shares', 'price date': 'price_date', 'non-operating investments': 'investments', source: 'source'};
  const HIST = {revenue: 'rev', ebitda: 'ebitda', 'depreciation & amortisation': 'da', 'other income': 'oi', 'finance costs': 'fin',
    'tax expense': 'tax', 'profit after tax': 'pat', 'net profit to shareholders': 'np', 'capital expenditure': 'capex',
    'cash & short-term investments': 'cash', 'trade receivables': 'rec', inventories: 'inv', 'trade payables': 'pay',
    'net fixed assets': 'nfa', 'total debt': 'debt', 'minority interest': 'mi', "shareholders' equity": 'eq', 'total assets': 'ta'};
  const ASSUME = {'revenue growth': 'g', 'ebitda margin': 'margin', 'd&a % of revenue': 'da_pct', 'capex % of revenue': 'capex_pct',
    'tax rate': 'tax', 'interest rate on debt': 'rate', 'dividend payout': 'payout', 'receivable days': 'rec_d', 'inventory days': 'inv_d',
    'payable days': 'pay_d', 'risk-free rate': 'rf', 'equity beta': 'beta', 'equity risk premium': 'erp', 'pre-tax cost of debt': 'kd',
    'target debt weight': 'dw', 'terminal growth': 'tg', 'exit ev/ebitda multiple': 'exit'};
  const LBO = {'offer premium': 'prem', 'senior debt (x ebitda)': 'sr_x', 'senior interest rate': 'sr_rate', 'senior amortisation (% a year)': 'sr_am',
    'junior debt (x ebitda)': 'jr_x', 'junior interest rate': 'jr_rate', 'fees (% of ev)': 'fees', 'minimum cash': 'min_cash', 'cash sweep': 'sweep',
    'lbo exit ev/ebitda multiple': 'exit', 'holding period (years)': 'years'};
  const PCT = new Set(['g', 'margin', 'da_pct', 'capex_pct', 'tax', 'rate', 'payout', 'rf', 'erp', 'kd', 'dw', 'tg', 'prem', 'sr_rate', 'sr_am', 'jr_rate', 'fees', 'sweep']);
  const REQUIRED_HIST = {rev: 'Revenue', ebitda: 'EBITDA', np: 'Net profit to shareholders', cash: 'Cash & short-term investments', debt: 'Total debt', eq: "Shareholders' equity"};

  // ---- reading files
  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
  }
  async function unzip(buf, want) {
    const b = new Uint8Array(buf), dv = new DataView(buf);
    let e = b.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This is not an .xlsx file (no zip directory found).');
    const n = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const out = {}, dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
      if (want(name)) {
        const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
        const raw = b.subarray(start, start + size);
        out[name] = dec.decode(method === 0 ? raw : await inflate(raw));
      }
      p += 46 + nl + xl + cl;
    }
    return out;
  }
  const colIndex = (ref) => { let c = 0; for (const ch of ref.replace(/\d+/g, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
  async function readXlsx(buf) {
    const files = await unzip(buf, (nm) => nm === 'xl/workbook.xml' || nm === 'xl/_rels/workbook.xml.rels' || nm === 'xl/sharedStrings.xml' || nm.startsWith('xl/worksheets/sheet'));
    const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
    if (!files['xl/workbook.xml']) throw new Error('This file has no workbook inside it.');
    const sheets = [...xml(files['xl/workbook.xml']).getElementsByTagName('sheet')];
    const pick = sheets.find((s) => (s.getAttribute('name') || '').toLowerCase() === 'company') || sheets[0];
    const rid = pick.getAttribute('r:id') || pick.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const rel = [...xml(files['xl/_rels/workbook.xml.rels'] || '<r/>').getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid);
    let target = rel ? rel.getAttribute('Target').replace(/^\/?xl\//, '').replace(/^\//, '') : 'worksheets/sheet1.xml';
    const sheetXml = files['xl/' + target];
    if (!sheetXml) throw new Error('Could not find the sheet "' + (pick.getAttribute('name') || '') + '".');
    const sst = files['xl/sharedStrings.xml'] ? [...xml(files['xl/sharedStrings.xml']).getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join('')) : [];
    const grid = [];
    for (const c of xml(sheetXml).getElementsByTagName('c')) {
      const ref = c.getAttribute('r') || '', t = c.getAttribute('t');
      const r = Number(ref.replace(/[A-Z]+/g, '')) - 1, k = colIndex(ref);
      const v = c.getElementsByTagName('v')[0];
      let val = null;
      if (t === 's' && v) val = sst[Number(v.textContent)];
      else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
      else if (t === 'str' || t === 'e') val = v ? v.textContent : null;
      else if (t === 'b') val = v ? v.textContent === '1' : null;
      else if (v) val = Number(v.textContent);
      if (val === null || val === '') continue;
      (grid[r] = grid[r] || [])[k] = val;
    }
    return grid;
  }
  function readCsv(text) {
    const rows = []; let row = [], cell = '', q = false;
    const delim = [',', ';', '\t'].map((d) => [d, (text.split('\n')[0].match(new RegExp(d === '\t' ? '\t' : d, 'g')) || []).length]).sort((a, b) => b[1] - a[1])[0][0];
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.map((r) => r.map((c) => (c.trim() === '' ? undefined : c.trim())));
  }

  // ---- template to company
  const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').replace(/[*:]+$/, '').trim();
  function num(v) {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v).trim().replace(/[,\s₹$€£]/g, '');
    const neg = /^\(.*\)$/.test(s);
    const m = /^-?\(?([-+]?[0-9]*\.?[0-9]+(?:e[-+]?\d+)?)\)?(%|x)?$/i.exec(s);
    if (!m) return null;
    let x = Number(m[1]) * (neg ? -1 : 1);
    if (m[2] === '%') x /= 100;
    return x;
  }
  function parse(grid, fileName) {
    const rows = Array.from(grid, (r) => r || []);   // Array.from fills the gaps that blank rows leave
    const label = (r) => (rows[r][0] === undefined ? '' : norm(rows[r][0]));
    const c = {company: {}, years: [], hist: {}, assume: {}, peers: [], lbo: {}};
    const notes = [];
    const yr = rows.findIndex((r, i) => label(i) === 'fiscal year');
    if (yr >= 0) for (let k = 1; k <= 5; k++) if (rows[yr][k] !== undefined) c.years.push(String(rows[yr][k]));
    const n = c.years.length;
    let peersAt = -1;
    rows.forEach((r, i) => {
      const L = label(i);
      if (!L) return;
      if (L.startsWith('peers')) { peersAt = i; return; }
      if (COMPANY[L]) { const v = r[1]; c.company[COMPANY[L]] = ['name', 'ticker', 'currency', 'units', 'source', 'price_date'].includes(COMPANY[L]) ? (v === undefined ? null : String(v)) : num(v); }
      else if (HIST[L] && i > yr && yr >= 0) c.hist[HIST[L]] = c.years.map((_, k) => num(r[k + 1]));
      else if (ASSUME[L]) {
        const key = ASSUME[L], vals = [1, 2, 3, 4, 5].map((k) => num(r[k]));
        const fix = (x) => { if (x !== null && PCT.has(key) && Math.abs(x) > 1.5) { notes.push(r[0] + ' read as a percentage (' + x + ' → ' + x / 100 + ')'); return x / 100; } return x; };
        const got = vals.map(fix);
        if (got.some((x) => x !== null)) c.assume[key] = got.filter((x) => x !== null).length > 1 ? got.map((x, k) => (x === null ? got.slice(0, k).reverse().find((y) => y !== null) ?? null : x)) : got.find((x) => x !== null);
      } else if (LBO[L]) {
        let x = num(r[1]);
        if (x !== null && PCT.has(LBO[L]) && Math.abs(x) > 1.5) { notes.push(r[0] + ' read as a percentage'); x /= 100; }
        if (x !== null) c.lbo[LBO[L]] = x;
      }
    });
    if (peersAt >= 0) {
      for (let i = peersAt + 1; i < rows.length; i++) {
        const r = rows[i], L = label(i);
        if (!L) continue;
        if (LBO[L] || L.startsWith('lbo')) break;
        const p = {name: String(r[0]), ticker: r[1] === undefined ? '' : String(r[1]), price: num(r[2]), shares: num(r[3]), net_debt: num(r[4]) ?? 0,
          mi: num(r[5]) ?? 0, ebitda: num(r[6]), eps: num(r[7])};
        if (p.price && p.shares) c.peers.push(p);
      }
    }
    const errors = [];
    const co = c.company;
    if (!co.name) errors.push('Company name is missing.');
    if (!co.currency) errors.push('Currency code is missing.');
    if (!co.units) errors.push('Units of figures is missing.');
    if (!(co.price > 0)) errors.push('Share price is missing or not a number.');
    if (!(co.shares > 0)) errors.push('Shares outstanding is missing or not a number.');
    if (!n) errors.push('No years found on the "Fiscal year" row.');
    Object.entries(REQUIRED_HIST).forEach(([k, lab]) => { if (n && (!c.hist[k] || c.hist[k][n - 1] === null)) errors.push(lab + ' for ' + (c.years[n - 1] || 'the last year') + ' is missing.'); });
    if (n && c.hist.rev && c.hist.ebitda && c.hist.ebitda[n - 1] > c.hist.rev[n - 1]) errors.push('EBITDA is larger than revenue in the last year: check the rows.');
    const id = String(co.ticker || co.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'company';
    return {id, doc: {...c, file: fileName || '', saved_at: new Date().toISOString()}, errors, notes};
  }

  // ---- defaults: what the model uses when the template leaves something blank
  const obj = (v) => (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return {}; } })() : v || {});
  function resolve(row) {
    const company = obj(row.company), years = obj(row.years), hist = obj(row.hist), assume = obj(row.assume), lbo = obj(row.lbo);
    const peers = obj(row.peers);
    const n = years.length, last = (k) => (hist[k] ? hist[k][n - 1] : null), prev = (k) => (hist[k] && n > 1 ? hist[k][n - 2] : null);
    const assumed = [];
    const take = (key, fallback, label) => {
      const v = assume[key];
      if (v !== undefined && v !== null) return v;
      if (label) assumed.push(label);
      return fallback;
    };
    const rev = last('rev'), ebitda = last('ebitda'), opc = rev - ebitda;
    const pat = last('pat'), tax = last('tax');
    const pbt = pat !== null && tax !== null ? pat + tax : null;
    const avgDebt = prev('debt') !== null ? (last('debt') + prev('debt')) / 2 : last('debt');
    const lastG = prev('rev') ? rev / prev('rev') - 1 : null;
    const mcap = company.price * company.shares;
    const r = {
      id: row.id, name: company.name, ticker: company.ticker || '', currency: company.currency, units: company.units, price: company.price,
      shares: company.shares, price_date: company.price_date || '', investments: company.investments || 0, source: company.source || '',
      file: row.file || '', saved_at: row.saved_at || '', years, hist, peers: Array.isArray(peers) ? peers : [],
      g: take('g', lastG ?? 0.05, 'Revenue growth (' + (lastG === null ? '5%' : 'last year\'s ' + (lastG * 100).toFixed(1) + '%') + ')'),
      margin: take('margin', ebitda / rev, 'EBITDA margin (last year)'),
      da_pct: take('da_pct', last('da') !== null ? last('da') / rev : 0, last('da') !== null ? 'D&A % of revenue (last year)' : 'D&A (none given: 0)'),
      capex_pct: take('capex_pct', last('capex') !== null ? last('capex') / rev : (last('da') ?? 0) / rev, 'Capex % of revenue (' + (last('capex') !== null ? 'last year' : 'none given: equal to D&A') + ')'),
      tax: take('tax', pbt > 0 ? tax / pbt : 0.25, 'Tax rate (' + (pbt > 0 ? 'last year' : '25%') + ')'),
      rate: take('rate', last('fin') !== null && avgDebt > 0 ? last('fin') / avgDebt : 0.08, 'Interest rate on debt (' + (last('fin') !== null && avgDebt > 0 ? 'last year' : '8%') + ')'),
      payout: take('payout', 0, 'Dividend payout (0%)'),
      rec_d: take('rec_d', last('rec') !== null ? last('rec') / rev * 365 : 0, last('rec') !== null ? 'Receivable days (last year)' : 'Receivables (none given: 0)'),
      inv_d: take('inv_d', last('inv') !== null && opc > 0 ? last('inv') / opc * 365 : 0, last('inv') !== null ? 'Inventory days (last year)' : 'Inventories (none given: 0)'),
      pay_d: take('pay_d', last('pay') !== null && opc > 0 ? last('pay') / opc * 365 : 0, last('pay') !== null ? 'Payable days (last year)' : 'Payables (none given: 0)'),
      rf: take('rf', 0.05, 'Risk-free rate (5%)'), beta: take('beta', 1, 'Equity beta (1.0)'), erp: take('erp', 0.06, 'Equity risk premium (6%)'),
      dw: take('dw', last('debt') / (last('debt') + mcap), 'Target debt weight (today\'s debt / (debt + market cap))'),
      tg: take('tg', 0.04, 'Terminal growth (4%)'),
    };
    r.kd = take('kd', r.rate, 'Pre-tax cost of debt (= interest rate on debt)');
    const evNow = mcap + last('debt') - last('cash') + (last('mi') || 0);
    r.ev_now = evNow; r.ev_ebitda_now = evNow / ebitda;
    r.exit = take('exit', evNow / ebitda, 'Exit EV/EBITDA (today\'s ' + (evNow / ebitda).toFixed(1) + 'x)');
    const L = (k, d, lab) => { if (lbo[k] !== undefined && lbo[k] !== null) return lbo[k]; assumed.push('LBO ' + lab); return d; };
    r.l_prem = L('prem', 0.3, 'offer premium (30%)'); r.l_sr_x = L('sr_x', 3, 'senior debt (3.0x)'); r.l_sr_rate = L('sr_rate', 0.09, 'senior rate (9%)');
    r.l_sr_am = L('sr_am', 0.05, 'senior amortisation (5%)'); r.l_jr_x = L('jr_x', 1, 'junior debt (1.0x)'); r.l_jr_rate = L('jr_rate', 0.12, 'junior rate (12%)');
    r.l_fees = L('fees', 0.02, 'fees (2%)'); r.l_min_cash = L('min_cash', rev * 0.02, 'minimum cash (2% of revenue)'); r.l_sweep = L('sweep', 1, 'cash sweep (100%)');
    r.l_exit = lbo.exit ?? null; r.l_years = Math.max(1, Math.min(5, Math.round(L('years', 5, 'holding period (5 years)'))));
    const pc = (x) => (x * 100).toFixed(1) + '%';
    r.g0txt = Array.isArray(r.g) ? r.g.map(pc).join(', ') : pc(r.g);
    r.tax0 = Array.isArray(r.tax) ? r.tax[0] : r.tax; r.rate0 = Array.isArray(r.rate) ? r.rate[0] : r.rate; r.payout0 = Array.isArray(r.payout) ? r.payout[0] : r.payout;
    r.assumed = assumed;
    return r;
  }
  const yearsOf = (v, t) => (Array.isArray(v) ? v[Math.min(t, v.length - 1)] : v);
  return {parse, readXlsx, readCsv, resolve, yearsOf, obj};
})();

// ---------- calculations
dash.calc('wb_base', {
  title: 'Chosen company, with defaults filled in',
  description: 'The company picked from the library, as uploaded on the template, with every blank assumption set to its stated default (listed on the page).',
  inputs: ['companies'],
  fn: (companies) => {
    const rows = (companies || []).filter((r) => r && r.company);
    if (!rows.length) return [];
    const want = dash.params().wb_co;
    const row = rows.find((r) => r.id === want) || rows.find((r) => r.id === 'reliance') || rows[0];
    return [wb.resolve(row)];
  },
});

dash.calc('wb_proj', {
  title: 'Projected statements for the chosen company',
  description: 'Historical years as uploaded, then five projected years: revenue from growth, EBITDA from the margin, D&A, capex and working capital from their ratios, interest on opening debt, tax, dividends; debt held flat; cash balances the sheet.',
  inputs: ['wb_base'],
  fn: (wb_base) => {
    if (!wb_base || !wb_base.length) return [];
    const b = wb_base[0], p = dash.params(), h = b.hist, n = b.years.length;
    const L = (k, i) => (h[k] ? h[k][i] : null);
    const out = b.years.map((y, i) => {
      const rev = L('rev', i), ebitda = L('ebitda', i);
      return {year: y, actual: true, revenue: rev, ebitda, margin: ebitda / rev, net_profit: L('np', i), eps: L('np', i) / b.shares,
        cash: L('cash', i), debt: L('debt', i), equity: L('eq', i), ufcf: null, check: 0};
    });
    const last = n - 1, rev0 = L('rev', last), opc0 = rev0 - L('ebitda', last);
    const oiPct = L('oi', last) !== null ? L('oi', last) / rev0 : 0;
    const pat0 = L('pat', last), np0 = L('np', last);
    const miPct = pat0 !== null && pat0 !== 0 ? Math.max(0, (pat0 - np0) / pat0) : 0;
    let s = {rev: rev0, cash: L('cash', last), rec: L('rec', last) ?? 0, inv: L('inv', last) ?? 0, pay: L('pay', last) ?? 0, nfa: L('nfa', last) ?? 0,
      debt: L('debt', last), mi: L('mi', last) ?? 0, eq: L('eq', last)};
    const ta = L('ta', last);
    const oa = ta !== null ? ta - s.cash - s.rec - s.inv - s.nfa : 0;
    const ol = (ta !== null ? ta : s.cash + s.rec + s.inv + s.nfa) - s.pay - s.debt - s.mi - s.eq;
    const tax = p.wb_tax ?? b.tax, rate = p.wb_rate ?? b.rate, payout = p.wb_payout ?? b.payout;
    for (let t = 0; t < 5; t++) {
      const g = wb.yearsOf(b.g, t) + (p.wb_g ?? 0), m = wb.yearsOf(b.margin, t) + (p.wb_m ?? 0);
      const capexPct = wb.yearsOf(b.capex_pct, t) + (p.wb_cx ?? 0), daPct = wb.yearsOf(b.da_pct, t);
      const rev = s.rev * (1 + g), ebitda = rev * m, opc = rev - ebitda, da = rev * daPct, ebit = ebitda - da;
      const interest = s.debt * wb.yearsOf(rate, t), oi = rev * oiPct;
      const pbt = ebit + oi - interest, taxx = Math.max(0, pbt) * wb.yearsOf(tax, t), pat = pbt - taxx, miP = pat * miPct, np = pat - miP;
      const rec = rev * wb.yearsOf(b.rec_d, t) / 365, inv = opc * wb.yearsOf(b.inv_d, t) / 365, pay = opc * wb.yearsOf(b.pay_d, t) / 365;
      const dNwc = (rec + inv - pay) - (s.rec + s.inv - s.pay), capex = rev * capexPct, div = Math.max(0, np) * wb.yearsOf(payout, t);
      const cash = s.cash + pat + da - capex - dNwc - div;
      const nfa = s.nfa + capex - da, eq = s.eq + np - div, mi = s.mi + miP;
      const check = (cash + rec + inv + nfa + oa) - (pay + s.debt + mi + eq + ol);
      out.push({year: 'Year ' + (t + 1), actual: false, revenue: rev, ebitda, margin: m, da, ebit, interest, tax: taxx, net_profit: np, eps: np / b.shares,
        capex, d_nwc: dNwc, cash, debt: s.debt, equity: eq, mi, ufcf: ebit * (1 - wb.yearsOf(tax, t)) + da - capex - dNwc, check: Math.abs(check) < 1e-6 * rev ? 0 : check});
      s = {rev, cash, rec, inv, pay, nfa, debt: s.debt, mi, eq};
    }
    return out;
  },
});

dash.calc('wb_dcf', {
  title: 'DCF of the chosen company',
  description: 'WACC from CAPM and the after-tax cost of debt; five years of unlevered free cash flow discounted at year end; terminal value by exit multiple and by perpetuity growth; less debt and minority interest, plus cash and non-operating investments, per share.',
  inputs: ['wb_base', 'wb_proj'],
  fn: (wb_base, wb_proj) => {
    if (!wb_base || !wb_base.length || !wb_proj || !wb_proj.length) return [];
    const b = wb_base[0], p = dash.params(), proj = wb_proj.filter((r) => !r.actual), n = b.years.length;
    const tax = wb.yearsOf(p.wb_tax ?? b.tax, 0);
    const ke = (p.wb_rf ?? b.rf) + (p.wb_beta ?? b.beta) * (p.wb_erp ?? b.erp), dw = p.wb_dw ?? b.dw;
    const wacc = dw * (p.wb_kd ?? b.kd) * (1 - tax) + (1 - dw) * ke, tg = p.wb_tg ?? b.tg, exit = p.wb_exit ?? b.exit;
    const pv = proj.reduce((a, r, i) => a + r.ufcf / Math.pow(1 + wacc, i + 1), 0);
    const df5 = Math.pow(1 + wacc, 5), last = proj[4];
    const tvExit = last.ebitda * exit, tvPerp = wacc > tg ? last.ufcf * (1 + tg) / (wacc - tg) : null;
    const bridge = -b.hist.debt[n - 1] + b.hist.cash[n - 1] - (b.hist.mi ? b.hist.mi[n - 1] || 0 : 0) + b.investments;
    const evExit = pv + tvExit / df5, evPerp = tvPerp === null ? null : pv + tvPerp / df5;
    const vpsExit = (evExit + bridge) / b.shares, vpsPerp = evPerp === null ? null : (evPerp + bridge) / b.shares;
    return [{wacc, ke, pv, ev_exit: evExit, ev_perp: evPerp, tv_share: (tvExit / df5) / evExit, bridge, vps_exit: vpsExit, vps_perp: vpsPerp,
      upside_exit: vpsExit / b.price - 1, upside_perp: vpsPerp === null ? null : vpsPerp / b.price - 1, implied_exit_growth: null}];
  },
});

dash.calc('wb_comps', {
  title: 'Peer multiples for the chosen company',
  description: 'Each peer\'s EV (price × shares + net debt + minority interest) over LTM EBITDA, and price over LTM EPS; the company itself on its last uploaded year at today\'s price.',
  inputs: ['wb_base'],
  fn: (wb_base) => {
    if (!wb_base || !wb_base.length) return [];
    const b = wb_base[0], n = b.years.length;
    const rows = b.peers.map((q) => {
      const ev = q.price * q.shares + (q.net_debt || 0) + (q.mi || 0);
      return {company: q.name, ticker: q.ticker, role: 'Peer', ev, ev_ebitda: q.ebitda > 0 ? ev / q.ebitda : null, pe: q.eps > 0 ? q.price / q.eps : null};
    });
    const eps = b.hist.np[n - 1] / b.shares;
    rows.unshift({company: b.name, ticker: b.ticker, role: 'This company', ev: b.ev_now, ev_ebitda: b.ev_ebitda_now, pe: eps > 0 ? b.price / eps : null});
    return rows;
  },
});

dash.calc('wb_comps_val', {
  title: 'Comps value per share for the chosen company',
  description: 'Peer median EV/EBITDA (or the multiple set on the page) × last-year EBITDA, less net debt and minority interest, per share; and median P/E × last-year EPS.',
  inputs: ['wb_base', 'wb_comps'],
  fn: (wb_base, wb_comps) => {
    if (!wb_base || !wb_base.length) return [];
    const b = wb_base[0], p = dash.params(), n = b.years.length, peers = (wb_comps || []).filter((r) => r.role === 'Peer');
    const med = (k) => { const v = peers.map((r) => r[k]).filter((x) => x !== null && Number.isFinite(x)); return v.length ? d3.median(v) : null; };
    const mEv = med('ev_ebitda'), mPe = med('pe');
    const ev = p.wb_evx ?? mEv, pe = p.wb_pex ?? mPe;
    const nd = b.hist.debt[n - 1] - b.hist.cash[n - 1] + (b.hist.mi ? b.hist.mi[n - 1] || 0 : 0);
    const vEv = ev === null ? null : (ev * b.hist.ebitda[n - 1] - nd) / b.shares, vPe = pe === null ? null : pe * b.hist.np[n - 1] / b.shares;
    return [{median_ev: mEv, median_pe: mPe, ev_applied: ev, pe_applied: pe, vps_ev: vEv, vps_pe: vPe, peers: peers.length,
      upside_ev: vEv === null ? null : vEv / b.price - 1, upside_pe: vPe === null ? null : vPe / b.price - 1}];
  },
});

dash.calc('wb_lbo_sched', {
  title: 'LBO debt schedule for the chosen company',
  description: 'A buyout at the offer premium: senior and junior debt as multiples of last-year EBITDA, existing debt refinanced, equity as the plug; each projected year pays interest on opening debt and tax on EBIT less interest, then amortises senior debt and sweeps cash above the minimum into senior, then junior.',
  inputs: ['wb_base', 'wb_proj'],
  fn: (wb_base, wb_proj) => {
    if (!wb_base || !wb_base.length || !wb_proj || !wb_proj.length) return [];
    const b = wb_base[0], p = dash.params(), n = b.years.length, proj = wb_proj.filter((r) => !r.actual);
    const e0 = b.hist.ebitda[n - 1];
    const srR = p.wb_srr ?? b.l_sr_rate, jrR = p.wb_jrr ?? b.l_jr_rate, am = p.wb_sram ?? b.l_sr_am, sweep = p.wb_sweep ?? b.l_sweep;
    const minCash = b.l_min_cash, tax = wb.yearsOf(p.wb_tax ?? b.tax, 0);
    const sr0 = (p.wb_srx ?? b.l_sr_x) * e0, jr0 = (p.wb_jrx ?? b.l_jr_x) * e0;
    let sr = sr0, jr = jr0, cash = Math.min(b.hist.cash[n - 1], minCash);
    const out = [{year: b.years[n - 1] + ' (close)', ebitda: e0, interest: null, fcf: null, senior: sr, junior: jr, debt: sr + jr, cash, net_debt: sr + jr - cash, leverage: (sr + jr) / e0, cover: null}];
    proj.forEach((y) => {
      const interest = sr * srR + jr * jrR;
      const taxx = Math.max(0, y.ebitda - y.da - interest) * tax;
      const fcf = y.ebitda - interest - taxx - y.capex - y.d_nwc;
      const amort = Math.min(sr, sr0 * am);
      const avail = Math.max(0, (cash + fcf - amort - minCash) * sweep);
      const swS = Math.min(avail, sr - amort), swJ = Math.min(avail - swS, jr);
      sr -= amort + swS; jr -= swJ; cash += fcf - amort - swS - swJ;
      out.push({year: y.year, ebitda: y.ebitda, interest, fcf, senior: sr, junior: jr, debt: sr + jr, cash, net_debt: sr + jr - cash, leverage: (sr + jr) / y.ebitda, cover: interest > 0 ? y.ebitda / interest : null, mi: y.mi});
    });
    return out;
  },
});

dash.calc('wb_lbo', {
  title: 'LBO returns for the chosen company',
  description: 'Sources and uses at the offer price, then exit equity (exit EBITDA × exit multiple, less net debt and minority interest) and IRR over the holding period.',
  inputs: ['wb_base', 'wb_lbo_sched'],
  fn: (wb_base, sched) => {
    if (!wb_base || !wb_base.length || !sched || !sched.length) return [];
    const b = wb_base[0], p = dash.params(), n = b.years.length;
    const e0 = b.hist.ebitda[n - 1], mi0 = b.hist.mi ? b.hist.mi[n - 1] || 0 : 0;
    const offer = b.price * (1 + (p.wb_prem ?? b.l_prem)), eqPurchase = offer * b.shares;
    const entryEv = eqPurchase + b.hist.debt[n - 1] - b.hist.cash[n - 1] + mi0;
    const fees = (p.wb_fees ?? b.l_fees) * entryEv;
    const cashUsed = Math.max(0, b.hist.cash[n - 1] - sched[0].cash);
    const uses = eqPurchase + b.hist.debt[n - 1] + fees;
    const debtIn = sched[0].debt, equity = uses - debtIn - cashUsed;
    const yrs = Math.round(p.wb_years ?? b.l_years), end = sched[Math.min(yrs, sched.length - 1)];
    const exitMult = p.wb_lexit ?? b.l_exit ?? entryEv / e0;
    const exitEv = end.ebitda * exitMult, exitEq = exitEv - end.net_debt - (end.mi ?? mi0);
    const moic = exitEq / equity;
    const irr = equity <= 0 || exitEq <= 0 ? null : Math.pow(moic, 1 / yrs) - 1;
    return [{offer, eq_purchase: eqPurchase, entry_ev: entryEv, entry_mult: entryEv / e0, fees, uses, debt_in: debtIn, cash_used: cashUsed,
      equity, equity_share: equity / uses, exit_mult: exitMult, exit_default: b.l_exit ?? entryEv / e0, exit_ev: exitEv, exit_eq: exitEq, moic, irr, years: yrs,
      lev_close: sched[0].leverage, min_cover: d3.min(sched.slice(1, yrs + 1), (r) => r.cover), min_cash: d3.min(sched, (r) => r.cash)}];
  },
});

dash.calc('wb_methods', {
  title: 'Value per share by method, chosen company',
  description: 'DCF (exit multiple and perpetuity), comps (EV/EBITDA and P/E) and today\'s price, all per share.',
  inputs: ['wb_base', 'wb_dcf', 'wb_comps_val'],
  fn: (wb_base, wb_dcf, cv) => {
    if (!wb_base || !wb_base.length || !wb_dcf || !wb_dcf.length) return [];
    const b = wb_base[0], d = wb_dcf[0], c = cv && cv[0] ? cv[0] : {};
    return [{method: 'DCF, exit multiple', value: d.vps_exit}, {method: 'DCF, perpetuity growth', value: d.vps_perp},
      {method: 'Comps, EV/EBITDA', value: c.vps_ev ?? null}, {method: 'Comps, P/E', value: c.vps_pe ?? null}, {method: 'Share price', value: b.price, price: true}];
  },
});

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
const WB_TEMPLATE_B64 = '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';
const WB_EXAMPLE_B64 = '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';
