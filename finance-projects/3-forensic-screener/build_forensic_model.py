"""Forensic Red-Flag Screener - Excel model builder.

Creates Forensic_Screener_<COMPANY>.xlsx with:
  Inputs      - 6 fiscal years of line items (consolidated OR standalone, never mixed),
                each with report + page reference. Missing values = "NOT FOUND".
  Checks      - every check computed by live formulas (Beneish M-Score and its 8 variables,
                accruals ratio, 3-yr cash conversion, receivables vs revenue, receivable days,
                interest-on-cash implied yield, governance flags) with GREEN / AMBER / RED status.
  Score       - 0-100 Forensic Risk Score (weights: M-Score 20, accruals 15, cash conversion 15,
                receivables 15, interest-on-cash 15, governance 20).
  Sources     - one row per annual report used.

Usage:  python3 build_forensic_model.py inputs.json out.xlsx
inputs.json = {"company":..., "basis":"Consolidated", "years":["FY2003",...,"FY2008"],
               "items": {item_key: {"FY2003": [value, "report", "page"], ...}}, "sources":[...],
               "governance": {...}}
Language rule: outputs say "red flag", "needs verification", "inconsistent with"; never that a
company committed fraud. No buy/sell/hold view.
"""
import json, sys
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.utils import get_column_letter as L

NF = "NOT FOUND"
ITEMS = [  # key, label (Rs crore unless stated)
    ("sales", "Revenue from operations (net sales)"),
    ("cogs", "Cost of revenue / cost of goods sold"),
    ("sga", "Selling, general & administrative expenses"),
    ("dep", "Depreciation & amortisation"),
    ("ebitda", "EBITDA (operating profit before D&A, excl. other income)"),
    ("np", "Net profit (from continuing operations, after tax)"),
    ("cfo", "Cash flow from operations"),
    ("rec", "Trade receivables (sundry debtors), net"),
    ("ca", "Total current assets"),
    ("ppe", "Net property, plant & equipment (net block)"),
    ("ta", "Total assets"),
    ("cl", "Total current liabilities"),
    ("ltd", "Long-term debt"),
    ("cash", "Cash & bank balances"),
    ("liqinv", "Liquid investments (liquid MF / short-term deposits not in cash)"),
    ("intinc", "Interest income"),
    ("fdrate", "Prevailing 1-yr bank FD rate (%), official source"),
]
GOV = [
    ("auditor_change", "Auditor resignation or mid-term change (1 = yes, 0 = no)"),
    ("qualified", "Qualified opinion or emphasis of matter (1/0)"),
    ("rpt_pct", "Related-party transactions as % of revenue"),
    ("pledge_pct", "Promoter shares pledged, % of promoter holding"),
    ("cfo_changes", "Number of CFO changes in the year"),
]
TH = {"m": -1.78, "accr": 0.10, "cconv": 0.50, "recgap": 0.10, "yield_frac": 0.5, "cash_big": 0.20,
      "rpt": 10, "pledge": 25}

def build(inp, out):
    yrs = inp["years"]; ny = len(yrs)
    wb = openpyxl.Workbook()
    b = Font(bold=True); hf = PatternFill("solid", fgColor="FFD54F"); red = Font(color="C62828")
    G = PatternFill("solid", fgColor="C8E6C9"); A = PatternFill("solid", fgColor="FFE082"); R = PatternFill("solid", fgColor="EF9A9A")

    # ---------- Inputs ----------
    wi = wb.active; wi.title = "Inputs"
    wi["A1"] = f"{inp['company']} - {inp['basis']} figures throughout ({inp.get('unit','Rs crore')} unless stated). Educational screen only."
    wi["A1"].font = b
    wi["A2"] = "Every figure carries its report and page. Missing = NOT FOUND (never estimated)."
    head = ["Key", "Line item"] + yrs + [f"{y} source (report, page)" for y in yrs]
    for j, h in enumerate(head, 1):
        c = wi.cell(4, j, h); c.font = b; c.fill = hf; c.alignment = Alignment(wrap_text=True)
    row = {}
    for i, (k, lab) in enumerate(ITEMS + GOV):
        r = 5 + i; row[k] = r
        wi.cell(r, 1, k); wi.cell(r, 2, lab)
        src = inp.get("items", {}).get(k, {}) if k not in dict(GOV) else inp.get("governance", {}).get(k, {})
        for j, y in enumerate(yrs):
            v = src.get(y)
            val = v[0] if v and v[0] is not None else NF
            c = wi.cell(r, 3 + j, val)
            if val == NF: c.font = red
            wi.cell(r, 3 + ny + j, f"{v[1]}, p.{v[2]}" if v and v[0] is not None else NF)
    wi.column_dimensions["A"].width = 12; wi.column_dimensions["B"].width = 52
    for j in range(ny): wi.column_dimensions[L(3 + j)].width = 12; wi.column_dimensions[L(3 + ny + j)].width = 22
    wi.freeze_panes = "C5"
    def I(k, j):  # cell ref of item k for year index j
        return f"Inputs!{L(3 + j)}{row[k]}"
    def num(*refs):
        return "AND(" + ",".join(f"ISNUMBER({x})" for x in refs) + ")"

    # ---------- Checks ----------
    wc = wb.create_sheet("Checks")
    wc["A1"] = "Checks by year (formulas). Status: RED = red flag, needs verification; AMBER = near threshold; GREEN = no flag; blank = not computable."
    wc["A1"].font = b
    for j, h in enumerate(["Check", "Threshold"] + yrs, 1):
        c = wc.cell(3, j, h); c.font = b; c.fill = hf
    crow = {}
    defs = []
    for j in range(ny):
        pass
    def add(key, label, thr, fn, fmt="0.00", start=1):
        r = 4 + len(crow); crow[key] = r
        wc.cell(r, 1, label); wc.cell(r, 2, thr)
        for j in range(ny):
            if j < start: wc.cell(r, 3 + j, ""); continue
            wc.cell(r, 3 + j, fn(j)).number_format = fmt
    p = lambda j: j - 1
    add("DSRI", "DSRI  (rec/sales) t / t-1", "", lambda j: f'=IFERROR(IF({num(I("rec",j),I("sales",j),I("rec",p(j)),I("sales",p(j)))},({I("rec",j)}/{I("sales",j)})/({I("rec",p(j))}/{I("sales",p(j))}),""),"")')
    add("GMI", "GMI  gross margin t-1 / t", "", lambda j: f'=IFERROR(IF({num(I("sales",j),I("cogs",j),I("sales",p(j)),I("cogs",p(j)))},(({I("sales",p(j))}-{I("cogs",p(j))})/{I("sales",p(j))})/(({I("sales",j)}-{I("cogs",j)})/{I("sales",j)}),""),"")')
    add("AQI", "AQI  asset quality index", "", lambda j: f'=IFERROR(IF({num(I("ca",j),I("ppe",j),I("ta",j),I("ca",p(j)),I("ppe",p(j)),I("ta",p(j)))},(1-({I("ca",j)}+{I("ppe",j)})/{I("ta",j)})/(1-({I("ca",p(j))}+{I("ppe",p(j))})/{I("ta",p(j))}),""),"")')
    add("SGI", "SGI  sales growth index", "", lambda j: f'=IFERROR(IF({num(I("sales",j),I("sales",p(j)))},{I("sales",j)}/{I("sales",p(j))},""),"")')
    add("DEPI", "DEPI  depreciation index", "", lambda j: f'=IFERROR(IF({num(I("dep",j),I("ppe",j),I("dep",p(j)),I("ppe",p(j)))},({I("dep",p(j))}/({I("dep",p(j))}+{I("ppe",p(j))}))/({I("dep",j)}/({I("dep",j)}+{I("ppe",j)})),""),"")')
    add("SGAI", "SGAI  SG&A index", "", lambda j: f'=IFERROR(IF({num(I("sga",j),I("sales",j),I("sga",p(j)),I("sales",p(j)))},({I("sga",j)}/{I("sales",j)})/({I("sga",p(j))}/{I("sales",p(j))}),""),"")')
    add("LVGI", "LVGI  leverage index", "", lambda j: f'=IFERROR(IF({num(I("cl",j),I("ltd",j),I("ta",j),I("cl",p(j)),I("ltd",p(j)),I("ta",p(j)))},(({I("cl",j)}+{I("ltd",j)})/{I("ta",j)})/(({I("cl",p(j))}+{I("ltd",p(j))})/{I("ta",p(j))}),""),"")')
    add("TATA", "TATA  (NP - CFO) / total assets", "", lambda j: f'=IFERROR(IF({num(I("np",j),I("cfo",j),I("ta",j))},({I("np",j)}-{I("cfo",j)})/{I("ta",j)},""),"")', "0.000", 0)
    col = lambda k, j: f"{L(3 + j)}{crow[k]}"
    add("M", "Beneish M-Score", f"flag if > {TH['m']}", lambda j: "=IF(COUNT(" + ",".join(col(k, j) for k in ("DSRI", "GMI", "AQI", "SGI", "DEPI", "SGAI", "LVGI", "TATA")) + f')=8,-4.84+0.92*{col("DSRI",j)}+0.528*{col("GMI",j)}+0.404*{col("AQI",j)}+0.892*{col("SGI",j)}+0.115*{col("DEPI",j)}-0.172*{col("SGAI",j)}+4.679*{col("TATA",j)}-0.327*{col("LVGI",j)},"")')
    add("ACCR", "Accruals ratio (NP - CFO) / avg total assets", f"flag if > {TH['accr']:.0%}", lambda j: f'=IFERROR(IF({num(I("np",j),I("cfo",j),I("ta",j),I("ta",p(j)))},({I("np",j)}-{I("cfo",j)})/AVERAGE({I("ta",j)},{I("ta",p(j))}),""),"")', "0.0%")
    add("CCONV", "Cash conversion: 3-yr CFO / 3-yr EBITDA", f"flag if < {TH['cconv']:.0%}", lambda j: f'=IFERROR(IF(AND(COUNT({I("cfo",j-2)},{I("cfo",j-1)},{I("cfo",j)})=3,COUNT({I("ebitda",j-2)},{I("ebitda",j-1)},{I("ebitda",j)})=3),SUM({I("cfo",j-2)},{I("cfo",j-1)},{I("cfo",j)})/SUM({I("ebitda",j-2)},{I("ebitda",j-1)},{I("ebitda",j)}),""),"")', "0.0%", 2)
    add("RECG", "Receivables growth", "", lambda j: f'=IFERROR(IF({num(I("rec",j),I("rec",p(j)))},{I("rec",j)}/{I("rec",p(j))}-1,""),"")', "0.0%")
    add("SALG", "Revenue growth", "", lambda j: f'=IFERROR(IF({num(I("sales",j),I("sales",p(j)))},{I("sales",j)}/{I("sales",p(j))}-1,""),"")', "0.0%")
    add("GAP", "Gap: receivables growth - revenue growth", f"flag if > {TH['recgap']*100:.0f}pp for 2+ yrs", lambda j: f'=IF(COUNT({col("RECG",j)},{col("SALG",j)})=2,{col("RECG",j)}-{col("SALG",j)},"")', "0.0%")
    add("RECDAYS", "Receivable days (rec / revenue x 365)", "context", lambda j: f'=IFERROR(IF({num(I("rec",j),I("sales",j))},{I("rec",j)}/{I("sales",j)}*365,""),"")', "0", 0)
    add("CASHSH", "Cash + liquid investments / total assets", f"'large' if > {TH['cash_big']:.0%}", lambda j: f'=IFERROR(IF({num(I("cash",j),I("ta",j))},({I("cash",j)}+N({I("liqinv",j)}))/{I("ta",j)},""),"")', "0.0%", 0)
    add("YIELD", "Implied yield on cash = interest income / avg(cash + bank + liquid inv)", "compare with FD rate", lambda j: f'=IFERROR(IF({num(I("intinc",j),I("cash",j),I("cash",p(j)))},{I("intinc",j)}/AVERAGE({I("cash",j)}+N({I("liqinv",j)}),{I("cash",p(j))}+N({I("liqinv",p(j))})),""),"")', "0.00%")
    add("FD", "Prevailing bank FD rate", "input", lambda j: f'=IF(ISNUMBER({I("fdrate",j)}),{I("fdrate",j)}/100,"")', "0.00%", 0)
    add("GOVN", "Governance items present (count of 5)", "flag if any", lambda j: (
        f'=IF(COUNT({I("auditor_change",j)},{I("qualified",j)},{I("rpt_pct",j)},{I("pledge_pct",j)},{I("cfo_changes",j)})=0,"",'
        f'N(AND(ISNUMBER({I("auditor_change",j)}),N({I("auditor_change",j)})>0))+N(AND(ISNUMBER({I("qualified",j)}),N({I("qualified",j)})>0))+N(AND(ISNUMBER({I("rpt_pct",j)}),N({I("rpt_pct",j)})>{TH["rpt"]}))+N(AND(ISNUMBER({I("pledge_pct",j)}),N({I("pledge_pct",j)})>{TH["pledge"]}))+N(AND(ISNUMBER({I("cfo_changes",j)}),N({I("cfo_changes",j)})>0)))'), "0", 0)
    # status rows
    wc.cell(4 + len(crow) + 1, 1, "STATUS BY YEAR").font = b
    srow = {}
    def status(key, label, fn):
        r = 4 + len(crow) + 2 + len(srow); srow[key] = r
        wc.cell(r, 1, label)
        for j in range(ny): wc.cell(r, 3 + j, fn(j))
    status("M", "M-Score", lambda j: f'=IF({col("M",j)}="","",IF({col("M",j)}>{TH["m"]},"RED",IF({col("M",j)}>-2.22,"AMBER","GREEN")))')
    status("ACCR", "Accruals", lambda j: f'=IF({col("ACCR",j)}="","",IF({col("ACCR",j)}>{TH["accr"]},"RED",IF({col("ACCR",j)}>0.05,"AMBER","GREEN")))')
    status("CCONV", "Cash conversion", lambda j: f'=IF({col("CCONV",j)}="","",IF({col("CCONV",j)}<{TH["cconv"]},"RED",IF({col("CCONV",j)}<0.7,"AMBER","GREEN")))')
    status("GAP", "Receivables vs revenue", lambda j: "" if j < 1 else (
        f'=IF({col("GAP",j)}="","",IF(AND({col("GAP",j)}>{TH["recgap"]},N({col("GAP",j-1)})>{TH["recgap"]}),"RED",IF({col("GAP",j)}>{TH["recgap"]},"AMBER","GREEN")))'))
    status("CASHY", "Interest on cash", lambda j: f'=IF(OR({col("YIELD",j)}="",{col("FD",j)}="",{col("CASHSH",j)}=""),"",IF(AND({col("CASHSH",j)}>{TH["cash_big"]},{col("YIELD",j)}<{TH["yield_frac"]}*{col("FD",j)}),"RED",IF({col("YIELD",j)}<0.75*{col("FD",j)},"AMBER","GREEN")))')
    status("GOVN", "Governance", lambda j: f'=IF({col("GOVN",j)}="","",IF({col("GOVN",j)}>0,"RED","GREEN"))')
    last = 4 + len(crow) + 2 + len(srow)
    rng = f"C{4 + len(crow) + 2}:{L(2 + ny)}{last}"
    for word, fill in (("RED", R), ("AMBER", A), ("GREEN", G)):
        wc.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=[f'"{word}"'], fill=fill))
    wc.column_dimensions["A"].width = 62; wc.column_dimensions["B"].width = 26
    for j in range(ny): wc.column_dimensions[L(3 + j)].width = 11

    # ---------- Score ----------
    wsx = wb.create_sheet("Score")
    wsx["A1"] = f"{inp['company']} - Forensic Risk Score (0 = no flags, 100 = every check flagged every year)"; wsx["A1"].font = b
    for j, h in enumerate(["Component", "Weight", "Years checkable", "Years RED", "Years AMBER", "Points", "Rule"], 1):
        c = wsx.cell(3, j, h); c.font = b; c.fill = hf
    comps = [("M", "Beneish M-Score", 20), ("ACCR", "Accruals ratio", 15), ("CCONV", "Cash conversion", 15),
             ("GAP", "Receivables vs revenue", 15), ("CASHY", "Interest-on-cash", 15), ("GOVN", "Governance", 20)]
    for i, (k, lab, w) in enumerate(comps):
        r = 4 + i; sr = srow[k]; rg = f"Checks!C{sr}:{L(2 + ny)}{sr}"
        wsx.cell(r, 1, lab); wsx.cell(r, 2, w)
        wsx.cell(r, 3, f'=COUNTIF({rg},"RED")+COUNTIF({rg},"AMBER")+COUNTIF({rg},"GREEN")')
        wsx.cell(r, 4, f'=COUNTIF({rg},"RED")'); wsx.cell(r, 5, f'=COUNTIF({rg},"AMBER")')
        wsx.cell(r, 6, f'=IF(C{r}=0,"",B{r}*(D{r}+0.5*E{r})/C{r})').number_format = "0.0"
        wsx.cell(r, 7, "weight x (RED years + 0.5 x AMBER years) / checkable years")
    wsx["A11"] = "Forensic Risk Score (0-100)"; wsx["A11"].font = b
    wsx["F11"] = '=IF(SUM(B4:B9*(C4:C9>0))=0,"NO DATA",SUM(F4:F9)/SUMPRODUCT(B4:B9,--(C4:C9>0))*100)'
    wsx["F11"] = '=IF(SUMPRODUCT(B4:B9,--(C4:C9>0))=0,"NO DATA",SUM(F4:F9)/SUMPRODUCT(B4:B9,--(C4:C9>0))*100)'
    wsx["F11"].number_format = "0"; wsx["F11"].font = Font(bold=True, size=14)
    wsx["A12"] = "Weight coverage (share of the 100 weight points that could be computed)"
    wsx["F12"] = "=SUMPRODUCT(B4:B9,--(C4:C9>0))/100"; wsx["F12"].number_format = "0%"
    wsx["A14"] = ("Reading: a high score means more red flags that need verification. It is not proof of manipulation or fraud, "
                  "and it is not a buy/sell/hold view. Thresholds are study settings (M-Score -1.78 from Beneish 1999; some analysts use -2.22).")
    wsx.column_dimensions["A"].width = 30; wsx.column_dimensions["G"].width = 60

    # ---------- Sources ----------
    so = wb.create_sheet("Sources")
    for j, h in enumerate(["Fiscal year", "Report", "Issuer / filer", "Official URL", "Accessed on"], 1):
        c = so.cell(1, j, h); c.font = b; c.fill = hf
    for i, s in enumerate(inp.get("sources", [])):
        for j, k in enumerate(["fy", "report", "filer", "url", "accessed"], 1): so.cell(2 + i, j, s.get(k, NF))
    if not inp.get("sources"): so.cell(2, 1, NF)
    so.column_dimensions["D"].width = 100; so.column_dimensions["B"].width = 30
    wb.save(out)

if __name__ == "__main__":
    build(json.load(open(sys.argv[1])), sys.argv[2])
    print("saved", sys.argv[2])
