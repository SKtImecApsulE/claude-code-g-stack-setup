"""Build the Mutual Fund Overlap Checker workbook + charts from parsed AMC disclosures."""
import json, datetime as dt
from collections import defaultdict
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.formatting.rule import ColorScaleRule
from openpyxl.utils import get_column_letter as L

ACCESSED = "2026-12-07"
OUT = "/home/user/claude-code-g-stack-setup/finance-projects/2-mf-overlap"
H = json.load(open("holdings.json"))
CODES = ["A", "B", "C", "D", "E"]
ALLOC = {c: 0.20 for c in CODES}
SHORT = {"A": "SBI Large Cap", "B": "Nippon Large Cap", "C": "PPFAS Flexi Cap",
         "D": "Nippon Growth Mid Cap", "E": "SBI Small Cap"}
bold = Font(bold=True); hdr_fill = PatternFill("solid", fgColor="FFD54F")
def header(ws, row, vals):
    for j, v in enumerate(vals, 1):
        c = ws.cell(row, j, v); c.font = bold; c.fill = hdr_fill
        c.alignment = Alignment(wrap_text=True, vertical="top")

wb = openpyxl.Workbook()

# ---------------- Inputs ----------------
wi = wb.active; wi.title = "Inputs"
wi["A1"] = "Mutual Fund Overlap Checker - Educational project only. Describes overlap only; no recommendation to buy, sell, switch or keep any fund."
wi["A1"].font = bold
header(wi, 3, ["Code", "Scheme", "AMC", "Allocation", "Portfolio as-of date", "Equity % of NAV (as disclosed)"])
for i, c in enumerate(CODES):
    r = 4 + i
    wi.cell(r, 1, c); wi.cell(r, 2, H[c]["name"]); wi.cell(r, 3, H[c]["amc"])
    wi.cell(r, 4, ALLOC[c]).number_format = "0%"
    wi.cell(r, 5, "2026-10-31")
    wi.cell(r, 6, f"=SUMIF(Holdings!$A:$A,A{r},Holdings!$F:$F)/100").number_format = "0.00%"
wi["C9"] = "Total"; wi["D9"] = "=SUM(D4:D8)"; wi["D9"].number_format = "0%"
wi["A11"] = "Change the allocations in D4:D8 (they must sum to 100%); every sheet recalculates."
for col, w in zip("ABCDEF", (6, 36, 26, 11, 18, 18)): wi.column_dimensions[col].width = w

# ---------------- Holdings ----------------
wh = wb.create_sheet("Holdings")
header(wh, 1, ["Fund", "Scheme", "Stock name (as in AMC file)", "ISIN", "Industry (as in AMC file)",
               "% of net assets (disclosed)", "Weight rescaled to 100% of equity"])
r = 2
for c in CODES:
    for x in H[c]["holdings"]:
        wh.cell(r, 1, c); wh.cell(r, 2, H[c]["name"]); wh.cell(r, 3, x["name"]); wh.cell(r, 4, x["isin"])
        wh.cell(r, 5, x["industry"]); wh.cell(r, 6, round(x["pct"], 4))
        wh.cell(r, 7, f"=F{r}/SUMIF($A:$A,A{r},$F:$F)").number_format = "0.00%"
        r += 1
hold_last = r - 1
for col, w in zip("ABCDEFG", (6, 30, 40, 15, 30, 14, 16)): wh.column_dimensions[col].width = w
wh.freeze_panes = "A2"

# ---------------- Wide (ISIN x fund) ----------------
isins = []; first_name = {}; first_ind = {}
for c in CODES:
    for x in H[c]["holdings"]:
        if x["isin"] not in first_name:
            isins.append(x["isin"]); first_name[x["isin"]] = x["name"]; first_ind[x["isin"]] = x["industry"]
ww = wb.create_sheet("Wide")
header(ww, 1, ["ISIN", "Stock name", "Industry"] + [f"w_{c} ({SHORT[c]})" for c in CODES] + ["# funds holding", "Look-through weight"])
for i, isin in enumerate(isins):
    r = 2 + i
    ww.cell(r, 1, isin); ww.cell(r, 2, first_name[isin]); ww.cell(r, 3, first_ind[isin])
    for j, c in enumerate(CODES):
        ww.cell(r, 4 + j, f'=SUMIFS(Holdings!$G:$G,Holdings!$A:$A,"{c}",Holdings!$D:$D,$A{r})').number_format = "0.00%"
    ww.cell(r, 9, f'=COUNTIF(D{r}:H{r},">0")')
    ww.cell(r, 10, f"=SUMPRODUCT(D{r}:H{r},TRANSPOSE(Inputs!$D$4:$D$8))").number_format = "0.00%"
    # TRANSPOSE inside SUMPRODUCT needs array eval in older Excel; use explicit form instead:
    ww.cell(r, 10, "=" + "+".join(f"{L(4+j)}{r}*Inputs!$D${4+j}" for j in range(5))).number_format = "0.00%"
wide_last = 1 + len(isins)
for col, w in zip("ABCDEFGHIJ", (15, 40, 30, 12, 12, 12, 12, 12, 9, 12)): ww.column_dimensions[col].width = w
ww.freeze_panes = "D2"

# ---------------- Overlap_Matrix ----------------
wo = wb.create_sheet("Overlap_Matrix")
wo["A1"] = "Pairwise overlap = sum over common stocks of MIN(weight in A, weight in B), weights rescaled to 100% of equity. Matched by ISIN."
wo["A1"].font = bold
for j, c in enumerate(CODES):
    wo.cell(3, 2 + j, f"{c}: {SHORT[c]}").font = bold
    wo.cell(4 + j, 1, f"{c}: {SHORT[c]}").font = bold
rng = lambda j: f"Wide!${L(4+j)}$2:${L(4+j)}${wide_last}"
for i in range(5):
    for j in range(5):
        a, b = rng(i), rng(j)
        f = f"=SUMPRODUCT(({a}<{b})*{a}+({a}>={b})*{b})"
        wo.cell(4 + i, 2 + j, f).number_format = "0.0%"
wo.conditional_formatting.add("B4:F8", ColorScaleRule(start_type="num", start_value=0, start_color="FFF8E1",
                                                      end_type="num", end_value=1, end_color="E0A800"))
wo["A10"] = "Average pairwise overlap (off-diagonal)"
wo["B10"] = "=(SUM(B4:F8)-SUM(B4,C5,D6,E7,F8))/20"; wo["B10"].number_format = "0.0%"
wo["A12"] = "Helper grid: a_i x a_j x O_ij"; wo["A12"].font = bold
for i in range(5):
    for j in range(5):
        wo.cell(13 + i, 2 + j, f"=Inputs!$D${4+i}*Inputs!$D${4+j}*{L(2+j)}{4+i}").number_format = "0.0000"
wo["A19"] = "Effective number of funds N_eff = 1 / SUM(a_i a_j O_ij)"; wo["A19"].font = bold
wo["B19"] = "=1/SUM(B13:F17)"; wo["B19"].number_format = "0.00"
wo["A20"] = "Check with equal-weight shortcut n/(1+(n-1)*avg overlap)"
wo["B20"] = "=5/(1+4*B10)"; wo["B20"].number_format = "0.00"
wo["A22"] = "One-line reading: see Summary sheet."
wo.column_dimensions["A"].width = 52
for col in "BCDEF": wo.column_dimensions[col].width = 18

# ---------------- Common_Stocks ----------------
wc = wb.create_sheet("Common_Stocks")
header(wc, 1, ["ISIN", "Stock name", "# funds"] + [f"w_{c}" for c in CODES] + ["Average weight (5 funds)"])
cnt = {isin: sum(1 for c in CODES if any(x["isin"] == isin for x in H[c]["holdings"])) for isin in isins}
common = [i for i in isins if cnt[i] >= 3]
for k, isin in enumerate(common):
    r = 2 + k; wr = 2 + isins.index(isin)
    wc.cell(r, 1, isin); wc.cell(r, 2, first_name[isin])
    wc.cell(r, 3, f"=Wide!I{wr}")
    for j in range(5): wc.cell(r, 4 + j, f"=Wide!{L(4+j)}{wr}").number_format = "0.00%"
    wc.cell(r, 9, f"=AVERAGE(D{r}:H{r})").number_format = "0.00%"
wc["A" + str(len(common) + 3)] = "List = every stock held by 3 or more of the 5 funds (from Wide!I). Average is across all 5 funds (0 where not held)."
for col, w in zip("ABCDEFGHI", (15, 40, 8, 10, 10, 10, 10, 10, 14)): wc.column_dimensions[col].width = w

# ---------------- Look_Through ----------------
wl = wb.create_sheet("Look_Through")
wl["A1"] = "Look-through portfolio: weight of each stock = SUM(allocation to fund x stock weight in that fund)."; wl["A1"].font = bold
header(wl, 3, ["Rank", "ISIN", "Stock name", "Look-through weight"])
for k in range(15):
    r = 4 + k
    wl.cell(r, 1, k + 1)
    wl.cell(r, 4, f"=LARGE(Wide!$J$2:$J${wide_last},A{r})").number_format = "0.00%"
    wl.cell(r, 2, f"=INDEX(Wide!$A$2:$A${wide_last},MATCH(D{r},Wide!$J$2:$J${wide_last},0))")
    wl.cell(r, 3, f"=INDEX(Wide!$B$2:$B${wide_last},MATCH(D{r},Wide!$J$2:$J${wide_last},0))")
wl["A20"] = "Top 15 total"; wl["D20"] = "=SUM(D4:D18)"; wl["D20"].number_format = "0.00%"
# sectors
sectors = sorted(set(first_ind.values()))
header(wl, 3, ["Rank", "ISIN", "Stock name", "Look-through weight"])
wl["F3"] = "Industry (all, as in AMC files)"; wl["G3"] = "Look-through weight"
wl["F3"].font = wl["G3"].font = bold; wl["F3"].fill = wl["G3"].fill = hdr_fill
for k, s in enumerate(sectors):
    r = 4 + k
    wl.cell(r, 6, s); wl.cell(r, 7, f"=SUMIF(Wide!$C$2:$C${wide_last},F{r},Wide!$J$2:$J${wide_last})").number_format = "0.00%"
sec_last = 3 + len(sectors)
wl["I3"] = "Top 5 industries"; wl["I3"].font = bold; wl["I3"].fill = hdr_fill
wl["J3"] = "Weight"; wl["J3"].font = bold; wl["J3"].fill = hdr_fill
for k in range(5):
    r = 4 + k
    wl.cell(r, 10, f"=LARGE($G$4:$G${sec_last},{k+1})").number_format = "0.00%"
    wl.cell(r, 9, f"=INDEX($F$4:$F${sec_last},MATCH(J{r},$G$4:$G${sec_last},0))")
for col, w in zip("ABCDEFGHIJ", (6, 15, 40, 14, 2, 40, 14, 2, 40, 10)): wl.column_dimensions[col].width = w

# ---------------- Sources ----------------
ws = wb.create_sheet("Sources")
header(ws, 1, ["Fund", "Scheme", "AMC", "Official file (AMC website)", "Sheet in file", "Portfolio as-of", "Accessed on"])
for i, c in enumerate(CODES):
    for j, v in enumerate([c, H[c]["name"], H[c]["amc"], H[c]["url"], H[c]["sheet"], "2026-10-31", ACCESSED], 1):
        ws.cell(2 + i, j, v)
notes = [
    "Method notes:",
    "Equity holdings = listed Indian equity shares (ISIN type 01) and foreign equity in the equity section of each AMC file. Excluded: REITs/InvITs, debt, T-bills, CPs/CDs, TREPS, MF units, cash, derivatives.",
    "PPFAS Flexi Cap's equity includes ~1.3% of NAV in hedged (arbitrage) positions offset by short futures; they are kept as disclosed. A few hedged lines shown as '$0.00%' in the file have no numeric weight and are excluded.",
    "Weights rescaled so each fund's equity holdings add to 100% (Holdings!G). Stocks matched by ISIN, never by name.",
    "Allocation assumed 20% each (prompt default); change it on the Inputs sheet.",
    "All five portfolios share the same as-of date (31 Oct 2026), the latest month published on all three AMC sites on the access date.",
]
for k, n in enumerate(notes): ws.cell(9 + k, 1, n)
for col, w in zip("ABCDEFG", (6, 32, 24, 110, 12, 12, 12)): ws.column_dimensions[col].width = w

wb.save(f"{OUT}/MF_Overlap_Checker.xlsx")
json.dump({"isins": isins, "common": common, "sectors": sectors}, open("mf_meta.json", "w"))
print("saved", len(isins), "unique ISINs,", len(common), "held by 3+")

# ---------------- Summary (added after results were checked) ----------------
SUMMARY = ("Five equity funds, 20% each, portfolios as of 31 Oct 2026 from the AMCs' own monthly disclosures, matched by ISIN. "
"Pairwise overlap ranges from 0% to 52%. The two large-cap funds (SBI Large Cap and Nippon India Large Cap) share 52% of their equity weight, "
"and each overlaps 31-39% with Parag Parikh Flexi Cap, which holds the same large banks and IT names; its ~10% in US stocks is unique. "
"The mid-cap fund overlaps 3-19% with the others and the small-cap fund under 5% with any of them. "
"Average pairwise overlap is about 16%, so the effective number of funds is about 3.0: the five funds diversify roughly like three. "
"Twenty stocks are held by three or more funds; banks are about 19% of the look-through portfolio. "
"Limits: one month's snapshot, and overlap of holdings is not correlation of returns. "
"This describes overlap only and is not a recommendation on any fund.")
wb = openpyxl.load_workbook(f"{OUT}/MF_Overlap_Checker.xlsx")
sm = wb.create_sheet("Summary", 0)
sm["A1"] = "Mutual Fund Overlap Checker - Summary (educational only)"; sm["A1"].font = Font(bold=True, size=13)
sm["A3"] = SUMMARY; sm["A3"].alignment = Alignment(wrap_text=True, vertical="top")
sm.column_dimensions["A"].width = 110; sm.row_dimensions[3].height = 190
sm["A5"] = "Key numbers (live formulas):"; sm["A5"].font = bold
for k, (lab, f, fmt) in enumerate([("Effective number of funds (N_eff)", "=Overlap_Matrix!B19", "0.00"),
                                    ("Average pairwise overlap", "=Overlap_Matrix!B10", "0.0%"),
                                    ("Highest overlap: SBI Large Cap vs Nippon Large Cap", "=Overlap_Matrix!C4", "0.0%"),
                                    ("Top-15 look-through stocks, share of portfolio", "=Look_Through!D20", "0.0%")]):
    sm.cell(6 + k, 1, lab); c = sm.cell(6 + k, 2, f); c.number_format = fmt
sm.column_dimensions["B"].width = 12
sm["A11"] = f"Word count of summary: {len(SUMMARY.split())}"
wb.save(f"{OUT}/MF_Overlap_Checker.xlsx")
print("summary words", len(SUMMARY.split()))
