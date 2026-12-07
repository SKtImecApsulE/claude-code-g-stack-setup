"""Build IPO Listing Reality Checker workbook from verified rows (ipo_rows.json)."""
import json
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.formula import ArrayFormula
from openpyxl.chart import ScatterChart, BarChart, Reference, Series

OUT = "/home/user/claude-code-g-stack-setup/finance-projects/1-ipo-reality-checker/IPO_Listing_Reality_Checker.xlsx"
ROWS = json.load(open("ipo_rows.json"))
ACCESSED = "2026-12-07"
CUTOFF = "2026-12-07"
NF = "NOT FOUND"
N = len(ROWS)
bold = Font(bold=True); hdr = PatternFill("solid", fgColor="FFD54F"); nf_font = Font(color="C62828")

def header(ws, row, vals, widths=None):
    for j, v in enumerate(vals, 1):
        c = ws.cell(row, j, v); c.font = bold; c.fill = hdr
        c.alignment = Alignment(wrap_text=True, vertical="top")
    if widths:
        for j, w in enumerate(widths, 1):
            ws.column_dimensions[openpyxl.utils.get_column_letter(j)].width = w

def put(ws, r, c, v, fmt=None):
    cell = ws.cell(r, c, NF if v is None else v)
    if v is None: cell.font = nf_font
    if fmt and v is not None: cell.number_format = fmt
    return cell

wb = openpyxl.Workbook()
# ---------------- Raw_Data ----------------
ws = wb.active; ws.title = "Raw_Data"
cols = ["#", "Company", "BSE symbol", "ISIN", "Listing date (first BSE trade)", "Issue price (Rs)",
        "Issue size (Rs crore)", "Fresh issue (Rs crore)", "OFS (Rs crore)", "Fresh issue % of size",
        "QIB subscription (x)", "NII subscription (x)", "Retail subscription (x)", "Total subscription (x)",
        "Listing-day open (Rs, BSE)", "Listing-day close (Rs, BSE)",
        "Source: offer document (SEBI)", "Offer-doc page(s) for price / size", "Source: listing-day prices (BSE bhavcopy)",
        "Source: subscription", "Accessed on", "Notes"]
header(ws, 1, cols, [4, 34, 13, 14, 12, 10, 11, 11, 11, 10, 10, 10, 10, 10, 11, 11, 60, 14, 60, 34, 11, 40])
ws.freeze_panes = "C2"
for i, x in enumerate(ROWS):
    r = 2 + i
    ws.cell(r, 1, i + 1); ws.cell(r, 2, x["company"]); ws.cell(r, 3, x["sym"]); ws.cell(r, 4, x["isin"])
    ws.cell(r, 5, x["listing_date"])
    put(ws, r, 6, x.get("price"), "0.00")
    # issue size = fresh + OFS as a formula when both are known, else the disclosed total, else NOT FOUND
    if x.get("fresh_cr") is not None and x.get("ofs_cr") is not None:
        ws.cell(r, 7, f"=H{r}+I{r}").number_format = "#,##0.00"
    else:
        put(ws, r, 7, x.get("size_cr"), "#,##0.00")
    put(ws, r, 8, x.get("fresh_cr"), "#,##0.00"); put(ws, r, 9, x.get("ofs_cr"), "#,##0.00")
    ws.cell(r, 10, f'=IF(AND(ISNUMBER(H{r}),ISNUMBER(G{r}),G{r}>0),H{r}/G{r},"{NF}")').number_format = "0%"
    for c in (11, 12, 13, 14): put(ws, r, c, x.get(["qib", "nii", "retail", "total"][c - 11]), "0.00")
    put(ws, r, 15, x.get("open"), "0.00"); put(ws, r, 16, x.get("close"), "0.00")
    ws.cell(r, 17, x.get("doc_pdf") or NF); ws.cell(r, 18, x.get("doc_pages") or NF)
    ws.cell(r, 19, x["bhav_url"]); ws.cell(r, 20, x.get("sub_src") or "NOT FOUND - NSE/BSE bid-detail pages not reachable from the build environment")
    ws.cell(r, 21, ACCESSED); ws.cell(r, 22, x.get("note", ""))
last = 1 + N

# ---------------- Calculations ----------------
wc = wb.create_sheet("Calculations")
ccols = ["#", "Company", "Listing gain % (close)", "Listing gain % (open)", "QIB bucket",
         "Predicted gain % (bucket median, leave-one-out)", "Actual - predicted (pp)", "HIT / MISS (+/-5pp)",
         "rank gain | QIB", "rank QIB", "rank gain | NII", "rank NII", "rank gain | Retail", "rank Retail",
         "rank gain | Total", "rank Total"]
header(wc, 1, ccols, [4, 34, 12, 12, 10, 16, 12, 11, 9, 9, 9, 9, 9, 9, 9, 9])
wc.freeze_panes = "C2"
G = f"$C$2:$C${last}"; B = f"$E$2:$E${last}"
for i in range(N):
    r = 2 + i
    wc.cell(r, 1, f"=Raw_Data!A{r}"); wc.cell(r, 2, f"=Raw_Data!B{r}")
    wc.cell(r, 3, f'=IF(AND(ISNUMBER(Raw_Data!P{r}),ISNUMBER(Raw_Data!F{r})),(Raw_Data!P{r}-Raw_Data!F{r})/Raw_Data!F{r}*100,"{NF}")').number_format = "0.0"
    wc.cell(r, 4, f'=IF(AND(ISNUMBER(Raw_Data!O{r}),ISNUMBER(Raw_Data!F{r})),(Raw_Data!O{r}-Raw_Data!F{r})/Raw_Data!F{r}*100,"{NF}")').number_format = "0.0"
    wc.cell(r, 5, f'=IF(ISNUMBER(Raw_Data!K{r}),IF(Raw_Data!K{r}<10,"<10x",IF(Raw_Data!K{r}<50,"10-50x",IF(Raw_Data!K{r}<=100,"50-100x",">100x"))),"{NF}")')
    # leave-one-out median of the IPO's own bucket, excluding its own row
    f = (f'=IF(OR(E{r}="{NF}",NOT(ISNUMBER(C{r}))),"",IFERROR(MEDIAN(IF(({B}=E{r})*(ROW({G})<>ROW())*ISNUMBER({G}),{G})),""))')
    wc.cell(r, 6).value = ArrayFormula(f"F{r}", f); wc.cell(r, 6).number_format = "0.0"
    wc.cell(r, 7, f'=IF(ISNUMBER(F{r}),C{r}-F{r},"")').number_format = "0.0"
    wc.cell(r, 8, f'=IF(ISNUMBER(G{r}),IF(ABS(G{r})<=5,"HIT","MISS"),"")')
    # Spearman helpers: average ranks among rows where BOTH values are numeric
    for k, sc in enumerate("KLMN"):
        S = f"Raw_Data!${sc}$2:${sc}${last}"; s = f"Raw_Data!{sc}{r}"
        gcol, scol = 9 + 2 * k, 10 + 2 * k
        both = f"AND(ISNUMBER(C{r}),ISNUMBER({s}))"
        wc.cell(r, gcol, f'=IF({both},COUNTIFS({G},"<"&C{r},{S},">=0")+(COUNTIFS({G},C{r},{S},">=0")+1)/2,"")')
        wc.cell(r, scol, f'=IF({both},COUNTIFS({S},"<"&{s},{G},">-1E+300")+(COUNTIFS({S},{s},{G},">-1E+300")+1)/2,"")')
wc.cell(last + 2, 2, "Spearman correlation of listing gain (close) with:").font = bold
for k, lab in enumerate(["QIB", "NII", "Retail", "Total"]):
    r = last + 3 + k
    gl = openpyxl.utils.get_column_letter(9 + 2 * k); sl = openpyxl.utils.get_column_letter(10 + 2 * k)
    wc.cell(r, 2, f"{lab} subscription")
    wc.cell(r, 3, f'=IF(COUNT({gl}2:{gl}{last})<3,"NOT ENOUGH DATA",CORREL({gl}2:{gl}{last},{sl}2:{sl}{last}))').number_format = "0.00"
    wc.cell(r, 4, f'=COUNT({gl}2:{gl}{last})&" pairs"')
wc.cell(last + 8, 2, "Spearman = Pearson correlation of average ranks (ties averaged), computed only over IPOs where both values are official numbers.")

# ---------------- Bucket_Summary ----------------
wbk = wb.create_sheet("Bucket_Summary")
header(wbk, 1, ["QIB bucket", "Count", "Median listing gain % (close)", "% with positive gain",
                "Hit rate (+/-5pp, leave-one-out)", "Hits", "Misses"], [14, 9, 14, 14, 16, 8, 8])
H = f"Calculations!$H$2:$H${last}"; CB = f"Calculations!$E$2:$E${last}"; CG = f"Calculations!$C$2:$C${last}"
for k, b in enumerate(["<10x", "10-50x", "50-100x", ">100x"]):
    r = 2 + k
    wbk.cell(r, 1, b)
    wbk.cell(r, 2, f'=COUNTIF({CB},"="&A{r})')
    wbk.cell(r, 3).value = ArrayFormula(f"C{r}", f'=IFERROR(MEDIAN(IF(({CB}=A{r})*ISNUMBER({CG}),{CG})),"")')
    wbk.cell(r, 3).number_format = "0.0"
    wbk.cell(r, 4, f'=IF(B{r}=0,"",COUNTIFS({CB},"="&A{r},{CG},">0")/B{r})').number_format = "0%"
    wbk.cell(r, 6, f'=COUNTIFS({CB},"="&A{r},{H},"HIT")'); wbk.cell(r, 7, f'=COUNTIFS({CB},"="&A{r},{H},"MISS")')
    wbk.cell(r, 5, f'=IF(F{r}+G{r}=0,"",F{r}/(F{r}+G{r}))').number_format = "0%"
wbk["A6"] = f"QIB = {NF}"; wbk["B6"] = f'=COUNTIF({CB},"{NF}")'
wbk["A7"] = "Total (must be 40)"; wbk["B7"] = "=SUM(B2:B6)"; wbk["A7"].font = wbk["B7"].font = bold
wbk["A9"] = "Overall hit rate"; wbk["A9"].font = bold
wbk["B9"] = '=IF(SUM(F2:G5)=0,"NO DATA",SUM(F2:F5)/SUM(F2:G5))'; wbk["B9"].number_format = "0%"
wbk["A11"] = "All 40 IPOs (no bucketing)"; wbk["A11"].font = bold
wbk["A12"] = "Median listing gain % (close)"; wbk["C12"] = f"=MEDIAN({CG})"; wbk["C12"].number_format = "0.0"
wbk["A13"] = "Median listing gain % (open)"; wbk["C13"] = f"=MEDIAN(Calculations!$D$2:$D${last})"; wbk["C13"].number_format = "0.0"
wbk["A14"] = "% with positive gain (close)"; wbk["C14"] = f'=COUNTIF({CG},">0")/COUNT({CG})'; wbk["C14"].number_format = "0%"
wbk["A15"] = "IPOs with a computable gain"; wbk["C15"] = f"=COUNT({CG})"
wbk["A17"] = "Buckets: <10x, 10-50x (10 to <50), 50-100x (50 to 100 inclusive), >100x. A HIT = actual gain within +/-5 percentage points of the leave-one-out bucket median."

# native Excel charts bound to the cells: they fill in automatically once subscription data are entered
sc = ScatterChart(); sc.title = "QIB subscription (log scale) vs listing gain %"; sc.style = 13
sc.x_axis.title = "QIB subscription (x, log scale)"; sc.y_axis.title = "Listing gain % (close)"
sc.x_axis.scaling.logBase = 10
xs = Reference(ws, min_col=11, min_row=2, max_row=last); ys = Reference(wc, min_col=3, min_row=2, max_row=last)
s = Series(ys, xs, title="IPOs"); s.marker.symbol = "circle"; s.graphicalProperties.line.noFill = True; sc.series.append(s)
sc.height, sc.width = 8, 15; wbk.add_chart(sc, "I2")
bc = BarChart(); bc.title = "Median listing gain % by QIB bucket"; bc.y_axis.title = "Median gain %"
bc.add_data(Reference(wbk, min_col=3, min_row=1, max_row=5), titles_from_data=True)
bc.set_categories(Reference(wbk, min_col=1, min_row=2, max_row=5)); bc.height, bc.width = 7, 15; wbk.add_chart(bc, "I19")
hc = BarChart(); hc.type = "col"; hc.grouping = "stacked"; hc.overlap = 100; hc.title = "Hit vs miss by QIB bucket"
hc.add_data(Reference(wbk, min_col=6, max_col=7, min_row=1, max_row=5), titles_from_data=True)
hc.set_categories(Reference(wbk, min_col=1, min_row=2, max_row=5)); hc.height, hc.width = 7, 15; wbk.add_chart(hc, "I34")

# ---------------- Sources ----------------
src = wb.create_sheet("Sources")
header(src, 1, ["Item", "Official source", "URL", "Accessed on"], [36, 40, 110, 12])
items = [
    ("IPO universe (mainboard)", "SEBI - Filings > Public Issues > Prospectus and Red Herring Documents lists", "https://www.sebi.gov.in/sebiweb/home/HomeAction.do?doListing=yes&sid=3&ssid=15&smid=12"),
    ("IPO universe (RHPs)", "SEBI - Filings > Public Issues > Red Herring Documents filed with RoC", "https://www.sebi.gov.in/sebiweb/home/HomeAction.do?doListing=yes&sid=3&ssid=15&smid=11"),
    ("Listing date, listing-day open/close", "BSE daily equity bhavcopy (one file per trading day; per-row URL in Raw_Data!S)", "https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_YYYYMMDD_F_0000.CSV"),
    ("Issue price, fresh issue, OFS", "Final Prospectus filed with SEBI (per-row PDF in Raw_Data!Q, page in R)", "see Raw_Data"),
    ("QIB / NII / Retail / Total subscription", "NSE / BSE bid details - NOT FOUND (exchange pages refused automated access from the build environment)", "https://www.nseindia.com/  |  https://www.bseindia.com/publicissue"),
]
for k, (a, b, c) in enumerate(items):
    src.cell(2 + k, 1, a); src.cell(2 + k, 2, b); src.cell(2 + k, 3, c); src.cell(2 + k, 4, ACCESSED)
notes = [
    f"Cut-off date: {CUTOFF} (fixed). Sample = the 40 most recent mainboard IPOs whose shares first traded on BSE on or before the cut-off.",
    "Mainboard test: the issuer filed its offer document with SEBI (SME offer documents are filed with the exchanges, not SEBI). Exchange migrations, demergers and relistings without a SEBI offer document were excluded.",
    "Listing date = first trading day of the new ISIN in the BSE bhavcopy with previous close 0. Prices are BSE; NSE prices could not be retrieved.",
    "IPOs listed only on NSE in the same window could not be priced (NSE unreachable) and are not in the sample: see the 'Excluded' table below.",
    "No grey market premium (GMP) data used or shown. No apply/avoid or buy/sell view on any IPO.",
]
for k, n in enumerate(notes): src.cell(9 + k, 1, n)
ex = json.load(open("excluded.json")) if __import__("os").path.exists("excluded.json") else []
src.cell(16, 1, "Excluded (SEBI final prospectus in window, but no BSE listing found)").font = bold
for k, e in enumerate(ex):
    src.cell(17 + k, 1, e["name"]); src.cell(17 + k, 2, e["reason"]); src.cell(17 + k, 3, e["url"])

wb.save(OUT); print("saved", OUT, N, "rows")

# ---------------- Verification + Summary (added after checks) ----------------
wb = openpyxl.load_workbook(OUT)
vf = wb.create_sheet("Verification")
header(vf, 1, ["IPO", "Check", "What was compared", "Result", "Done on"], [14, 28, 90, 40, 12])
checks = [
 ("FOODLINK", "Listing prices", "Second, independent download of BSE bhavcopy 03-Dec-2026, row ISIN INE0PJD01021: open 192.15, close 191.50, prev close 0.00", "Matches Raw_Data"),
 ("ZETWERK", "Listing prices", "Second download of BSE bhavcopy 23-Oct-2026, row ISIN INE09PO01019: open 159.00, close 138.30, prev close 0.00", "Matches Raw_Data"),
 ("RENTOMOJO", "Listing prices", "Second download of BSE bhavcopy 17-Sep-2026, row ISIN INE08T701025: open 480.00, close 532.95, prev close 0.00", "Matches Raw_Data"),
 ("FOODLINK", "Issue price / size", "Prospectus cover: 18,887,738 shares for Rs 3,607.56 mn -> Rs 191.0/share; text states Offer Price Rs 191", "Consistent"),
 ("ZETWERK", "Issue price / size", "Prospectus cover: 332,007,155 shares for Rs 50,123.28 mn (net of employee discount) at Offer Price Rs 151", "Consistent"),
 ("RENTOMOJO", "Issue price / size", "Prospectus cover: OFS 27,365,529 shares x Rs 404 = Rs 11,055.67 mn as stated", "Consistent"),
 ("All 33 priced IPOs", "Issue price / size", "For every row, fresh-issue (or OFS) share count x offer price reproduces the cover amount (small gaps = stated employee discount)", "Consistent"),
 ("All 40", "Subscription (QIB/NII/Retail/Total)", "Final-day category-wise figures must come from NSE/BSE bid details; those pages refused automated access", "NOT FOUND - verify by hand on nseindia.com / bseindia.com"),
]
for k, c in enumerate(checks):
    for j, v in enumerate(c, 1): vf.cell(2 + k, j, v)
    vf.cell(2 + k, 5, ACCESSED)
SUMMARY = open("summary.txt").read().strip()
sm = wb.create_sheet("Summary", 0)
sm["A1"] = "IPO Listing Reality Checker - Summary (educational only; no GMP; no view on any IPO)"; sm["A1"].font = Font(bold=True, size=13)
sm["A3"] = SUMMARY; sm["A3"].alignment = Alignment(wrap_text=True, vertical="top")
sm.column_dimensions["A"].width = 110; sm.row_dimensions[3].height = 260
sm["A5"] = "Live numbers"; sm["A5"].font = bold
for k, (lab, f, fmt) in enumerate([("IPOs in sample", "=Bucket_Summary!B7", "0"),
        ("IPOs with a computable listing gain", "=Bucket_Summary!C15", "0"),
        ("Median listing gain % (close)", "=Bucket_Summary!C12", "0.0"),
        ("Median listing gain % (open)", "=Bucket_Summary!C13", "0.0"),
        ("% closing above issue price", "=Bucket_Summary!C14", "0%"),
        ("Overall leave-one-out hit rate (+/-5pp)", "=Bucket_Summary!B9", "0%")]):
    sm.cell(6 + k, 1, lab); sm.cell(6 + k, 2, f).number_format = fmt
sm.column_dimensions["B"].width = 14
sm["A13"] = f"Summary word count: {len(SUMMARY.split())}"
wb.save(OUT); print("summary words", len(SUMMARY.split()))
