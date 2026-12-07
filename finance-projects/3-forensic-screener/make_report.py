"""Forensic Risk Report (4-page PDF) from a recalculated Forensic_Screener workbook.

Usage: soffice --headless --convert-to xlsx --outdir recalc <model.xlsx>
       python3 make_report.py recalc/<model.xlsx> <out.pdf>
Language rule: "red flag", "needs verification", "inconsistent with". Never "fraud". No buy/sell/hold view.
"""
import sys, io
import openpyxl, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image, PageBreak
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.units import mm

src, out = sys.argv[1], sys.argv[2]
import json as _json
EXTRA = _json.load(open(sys.argv[3])) if len(sys.argv) > 3 else {}
wb = openpyxl.load_workbook(src, data_only=True)
wi, wc, ws = wb["Inputs"], wb["Checks"], wb["Score"]
company = wi["A1"].value.split(" - ")[0]; basis = wi["A1"].value.split(" - ")[1].split(" figures")[0]
import re as _re; unit = (_re.search(r"\((Rs [a-z]+)", wi["A1"].value) or [None,"Rs crore"])[1]
yrs = [c.value for c in wc[3][2:] if c.value]
ny = len(yrs)
def rowvals(label_prefix, sheet=wc):
    for r in sheet.iter_rows(min_row=4, values_only=True):
        if r[0] and str(r[0]).startswith(label_prefix): return list(r[2:2 + ny])
    return [None] * ny
def inp(key):
    for r in wi.iter_rows(min_row=5, values_only=True):
        if r[0] == key: return [v if isinstance(v, (int, float)) else None for v in r[2:2 + ny]]
score = ws["F11"].value; cover = ws["F12"].value
comps = [r for r in ws.iter_rows(min_row=4, max_row=9, values_only=True)]

ss = getSampleStyleSheet()
H1 = ParagraphStyle("h1", parent=ss["Title"], fontSize=20, spaceAfter=6, alignment=0)
H2 = ParagraphStyle("h2", parent=ss["Heading2"], fontSize=13, spaceBefore=8, spaceAfter=4)
P = ParagraphStyle("p", parent=ss["BodyText"], fontSize=9.5, leading=13)
SM = ParagraphStyle("sm", parent=P, fontSize=7.5, leading=10, textColor=colors.HexColor("#555555"))
FILL = {"RED": colors.HexColor("#EF9A9A"), "AMBER": colors.HexColor("#FFE082"), "GREEN": colors.HexColor("#C8E6C9")}

def fig_png(fig):
    b = io.BytesIO(); fig.savefig(b, format="png", dpi=180, bbox_inches="tight"); plt.close(fig); b.seek(0); return b

def footer(c, d):
    c.saveState(); c.setFont("Helvetica", 7); c.setFillColor(colors.grey)
    c.drawString(15 * mm, 10 * mm, f"Forensic Risk Report - {company}. Educational screen only: red flags to verify, not proof of wrongdoing. No buy/sell/hold view.")
    c.drawRightString(195 * mm, 10 * mm, f"Page {d.page} / 4"); c.restoreState()

story = []
# ---- Page 1: score summary ----
story += [Paragraph(f"Forensic Risk Report: {company}", H1),
          Paragraph(f"{basis} figures, {yrs[0]} to {yrs[-1]}. Six checks scored 0-100. A screen points to what to check next; it is not a verdict.", P), Spacer(1, 6)]
sc_txt = "NO DATA" if not isinstance(score, (int, float)) else f"{score:.0f} / 100"
big = Table([[Paragraph(f"<font size=28><b>{sc_txt}</b></font>", P),
              Paragraph(f"<b>Forensic Risk Score</b><br/>Weight coverage: {cover:.0%} of the 100 weight points could be computed from the filings."
                        if isinstance(cover, (int, float)) else "<b>Forensic Risk Score</b>", P)]], colWidths=[55 * mm, 120 * mm])
big.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 1, colors.HexColor("#E0A800")), ("BACKGROUND", (0, 0), (0, 0), colors.HexColor("#FFF8E1")),
                         ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 10), ("BOTTOMPADDING", (0, 0), (-1, -1), 10)]))
story += [big, Spacer(1, 10), Paragraph("Score by component", H2)]
t = [["Component", "Weight", "Years checked", "RED years", "AMBER years", "Points"]]
for r in comps:
    t.append([r[0], r[1], r[2], r[3], r[4], "-" if r[5] in (None, "") else f"{r[5]:.1f}"])
tb = Table(t, colWidths=[55 * mm, 20 * mm, 27 * mm, 23 * mm, 25 * mm, 22 * mm])
tb.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#FFD54F")), ("GRID", (0, 0), (-1, -1), .4, colors.grey),
                        ("FONTSIZE", (0, 0), (-1, -1), 9), ("ALIGN", (1, 1), (-1, -1), "CENTER")]))
story += [tb, Spacer(1, 8),
          Paragraph("Points = weight x (RED years + 0.5 x AMBER years) / years checked. The score is rescaled to the weight that could be computed, "
                    "so a component with no usable data neither adds nor removes points; the coverage figure says how much was computable.", SM),
          Paragraph("How to read it", H2),
          Paragraph("RED = the figure is inconsistent with the study threshold and needs verification. AMBER = close to the threshold. GREEN = no flag. "
                    "Thresholds: M-Score above -1.78 (Beneish 1999; some analysts use -2.22); accruals above 10% of average assets; 3-year cash conversion "
                    "below 50%; receivables growing more than 10 percentage points faster than revenue for 2+ years; cash above 20% of assets earning less "
                    "than half the bank FD rate; any governance item present.", P),
          PageBreak()]
# ---- Page 2: checks table ----
story += [Paragraph("Checks by year", H2)]
labels = [("Beneish M-Score", "Beneish M-Score", "{:.2f}"), ("Accruals ratio", "Accruals ratio", "{:.1%}"),
          ("Cash conversion (3-yr)", "Cash conversion", "{:.0%}"), ("Receivables - revenue growth", "Gap: receivables", "{:+.0%}"),
          ("Receivable days", "Receivable days", "{:.0f}"), ("Implied yield on cash", "Implied yield", "{:.2%}"),
          ("Bank FD rate", "Prevailing bank FD", "{:.2%}"), ("Governance items (of 5)", "Governance items", "{:.0f}")]
status_of = {"Beneish M-Score": "M-Score", "Accruals ratio": "Accruals", "Cash conversion (3-yr)": "Cash conversion",
             "Receivables - revenue growth": "Receivables vs revenue", "Implied yield on cash": "Interest on cash", "Governance items (of 5)": "Governance"}
st_rows = {}
started = False
for r in wc.iter_rows(min_row=4, values_only=True):
    if r[0] == "STATUS BY YEAR": started = True; continue
    if started and r[0]: st_rows[r[0]] = list(r[2:2 + ny])
t = [["Check"] + yrs]; styles = []
for i, (lab, pre, fmt) in enumerate(labels):
    vals = rowvals(pre); st = st_rows.get(status_of.get(lab, ""), [None] * ny)
    row = [lab]
    for j, v in enumerate(vals):
        row.append("-" if not isinstance(v, (int, float)) else fmt.format(v))
        if st[j] in FILL: styles.append(("BACKGROUND", (1 + j, 1 + i), (1 + j, 1 + i), FILL[st[j]]))
    t.append(row)
tb = Table(t, colWidths=[52 * mm] + [21 * mm] * ny)
tb.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#FFD54F")), ("GRID", (0, 0), (-1, -1), .4, colors.grey),
                        ("FONTSIZE", (0, 0), (-1, -1), 8.5), ("ALIGN", (1, 0), (-1, -1), "CENTER")] + styles))
story += [tb, Spacer(1, 6), Paragraph("Green / amber / red shading = status for that year. '-' = not computable (an input was NOT FOUND or a prior year is needed).", SM),
          Paragraph("M-Score variables", H2)]
t = [["Variable"] + yrs]
for v in ("DSRI", "GMI", "AQI", "SGI", "DEPI", "SGAI", "LVGI", "TATA"):
    t.append([v] + ["-" if not isinstance(x, (int, float)) else f"{x:.3f}" for x in rowvals(v)])
tb = Table(t, colWidths=[52 * mm] + [21 * mm] * ny)
tb.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#FFD54F")), ("GRID", (0, 0), (-1, -1), .4, colors.grey),
                        ("FONTSIZE", (0, 0), (-1, -1), 8.5), ("ALIGN", (1, 0), (-1, -1), "CENTER")]))
story += [tb, Paragraph("M = -4.84 + 0.920 DSRI + 0.528 GMI + 0.404 AQI + 0.892 SGI + 0.115 DEPI - 0.172 SGAI + 4.679 TATA - 0.327 LVGI. "
                        "Built on US firms from the 1980s-90s; fast-growing honest firms can score high because sales growth is an input.", SM), PageBreak()]
# ---- Page 3: charts ----
story += [Paragraph("Trends", H2)]
m = rowvals("Beneish M-Score")
fig, ax = plt.subplots(figsize=(7.5, 2.8))
xs = [y for y, v in zip(yrs, m) if isinstance(v, (int, float))]; vs = [v for v in m if isinstance(v, (int, float))]
ax.plot(xs, vs, marker="o", color="#3F51B5"); ax.axhline(-1.78, color="#C62828", ls="--", lw=1, label="-1.78 threshold")
ax.legend(fontsize=8, loc="best")
ax.set_title("Beneish M-Score by year"); ax.grid(alpha=.3)
if not vs: ax.text(.5, .5, "Not computable: inputs NOT FOUND", ha="center", transform=ax.transAxes)
story += [Image(fig_png(fig), width=170 * mm, height=64 * mm)]
cfo, np_ = inp("cfo"), inp("np")
fig, ax = plt.subplots(figsize=(7.5, 2.8)); import numpy as np
x = np.arange(ny)
ax.bar(x - .2, [v or 0 for v in np_], .4, label="Net profit", color="#E0A800"); ax.bar(x + .2, [v or 0 for v in cfo], .4, label="Cash flow from operations", color="#3F51B5")
ax.set_xticks(x, yrs); ax.set_title(f"Cash from operations vs net profit ({unit})"); ax.legend(fontsize=8); ax.grid(axis="y", alpha=.3)
story += [Image(fig_png(fig), width=170 * mm, height=64 * mm)]
yl, fd = rowvals("Implied yield"), rowvals("Prevailing bank FD")
fig, ax = plt.subplots(figsize=(7.5, 2.4))
ax.plot(yrs, [v * 100 if isinstance(v, (int, float)) else np.nan for v in yl], marker="o", label="Implied yield on cash", color="#3F51B5")
ax.plot(yrs, [v * 100 if isinstance(v, (int, float)) else np.nan for v in fd], marker="s", ls="--", label="Bank FD rate", color="#C62828")
ax.set_ylabel("%"); ax.set_title("Interest-on-cash test"); ax.legend(fontsize=8); ax.grid(alpha=.3)
story += [Image(fig_png(fig), width=170 * mm, height=55 * mm), PageBreak()]
# ---- Page 4: what to verify next ----
story += [Paragraph("What to verify next", H2)]
todo = []
def reds(name): return [y for y, s in zip(yrs, st_rows.get(name, [])) if s == "RED"]
if reds("Interest on cash"): todo.append(f"Interest-on-cash red flag in {', '.join(reds('Interest on cash'))}: obtain bank confirmations / balance certificates and check where the cash is held and what it earns.")
if reds("M-Score"): todo.append(f"M-Score above -1.78 in {', '.join(reds('M-Score'))}: identify which variables drive it (DSRI, TATA and AQI are the most informative) and read the related notes.")
if reds("Accruals"): todo.append(f"Accruals above 10% of assets in {', '.join(reds('Accruals'))}: reconcile net profit to cash from operations line by line.")
if reds("Cash conversion"): todo.append(f"Weak cash conversion in {', '.join(reds('Cash conversion'))}: check working-capital build-up and revenue recognition notes.")
if reds("Receivables vs revenue"): todo.append(f"Receivables outgrowing revenue in {', '.join(reds('Receivables vs revenue'))}: check ageing, top debtors, and subsequent collections.")
if reds("Governance"): todo.append(f"Governance items in {', '.join(reds('Governance'))}: read the auditor's report, related-party note, shareholding pattern (pledges) and board changes.")
if not todo: todo.append("No RED status was computable. First fill the NOT FOUND inputs from the annual reports, then re-run.")
for x in EXTRA.get("verify", []): todo.append(x)
todo.append("Run the same screen on 2-3 peers from the same years to see how many false alarms it raises.")
todo.append("Re-check at least 3 input figures against the original report pages listed on the Inputs sheet.")
for k, s in enumerate(todo, 1): story.append(Paragraph(f"{k}. {s}", P))
story += [Paragraph("Method and limits", H2),
          Paragraph(f"All figures are {basis.lower()} and taken from the annual filings listed on the workbook's Sources sheet, with page numbers on the Inputs sheet. "
                    "Values not available from an official filing are marked NOT FOUND and never estimated. The thresholds are study settings, not rules. "
                    "A screen finds red flags that need verification; it does not establish wrongdoing.", P),
          ] + [Paragraph("- " + x, P) for x in EXTRA.get("limits", [])] + [Spacer(1, 8), Paragraph("Educational only. Not investment advice and not a buy/sell/hold view.", SM)]
SimpleDocTemplate(out, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=15 * mm, bottomMargin=18 * mm,
                  title=f"Forensic Risk Report - {company}").build(story, onFirstPage=footer, onLaterPages=footer)
print("saved", out)
