# Forensic Red-Flag Screener: Zetwerk Manufacturing Businesses Ltd

*Educational project only. The language is "red flag", "needs verification" and "inconsistent with". Nothing here says the company did anything wrong. No buy/sell/hold view.*

## Company and data

- **Company:** Zetwerk Manufacturing Businesses Ltd, listed 23 Oct 2026.
- **Basis:** **consolidated restated** figures throughout (Ind AS), in ₹ million.
- **Source:** the final Prospectus filed with SEBI (Oct 2026), Restated Consolidated Financial Information:
  - balance sheet: PDF p.438
  - P&L: p.439
  - cash flow: p.442
  - related-party summary: pp.93–97
  - auditor changes: p.119
  - emphasis of matter: pp.38–40
  - CFO changes: p.504
- **Cross-check:** the FY2024–26 balance sheet was checked against the UDRHP (Aug 2026).
- **Page references:** every input cell carries its page on the `Inputs` sheet.

**Why Zetwerk.**
- **Company sites blocked:** company investor sites, BSE's archive and the RBI blocked this cloud environment, so SEBI offer documents were the only reachable official source.
- **Not Infosys:** Infosys listed in 1993 and has no SEBI offer document.
- **Why Zetwerk:** it was picked from the IPO sample because it is a manufacturing business with heavy receivables.

**Coverage gap.** Only **three fiscal years (FY2024–FY2026)** are public, against the six the prompt asks for. That means:
- M-Score and accruals cover FY2025–26.
- 3-year cash conversion covers FY2026 only.

## Result: Forensic Risk Score 41 / 100 (85% of the weight computable)

| Check | FY2024 | FY2025 | FY2026 | Status |
|---|---|---|---|---|
| Beneish M-Score | – | −2.55 | −2.55 | GREEN (below −2.22) |
| Accruals (NP − CFO) / average TA | – | 0.2% | −7.8% | GREEN |
| 3-yr cash conversion (CFO / EBITDA) | – | – | **−213%** | **RED**: CFO negative every year while operating EBITDA was positive |
| Receivables growth − revenue growth | – | −6pp | −20pp | GREEN; receivable days fell from 73 to 59 |
| Implied yield on cash | – | 8.1% | 6.2% | not scored: official FD rate NOT FOUND |
| Governance items | 2 | 2 | 1 | **RED** |

**Governance items by year:**
- **FY2024:** the previous auditor resigned (casual vacancy filled 20 Oct 2023), and a CFO was appointed.
- **FY2025:** emphasis of matter on a ₹815.65 mn Bangladesh receivable, and a CFO change.
- **FY2026:** emphasis of matter on ₹886.06 mn of receivables.
- **Related-party sales** were 1.6–4.9% of revenue, below the 10% threshold.

These are red flags that need verification, not findings of wrongdoing. The "What to verify next" page lists the follow-ups.

## Files

| File | What it is |
|---|---|
| `Forensic_Risk_Report_Zetwerk.pdf` | The 4-page report: score summary; green/amber/red table of checks by year with the 8 M-Score variables; charts (M-Score trend, CFO vs net profit, interest-on-cash); "What to verify next" plus method and limits |
| `Forensic_Screener_Zetwerk.xlsx` | Inputs (with page references), Checks, Score and Sources, all as live formulas |
| `zetwerk_inputs.json`, `zetwerk_report_notes.json` | The extracted figures and the report notes |
| `build_forensic_model.py`, `make_report.py` | Reusable engine for any company |

## Limits

- **Three years only:** there are 3 years of data, not 6.
- **Scope mismatch:** net profit and CFO include discontinued operations, because the cash-flow statement doesn't split them. EBITDA is continuing operations only.
- **Proxies:** SG&A = employee benefits + other expenses. COGS = materials + stock-in-trade + change in inventories.
- **Promoter pledge per year:** NOT FOUND. Only pre-RHP pledges are disclosed: 1.85% of capital by the promoters and 4.80% by the promoter group and others.
- **Bank FD rate:** NOT FOUND (the RBI website was unreachable), so interest-on-cash is excluded from the score.

## Run (any company)

```bash
python3 build_forensic_model.py zetwerk_inputs.json Forensic_Screener_Zetwerk.xlsx
```

```bash
soffice --headless --convert-to xlsx --outdir recalc Forensic_Screener_Zetwerk.xlsx
```

```bash
python3 make_report.py recalc/Forensic_Screener_Zetwerk.xlsx Forensic_Risk_Report_Zetwerk.pdf zetwerk_report_notes.json
```
