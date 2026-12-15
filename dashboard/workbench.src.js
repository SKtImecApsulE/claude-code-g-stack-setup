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
