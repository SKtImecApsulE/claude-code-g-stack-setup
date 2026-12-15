"""Build the company template the dashboard's Company workbench reads, blank and with Reliance filled in.

python3 tools/make_company_template.py Financial_Models.xlsx templates/ <dashboard data dir>
The labels in column A are what the dashboard matches, so keep them as written.
"""
import sys
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.comments import Comment

SRC, OUT = sys.argv[1], sys.argv[2].rstrip('/')
BLUE, BOLD, SUB = Font(name='Arial', color='0000FF', size=10), Font(name='Arial', bold=True, size=10), Font(name='Arial', italic=True, color='666666', size=9)
BASE, HEAD = Font(name='Arial', size=10), Font(name='Arial', bold=True, color='FFFFFF', size=10)
HFILL, REQ = PatternFill('solid', fgColor='1F3864'), PatternFill('solid', fgColor='FFF2CC')

COMPANY = [('Company name', 'req', None), ('Ticker', '', None), ('Currency code', 'req', 'e.g. INR, USD, GBP'),
           ('Units of figures', 'req', 'e.g. crore, millions. Every amount below and in Peers uses this unit.'),
           ('Share price', 'req', 'Per share, in the currency above'),
           ('Shares outstanding', 'req', 'In the same unit as the figures: crore shares for ₹ crore, millions for $ millions'),
           ('Price date', '', None), ('Non-operating investments', '', 'Added to equity value in the DCF and comps (e.g. listed stakes)'),
           ('Source', '', 'Where the figures come from')]
HIST = [('Revenue', 'req'), ('EBITDA', 'req'), ('Depreciation & amortisation', ''), ('Other income', ''),
        ('Finance costs', ''), ('Tax expense', ''), ('Profit after tax', ''), ('Net profit to shareholders', 'req'),
        ('Capital expenditure', ''), ('Cash & short-term investments', 'req'), ('Trade receivables', ''), ('Inventories', ''),
        ('Trade payables', ''), ('Net fixed assets', ''), ('Total debt', 'req'), ('Minority interest', ''),
        ("Shareholders' equity", 'req'), ('Total assets', '')]
ASSUME = [('Revenue growth', 'Last year\'s growth, else 5%. One value applies to every year; or fill five years across.'),
          ('EBITDA margin', 'Last year'), ('D&A % of revenue', 'Last year'), ('Capex % of revenue', 'Last year'),
          ('Tax rate', 'Tax / pre-tax profit last year, else 25%'), ('Interest rate on debt', 'Finance costs / average debt, else 8%'),
          ('Dividend payout', '0%'), ('Receivable days', 'Last year'), ('Inventory days', 'Last year (days of operating costs)'),
          ('Payable days', 'Last year (days of operating costs)'), ('Risk-free rate', '5%'), ('Equity beta', '1.0'),
          ('Equity risk premium', '6%'), ('Pre-tax cost of debt', 'Interest rate on debt'), ('Target debt weight', 'Debt / (debt + market cap)'),
          ('Terminal growth', '4%'), ('Exit EV/EBITDA multiple', 'Today\'s EV / EBITDA')]
PEER_COLS = ['Company', 'Ticker', 'Share price', 'Shares outstanding', 'Net debt', 'Minority interest', 'EBITDA (LTM)', 'EPS (LTM)']
LBO = [('Offer premium', '30%'), ('Senior debt (x EBITDA)', '3.0x'), ('Senior interest rate', '9%'), ('Senior amortisation (% a year)', '5%'),
       ('Junior debt (x EBITDA)', '1.0x'), ('Junior interest rate', '12%'), ('Fees (% of EV)', '2%'), ('Minimum cash', '2% of revenue'),
       ('Cash sweep', '100%'), ('LBO exit EV/EBITDA multiple', 'Entry multiple'), ('Holding period (years)', '5 (1 to 5)')]
PCTS = {'Revenue growth', 'EBITDA margin', 'D&A % of revenue', 'Capex % of revenue', 'Tax rate', 'Interest rate on debt', 'Dividend payout',
        'Risk-free rate', 'Equity risk premium', 'Pre-tax cost of debt', 'Target debt weight', 'Terminal growth', 'Offer premium',
        'Senior interest rate', 'Senior amortisation (% a year)', 'Junior interest rate', 'Fees (% of EV)', 'Cash sweep'}


def build(path, d):
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Company'
    for col, w in zip('ABCDEFGHI', (40, 16, 16, 16, 16, 16, 16, 16, 60)):
        ws.column_dimensions[col].width = w
    ws['A1'] = 'Company template for the valuation dashboard'; ws['A1'].font = Font(name='Arial', bold=True, size=14)
    ws['A2'] = ('Fill the blue cells; yellow rows are required. Keep the labels in column A as written: the dashboard finds rows by them. '
                'Amounts in one unit throughout (see Units). Percentages as 0.15 or 15%. Leave an assumption blank to use the default shown.')
    ws['A2'].font = SUB; ws['A2'].alignment = Alignment(wrap_text=True); ws.merge_cells('A2:I2'); ws.row_dimensions[2].height = 30
    r = 4

    def head(text, cols=()):
        nonlocal r
        ws[f'A{r}'] = text; ws[f'A{r}'].font = HEAD; ws[f'A{r}'].fill = HFILL
        for i, c in enumerate(cols):
            cell = ws.cell(r, 2 + i, c); cell.font = HEAD; cell.fill = HFILL
        r += 1

    def put(row, col, v, pct=False):
        cell = ws.cell(row, col, v); cell.font = BLUE
        if pct: cell.number_format = '0.0%'
        elif isinstance(v, (int, float)): cell.number_format = '#,##0.00' if abs(v) < 1000 else '#,##0'

    head('COMPANY')
    for lab, req, note in COMPANY:
        ws[f'A{r}'] = lab; ws[f'A{r}'].font = BASE
        if req: ws[f'A{r}'].fill = REQ
        if d.get('company', {}).get(lab) is not None: put(r, 2, d['company'][lab])
        else: ws.cell(r, 2).font = BLUE
        if note: ws[f'I{r}'] = note; ws[f'I{r}'].font = SUB
        r += 1
    r += 1
    head('HISTORICAL FINANCIALS (oldest year on the left, up to 5 years)')
    ws[f'A{r}'] = 'Fiscal year'; ws[f'A{r}'].font = BOLD; ws[f'A{r}'].fill = REQ
    for i, y in enumerate(d.get('years', [])):
        c = ws.cell(r, 2 + i, y); c.font = Font(name='Arial', bold=True, color='0000FF', size=10); c.alignment = Alignment(horizontal='right')
    ws[f'I{r}'] = 'Year labels as text, e.g. FY2025 or 2024'; ws[f'I{r}'].font = SUB
    r += 1
    for lab, req in HIST:
        ws[f'A{r}'] = lab; ws[f'A{r}'].font = BASE
        if req: ws[f'A{r}'].fill = REQ
        for i, v in enumerate(d.get('hist', {}).get(lab, [])):
            if v is not None: put(r, 2 + i, v)
        r += 1
    ws[f'I{r-18}'] = 'Expenses as positive numbers.'; ws[f'I{r-18}'].font = SUB
    r += 1
    head('ASSUMPTIONS (blank = default)', ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5'])
    for lab, dflt in ASSUME:
        ws[f'A{r}'] = lab; ws[f'A{r}'].font = BASE
        v = d.get('assume', {}).get(lab)
        for i, x in enumerate(v if isinstance(v, list) else ([v] if v is not None else [])):
            put(r, 2 + i, x, lab in PCTS)
        ws[f'I{r}'] = 'Default: ' + dflt; ws[f'I{r}'].font = SUB
        r += 1
    r += 1
    head('PEERS (one company a row, same units as above; up to 12)', PEER_COLS[1:])
    ws[f'A{r-1}'] = 'PEERS: Company'
    peers = d.get('peers', [])
    for i in range(max(12, len(peers))):
        p = peers[i] if i < len(peers) else None
        if p:
            for j, v in enumerate(p):
                if j == 0: ws.cell(r, 1, v).font = BLUE
                else: put(r, 1 + j, v)
        r += 1
    r += 1
    head('LBO (blank = default)')
    for lab, dflt in LBO:
        ws[f'A{r}'] = lab; ws[f'A{r}'].font = BASE
        v = d.get('lbo', {}).get(lab)
        if v is not None: put(r, 2, v, lab in PCTS)
        ws[f'I{r}'] = 'Default: ' + dflt; ws[f'I{r}'].font = SUB
        r += 1
    ws.freeze_panes = 'B4'
    wb.save(path)


build(f'{OUT}/company_template.xlsx', {})

# ---- Reliance, from the workbook
src = openpyxl.load_workbook(SRC, data_only=True)
ts = src['3-Statement']
row_of = {}
for r in range(1, ts.max_row + 1):   # first match: some labels repeat in the cash flow statement
    if ts.cell(r, 1).value: row_of.setdefault(str(ts.cell(r, 1).value).strip(), r)
def h(label, sign=1, cols='CD'):
    return [None if ts[f'{c}{row_of[label]}'].value is None else sign * ts[f'{c}{row_of[label]}'].value for c in cols]
def sumrows(*labels):
    vals = [h(l) for l in labels]
    return [sum(v[i] for v in vals) for i in range(2)]
proj = 'EFGHI'
def drv(label, f=lambda v: v):
    return [round(f(ts[f'{c}{row_of[label]}'].value), 6) for c in proj]
import json, os
comps = json.load(open(os.path.join(sys.argv[3], 'comps_inputs.json')))['rows']   # dashboard data extracted from the Comps sheet
peers = [[c['company'], c['ticker'], c['price'], c['shares'], c['net_debt'], c['nci'], c['ltm_ebitda'], c['ltm_eps']]
         for c in comps if c.get('role') != 'Target']
tgt = next(c for c in comps if c.get('role') == 'Target')
inp = src['DCF']
dcf = {str(inp.cell(r, 1).value).strip(): inp.cell(r, 3).value for r in range(1, inp.max_row + 1) if inp.cell(r, 1).value}
rel = {
    'company': {'Company name': 'Reliance Industries', 'Ticker': 'RELIANCE', 'Currency code': 'INR', 'Units of figures': 'crore',
                'Share price': tgt['price'], 'Shares outstanding': ts[f'D{row_of["Shares outstanding (crore)"]}'].value,
                'Price date': '15-Dec-2026 (workbook)', 'Non-operating investments': ts[f'D{row_of["Non-current investments"]}'].value,
                'Source': 'Financial_Models.xlsx: 3-Statement, Comps and DCF sheets (consolidated annual reports)'},
    'years': ['FY2025', 'FY2026'],
    'hist': {'Revenue': h('Revenue from operations (net of GST)'), 'EBITDA': h('EBITDA (before other income)'),
             'Depreciation & amortisation': h('Depreciation, amortisation & depletion', -1), 'Other income': h('Other income'),
             'Finance costs': h('Finance costs', -1), 'Tax expense': h('Tax expense (current + deferred)', -1),
             'Profit after tax': h('Profit after tax'), 'Net profit to shareholders': h('Net profit attributable to RIL shareholders'),
             'Capital expenditure': h('Capital expenditure', -1), 'Cash & short-term investments': sumrows('Cash and cash equivalents', 'Current investments'),
             'Trade receivables': h('Trade receivables'), 'Inventories': h('Inventories'), 'Trade payables': h('Trade payables'),
             'Net fixed assets': h('Net fixed assets (PP&E, CWIP, spectrum, intangibles)'), 'Total debt': h('Borrowings (current + non-current)'),
             'Minority interest': h('Non-controlling interest'), "Shareholders' equity": h('Equity attributable to RIL shareholders'),
             'Total assets': h('Total assets')},
    'assume': {'Revenue growth': drv('Revenue growth'), 'EBITDA margin': drv('Operating costs (% of revenue)', lambda v: 1 - v),
               'Capex % of revenue': drv('Capex (% of revenue)'), 'Tax rate': drv('Tax rate (% of pre-tax income)'),
               'Interest rate on debt': drv('Finance cost (% of opening borrowings)'),
               'Dividend payout': drv('Dividend payout to RIL shareholders (% of net income)'),
               'Receivable days': drv('Trade receivables (days of revenue)'), 'Inventory days': drv('Inventories (days of operating costs)'),
               'Payable days': drv('Trade payables (days of operating costs)'),
               'Risk-free rate': dcf['Risk-free rate (India 10-year G-sec)'], 'Equity beta': dcf['Equity beta'],
               'Equity risk premium': dcf['Equity risk premium (India)'], 'Pre-tax cost of debt': dcf['Pre-tax cost of debt'],
               'Target debt weight': dcf['Target debt / (debt + equity)'], 'Terminal growth': dcf['Terminal growth rate (perpetuity method)'],
               'Exit EV/EBITDA multiple': dcf['Exit EV / EBITDA multiple (exit multiple method)']},
    'peers': [p for p in peers if p[0]],
    'lbo': {'Offer premium': 0.3, 'Senior debt (x EBITDA)': 2.5, 'Senior interest rate': 0.085, 'Senior amortisation (% a year)': 0.05,
            'Junior debt (x EBITDA)': 1.0, 'Junior interest rate': 0.11, 'Fees (% of EV)': 0.015, 'Minimum cash': 50000, 'Cash sweep': 1.0,
            'LBO exit EV/EBITDA multiple': 10, 'Holding period (years)': 5},
}
build(f'{OUT}/reliance_example.xlsx', rel)
print({k: v for k, v in rel['assume'].items() if not isinstance(v, list)}, len(rel['peers']))
