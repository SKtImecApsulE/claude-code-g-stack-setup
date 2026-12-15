"""Read Financial_Models.xlsx (after recalculation) and write the JSON files the
live data-flow dashboard draws: how cells flow between sheets, plus the actual
inputs and outputs the interactive levers recompute.

Usage: python3 tools/extract_dashboard_data.py Financial_Models.xlsx out_dir
Each file is {rows, meta}; meta carries this script's own text so readers can
check how every number was taken from the workbook.
"""
import collections
import json
import os
import re
import sys

import openpyxl

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
CODE = open(os.path.abspath(__file__)).read()
fw = openpyxl.load_workbook(SRC)                   # formulas
vw = openpyxl.load_workbook(SRC, data_only=True)   # cached values
META = [{'label': 'extract_dashboard_data.py', 'value': CODE, 'type': 'code', 'lang': 'python'},
        {'label': 'Input', 'value': os.path.basename(SRC)}]


def num(x):
    return None if x is None else round(float(x), 6)


def save(name, rows):
    with open(os.path.join(OUT, name + '.json'), 'w') as fh:
        json.dump({'rows': rows, 'meta': META}, fh, ensure_ascii=False)
    print(name, len(rows))


def find(ws, label, col='A'):
    """Row number whose column-A text starts with label."""
    for r in range(1, ws.max_row + 1):
        v = ws[f'{col}{r}'].value
        if isinstance(v, str) and v.strip().startswith(label):
            return r
    raise KeyError(f'{ws.title}: {label}')


# ---------------------------------------------------------------- flow of cells
names = [ws.title for ws in fw]
alt = '|'.join(re.escape(n) for n in sorted(names, key=len, reverse=True))
REF = re.compile(r"(?:'(" + alt + r")'|(?<![A-Za-z0-9_\-])(" + alt + r"))!\$?[A-Z]{1,3}\$?\d+")
BLUE = ('FF0000FF', '000000FF')
links, inputs, formulas = collections.Counter(), collections.Counter(), collections.Counter()
for ws in fw:
    for row in ws.iter_rows():
        for c in row:
            v = c.value
            if isinstance(v, str) and v.startswith('='):
                formulas[ws.title] += 1
                for src in {a or b for a, b in REF.findall(v)}:
                    if src != ws.title:
                        links[(src, ws.title)] += 1
            elif isinstance(v, (int, float)) and c.font is not None and c.font.color is not None \
                    and c.font.color.rgb in BLUE:
                inputs[ws.title] += 1
ROLE = {'3-Statement': 'Reliance income statement, balance sheet and cash flow, FY2025-FY2031',
        'Comps': 'Reliance vs IOC, BPCL, HPCL, ONGC trading multiples; holds the share price',
        'DCF': 'Free cash flow from the 3-Statement sheet, discounted at WACC',
        'SOTP': 'Each Reliance business valued separately; Jio at its NSE price',
        'LBO': "Musk's 2022 buyout of Twitter: debt schedule, IRR and MOIC",
        'Merger': 'HDFC Ltd into HDFC Bank: EPS accretion / dilution',
        'Dashboard': 'Key outputs and model checks',
        'Index': 'Contents and sources'}
INPUT_NODE = 'Reported data & assumptions'
sheets = [{'sheet': INPUT_NODE, 'formulas': 0, 'inputs': sum(inputs.values()),
           'role': 'Blue input cells: figures from filings, NSE prices, deal documents, and my assumptions'}]
sheets += [{'sheet': n, 'formulas': formulas[n], 'inputs': inputs[n], 'role': ROLE.get(n, '')}
           for n in names if n != 'Index']
save('sheets', sheets)
flows = [{'from': INPUT_NODE, 'to': n, 'cells': inputs[n], 'kind': 'input'} for n in names if inputs[n]]
flows += [{'from': a, 'to': b, 'cells': k, 'kind': 'link'} for (a, b), k in sorted(links.items())]
save('flows', flows)

# ---------------------------------------------------------------- source documents (Index)
ix = vw['Index']
r0 = find(ix, 'Data sources')
docs = []
for r in range(r0 + 1, r0 + 40):
    lab, url = ix[f'B{r}'].value, ix[f'D{r}'].value
    if not lab:
        break
    docs.append({'document': lab, 'url': url})
save('documents', docs)

# ---------------------------------------------------------------- DCF years
d = vw['DCF']
hdr = find(d, 'Fiscal year ending')
rows = {k: find(d, lab) for k, lab in [('revenue', 'Revenue'), ('ebitda', 'EBITDA'), ('ufcf', 'Unlevered free cash flow'),
                                       ('dper', 'Discount period'), ('per', 'Period')]}
dcf = []
for col in 'EFGHI':
    dcf.append({'year': d[f'{col}{hdr}'].value, **{k: num(d[f'{col}{r}'].value) for k, r in rows.items()}})
save('dcf_years', dcf)

# ---------------------------------------------------------------- model inputs used by the levers
s = vw['SOTP']
c = vw['Comps']
inp = []


def add(key, label, value, unit, where):
    inp.append({'key': key, 'label': label, 'value': num(value), 'unit': unit, 'cell': where})


for key, lab, unit in [('wacc', 'WACC', '%'), ('rf', 'Risk-free rate', '%'), ('beta', 'Equity beta', 'x'),
                       ('erp', 'Equity risk premium', '%'), ('kd', 'Pre-tax cost of debt', '%'),
                       ('dw', 'Target debt / (debt + equity)', '%'), ('tax', 'Tax rate', '%'), ('tg', 'Terminal growth rate', '%'),
                       ('exit', 'Exit EV / EBITDA multiple', 'x'), ('nd', 'Less: net debt', '₹ cr'),
                       ('nci', 'Less: non-controlling interest', '₹ cr'), ('ninv', 'Plus: non-current investments', '₹ cr'),
                       ('sh', 'Shares outstanding', 'crore'), ('px', 'Current share price', '₹'),
                       ('vps', 'Implied value per share', '₹')]:
    r = find(d, lab)
    add('dcf_' + key, 'DCF: ' + d[f'A{r}'].value, d[f'C{r}'].value, unit, f'DCF!C{r}')
for key, lab, colx, unit in [('ndx', 'Less: net debt excluding Jio', 'G', '₹ cr'),
                             ('inv', 'Plus: non-current investments', 'G', '₹ cr'),
                             ('jnd', "Less: Jio Platforms' own net debt", 'C', '₹ cr'),
                             ('jpx', 'Jio Platforms share price', 'C', '₹'),
                             ('jsh', 'Jio Platforms shares outstanding', 'C', 'crore'),
                             ('jril', 'Jio shares held by RIL', 'C', 'crore'),
                             ('hd', 'Holding-company discount', 'C', '%'),
                             ('vps', 'SOTP value per share', 'C', '₹')]:
    r = find(s, lab)
    add('sotp_' + key, 'SOTP: ' + s[f'A{r}'].value, s[f'{colx}{r}'].value, unit, f'SOTP!{colx}{r}')
save('inputs', inp)

# ---------------------------------------------------------------- SOTP segments
r1 = find(s, 'VALUATION BY SEGMENT') + 2
seg = []
keys = ['o2c', 'eap', 'retail', 'jio', 'others']
for i, k in enumerate(keys):
    r = r1 + i
    seg.append({'segment': s[f'A{r}'].value.split(':')[0], 'key': k, 'ltm_ebitda': num(s[f'B{r}'].value),
                'peer_multiple': num(s[f'C{r}'].value), 'multiple': num(s[f'D{r}'].value),
                'stake': num(s[f'F{r}'].value), 'value_to_ril': num(s[f'G{r}'].value),
                'row': f'SOTP!A{r}'})
save('segments', seg)

# ---------------------------------------------------------------- valuation methods (Dashboard)
db = vw['Dashboard']
r0 = find(db, 'RELIANCE INDUSTRIES: VALUATION', 'B')
val = []
for r in range(r0 + 1, r0 + 7):
    val.append({'method': db[f'B{r}'].value, 'value_per_share': num(db[f'C{r}'].value), 'cell': f'Dashboard!C{r}'})
save('valuation', val)

# ---------------------------------------------------------------- 3-Statement history and projection
t = vw['3-Statement']
yr = None
for r in range(1, 12):
    if t[f'C{r}'].value and str(t[f'C{r}'].value).startswith('FY'):
        yr = r
        break
fin = []
lines = [('revenue', 'Revenue from operations'), ('ebitda', 'EBITDA (before'), ('net_profit', 'Net profit attributable')]
lr = {}
for k, lab in lines:
    try:
        lr[k] = find(t, lab)
    except KeyError:
        pass
for col in 'CDEFGHI':
    y = t[f'{col}{yr}'].value
    fin.append({'year': y, 'actual': not str(y).endswith('E'), **{k: num(t[f'{col}{r}'].value) for k, r in lr.items()}})
save('financials', fin)

# ---------------------------------------------------------------- deal outcomes (Dashboard)
deals = []
for colL, colV, deal in (('B', 'C', 'LBO: Musk / Twitter'), ('F', 'G', 'Merger: HDFC Ltd into HDFC Bank')):
    start = find(db, deal.split(':')[0].upper() + ':', colL)
    for r in range(start + 1, start + 14):
        lab, v = db[f'{colL}{r}'].value, db[f'{colV}{r}'].value
        if lab and isinstance(v, (int, float)):
            deals.append({'deal': deal.split(':')[0], 'metric': lab, 'value': num(v), 'cell': f'Dashboard!{colV}{r}'})
        if deal.startswith('Merger') and lab and isinstance(db[f'H{r}'].value, (int, float)):
            deals.append({'deal': 'Merger', 'metric': lab + ': accretion', 'value': num(db[f'H{r}'].value),
                          'cell': f'Dashboard!H{r}'})
save('deals', deals)

checks = []
for r in range(5, 9):
    checks.append({'check': db[f'B{r}'].value, 'status': db[f'C{r}'].value, 'cell': f'Dashboard!C{r}'})
save('checks', checks)


def find_after(ws, label, after, col='A'):
    for r in range(after + 1, ws.max_row + 1):
        v = ws[f'{col}{r}'].value
        if isinstance(v, str) and v.strip().startswith(label):
            return r
    raise KeyError(f'{ws.title}: {label} after row {after}')


# ---------------------------------------------------------------- LBO inputs for the sliders
lb = vw['LBO']
ret = find(lb, 'RETURNS: MANAGEMENT CASE')
act = find(lb, 'WHAT ACTUALLY HAPPENED')
lbo = []
for key, lab, after, unit in [('px', 'Offer price per share', 0, '$'), ('sh', 'Twitter shares outstanding', 0, 'million'),
                              ('exit', 'Exit EV / EBITDA multiple', 0, 'x'),
                              ('ebitda27', '2027E Adjusted EBITDA', ret, '$m'), ('nd_exit', 'Less: net debt at exit', ret, '$m'),
                              ('ieq', 'Equity invested at close', ret, '$m'), ('yrs', 'Holding period', ret, 'years'),
                              ('moic', 'Multiple of invested capital', ret, 'x'), ('irr', 'IRR', ret, '%'),
                              ('xai_ev', 'Enterprise value agreed for X', act, '$m'), ('xai_debt', 'Less: debt assumed', act, '$m'),
                              ('xai_yrs', 'Holding period', act, 'years'),
                              ('tax', 'Cash tax rate', 0, '%'), ('sbc_cash', 'Share of stock-based comp', 0, '%'),
                              ('min_cash', 'Minimum cash balance', 0, '$m'), ('sweep', 'Share of excess cash swept', 0, '%'),
                              ('cash0', 'Twitter cash & short-term', 0, '$m'), ('other_uses', 'Other uses', 0, '$m'),
                              ('ebitda22', '2022E Adjusted EBITDA', 0, '$m')]:
    r = find_after(lb, lab, after)
    val = lb[f'C{r}'].value
    if key in ('nd_exit', 'xai_debt'):
        val = -val  # stored as a deduction; keep the positive amount
    lbo.append({'key': key, 'label': lb[f'A{r}'].value, 'value': num(val), 'unit': unit, 'cell': f'LBO!C{r}'})
save('lbo_inputs', lbo)

# ---------------------------------------------------------------- merger inputs for the sliders
mg = vw['Merger']
terms = []
for key, lab, unit in [('ratio', 'Exchange ratio', 'x'), ('pa', 'HDFC Bank share price', '₹'), ('pt', 'HDFC Ltd share price', '₹'),
                       ('tsh0', 'HDFC Ltd shares outstanding, 31-Dec-2021', 'crore'),
                       ('canc', 'HDFC Bank shares held by HDFC Ltd group', 'crore'), ('tax', 'Tax rate on synergies', '%'),
                       ('ash0', 'HDFC Bank shares outstanding, 31-Dec-2021', 'crore'), ('cross', "HDFC Ltd group's stake", '%')]:
    r = find(mg, lab)
    terms.append({'key': key, 'label': mg[f'A{r}'].value, 'value': num(mg[f'C{r}'].value), 'unit': unit, 'cell': f'Merger!C{r}'})
save('merger_inputs', terms)
pf = find(mg, 'PRO FORMA EARNINGS PER SHARE')
acq = find_after(mg, 'HDFC Bank (acquirer)', pf)
tgt = find_after(mg, 'HDFC Ltd (target)', pf)
comb = find_after(mg, 'Pro forma combined', pf)
rr = {'ani': find_after(mg, 'Net profit', acq), 'ash': find_after(mg, 'Shares outstanding', acq),
      'aeps': find_after(mg, 'EPS, standalone', acq), 'tni': find_after(mg, 'Net profit', tgt),
      'tsh': find_after(mg, 'Shares outstanding', tgt), 'elim': find_after(mg, 'Less: intra-group dividend', comb),
      'syn': find_after(mg, 'Pre-tax synergies', comb), 'peps': find_after(mg, 'Pro forma EPS', comb),
      'accp': find_after(mg, 'Accretion / (dilution) %', comb)}
bases = []
for col in 'CDE':
    bases.append({'basis': mg[f'{col}{find(mg, "Basis")}'].value, **{k: num(mg[f'{col}{r}'].value) for k, r in rr.items()},
                  'column': f'Merger!{col}'})
save('merger_bases', bases)

# ---------------------------------------------------------------- comps inputs for the sliders
cp = vw['Comps']
mk = find(cp, 'INPUTS: MARKET DATA')
crow = {k: find_after(cp, lab, mk, 'B') for k, lab in [
    ('company', 'Company'), ('ticker', 'NSE ticker'), ('price', 'Share price'), ('shares', 'Shares outstanding'),
    ('net_debt', 'Net debt'), ('nci', 'Plus: non-controlling'), ('ltm_revenue', 'LTM revenue'),
    ('ltm_ebitda', 'LTM EBITDA'), ('ltm_eps', 'LTM EPS')]}
comps = []
for i, col in enumerate('CDEFG'):
    row = {k: (cp[f'{col}{r}'].value if k in ('company', 'ticker') else num(cp[f'{col}{r}'].value)) for k, r in crow.items()}
    row['role'] = 'Target' if i == 0 else 'Peer'
    row['column'] = f'Comps!{col}'
    comps.append(row)
save('comps_inputs', comps)

# ---------------------------------------------------------------- 3-Statement drivers and lines for the sliders
ts = vw['3-Statement']
TS = [('g', 'Revenue growth'), ('opc_pct', 'Operating costs (% of revenue)'), ('da_pct', 'D&A (% of opening'),
      ('capex_pct', 'Capex (% of revenue)'), ('oi_yield', 'Other income (% of'), ('fin_rate', 'Finance cost (% of'),
      ('tax_rate', 'Tax rate'), ('def_tax', 'Deferred (non-cash)'), ('assoc', 'Share of profit of associates & JVs (₹ cr)'),
      ('nci_pct', 'Non-controlling interest (% of'), ('rec_days', 'Trade receivables (days'), ('inv_days', 'Inventories (days'),
      ('pay_days', 'Trade payables (days'), ('new_borrow', 'Net new borrowing / (repayment) (₹ cr)'),
      ('payout', 'Dividend payout'), ('min_div', 'Dividends to minorities (%'),
      ('revenue', 'Revenue from operations'), ('ebitda', 'EBITDA (before'), ('net_profit', 'Net profit attributable'),
      ('cash', 'Cash and cash equivalents'), ('cinv', 'Current investments'), ('rec', 'Trade receivables'),
      ('inv', 'Inventories'), ('oca', 'Other current assets'), ('nfa', 'Net fixed assets (PP&E'), ('gw', 'Goodwill'),
      ('ncinv', 'Non-current investments'), ('onca', 'Other non-current assets'), ('pay', 'Trade payables'),
      ('ocl', 'Other current liabilities'), ('borrow', 'Borrowings (current'), ('oncl', 'Other non-current liabilities'),
      ('share_cap', 'Equity share capital'), ('other_eq', 'Other equity'), ('nci_bal', 'Non-controlling interest'),
      ('bal_check', 'Balance check')]
first = {}
for k, lab in TS:
    start = 0
    if k in ('rec', 'inv', 'pay', 'nci_bal'):
        start = find(ts, 'BALANCE SHEET')  # the balance-sheet line, not the driver of the same name
    first[k] = find_after(ts, lab, start)
shares = ts[f'D{find(ts, "Shares outstanding")}'].value
tsrows = []
for col in 'CDEFGHI':
    y = ts[f'{col}{find(ts, "Fiscal year ending")}'].value
    row = {'year': y, 'actual': not str(y).endswith('E')}
    row.update({k: num(ts[f'{col}{r}'].value) for k, r in first.items()})
    row['ebitda_margin'] = None if row['opc_pct'] is None else num(1 - row['opc_pct'])
    row['shares'] = num(shares)
    row['column'] = f"'3-Statement'!{col}"
    tsrows.append(row)
save('three_statement', tsrows)

# ---------------------------------------------------------------- LBO debt tranches and projections for the debt schedule
su = find(lb, 'SOURCES & USES')
debt = []
for key, lab in [('revolver', 'Revolving credit'), ('term', 'Senior secured term loan'), ('secured', 'Senior secured bridge'),
                 ('unsecured', 'Senior unsecured bridge')]:
    r = find_after(lb, lab, su)
    debt.append({'key': key, 'tranche': lb[f'A{r}'].value, 'amount': num(lb[f'C{r}'].value), 'margin': num(lb[f'F{r}'].value),
                 'amort': num(lb[f'G{r}'].value or 0), 'row': f'LBO!A{r}'})
save('lbo_debt', debt)
pj = find(lb, 'MANAGEMENT PROJECTIONS')
yr = find_after(lb, 'Fiscal year ending', pj)
prow = {k: find_after(lb, lab, pj) for k, lab in [('revenue', 'Revenue'), ('ebitda', 'Adjusted EBITDA'),
        ('op_income', 'GAAP operating income'), ('capex', 'Capital expenditures'), ('nwc', 'Changes in net working capital'),
        ('sbc', 'Stock-based compensation expense')]}
sofr_r = find(lb, 'Term SOFR')
lyears = []
for col in 'DEFGHI':
    row = {'year': str(lb[f'{col}{yr}'].value), **{k: num(lb[f'{col}{r}'].value) for k, r in prow.items()},
           'sofr': num(lb[f'{col}{sofr_r}'].value)}
    lyears.append(row)
save('lbo_years', lyears)
