import sys, openpyxl, numpy as np, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
src, outdir = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(src, data_only=True)
raw, calc, bs = wb["Raw_Data"], wb["Calculations"], wb["Bucket_Summary"]
rows = []
for r in range(2, 42):
    rows.append(dict(name=raw.cell(r, 2).value, sym=raw.cell(r, 3).value, date=raw.cell(r, 5).value,
                     qib=raw.cell(r, 11).value, gain=calc.cell(r, 3).value, gopen=calc.cell(r, 4).value, hit=calc.cell(r, 8).value))
num = lambda v: isinstance(v, (int, float))
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 9})
FOOT = "Educational only. Official data: SEBI prospectuses, BSE bhavcopy. No GMP. Not a view on any IPO."
made = []
# factual chart: listing-day gain per IPO (close and open)
d = sorted([x for x in rows if num(x["gain"])], key=lambda x: x["gain"])
fig, ax = plt.subplots(figsize=(9, 7), dpi=200)
y = np.arange(len(d))
ax.barh(y, [x["gain"] for x in d], color=["#2E7D32" if x["gain"] > 0 else "#C62828" for x in d], label="on close")
ax.scatter([x["gopen"] for x in d], y, color="#222", s=12, zorder=3, label="on open")
ax.set_yticks(y, [f'{x["sym"]} ({x["date"][5:]})' for x in d], fontsize=7)
ax.axvline(0, color="#555", lw=.8); ax.set_xlabel("Listing-day gain vs issue price (%)")
med = np.median([x["gain"] for x in d])
ax.axvline(med, color="#E0A800", ls="--", lw=1.2, label=f"median on close = {med:.1f}%")
ax.set_title(f"Listing-day gain, {len(d)} of 40 mainboard IPOs with an official issue price\n(BSE listings, 17 Sep - 7 Dec 2026)")
ax.legend(fontsize=8, loc="lower right"); ax.grid(axis="x", alpha=.3)
fig.text(.01, .005, FOOT, fontsize=6.5, color="#666"); fig.tight_layout(); fig.savefig(f"{outdir}/listing_gains.png"); plt.close(fig); made.append("listing_gains.png")
# charts (a)-(c) need QIB subscription
pts = [x for x in rows if num(x["qib"]) and num(x["gain"])]
if len(pts) >= 3:
    fig, ax = plt.subplots(figsize=(8, 5.5), dpi=200)
    ax.scatter([x["qib"] for x in pts], [x["gain"] for x in pts], color="#3F51B5")
    ax.set_xscale("log"); ax.axhline(0, color="#555", lw=.8)
    g = np.array([x["gain"] for x in pts]); q1, q3 = np.percentile(g, [25, 75]); iqr = q3 - q1
    for x in pts:
        if x["gain"] > q3 + 1.5 * iqr or x["gain"] < q1 - 1.5 * iqr or x["qib"] == max(p["qib"] for p in pts):
            ax.annotate(x["sym"], (x["qib"], x["gain"]), fontsize=7, xytext=(4, 4), textcoords="offset points")
    ax.set_xlabel("QIB subscription (times, log scale)"); ax.set_ylabel("Listing gain on close (%)")
    ax.set_title("(a) QIB subscription vs listing-day gain"); ax.grid(alpha=.3)
    fig.text(.01, .005, FOOT, fontsize=6.5, color="#666"); fig.tight_layout(); fig.savefig(f"{outdir}/a_scatter_qib_vs_gain.png"); plt.close(fig); made.append("a")
    B = [bs.cell(r, 1).value for r in range(2, 6)]
    med = [bs.cell(r, 3).value for r in range(2, 6)]; cnt = [bs.cell(r, 2).value for r in range(2, 6)]
    fig, ax = plt.subplots(figsize=(7, 4.5), dpi=200)
    ax.bar(B, [m if num(m) else 0 for m in med], color="#E0A800")
    for i, (m, n) in enumerate(zip(med, cnt)): ax.text(i, (m if num(m) else 0), f"{m:.1f}%\n(n={n})" if num(m) else f"n={n}", ha="center", va="bottom", fontsize=8)
    ax.set_ylabel("Median listing gain on close (%)"); ax.set_title("(b) Median listing gain by QIB bucket"); ax.axhline(0, color="#555", lw=.8)
    fig.text(.01, .005, FOOT, fontsize=6.5, color="#666"); fig.tight_layout(); fig.savefig(f"{outdir}/b_median_gain_by_bucket.png"); plt.close(fig); made.append("b")
    hits = [bs.cell(r, 6).value or 0 for r in range(2, 6)]; miss = [bs.cell(r, 7).value or 0 for r in range(2, 6)]
    fig, ax = plt.subplots(figsize=(7, 4.5), dpi=200)
    ax.bar(B, hits, color="#2E7D32", label="HIT (within +/-5pp)"); ax.bar(B, miss, bottom=hits, color="#C62828", label="MISS")
    ax.set_ylabel("Number of IPOs"); ax.set_title("(c) Hit vs miss by QIB bucket (leave-one-out bucket median)"); ax.legend(fontsize=8)
    fig.text(.01, .005, FOOT, fontsize=6.5, color="#666"); fig.tight_layout(); fig.savefig(f"{outdir}/c_hit_vs_miss.png"); plt.close(fig); made.append("c")
print("made", made, "| QIB points:", len(pts))
