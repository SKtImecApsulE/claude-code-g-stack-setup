# Forensic Red-Flag Screener

*Educational project only. Its language is "red flag", "needs verification" and "inconsistent with"; it never states that a company committed fraud. It gives no buy/sell/hold view.*

## Status: engine built, company data not yet loaded

The planned case is the guide's own back-test: **Satyam Computer Services, FY2003–FY2008** (6 years, consolidated), to be compared with Infosys and Wipro.
- BSE's annual-report archive can only be reached through its API, which this environment can't use.
- The other official copy is the companies' Form 20-F filings with the US SEC. Satyam, Infosys and Wipro were all US-listed and reported consolidated US GAAP figures, so using them throughout avoids any GAAP mixing.
- Access to SEC EDGAR was blocked in this session. SEC's fair-access policy asks automated clients for a real contact in the User-Agent, and that needs your approval.

No figures have been made up. The model and the report are ready to run as soon as the inputs are filled from the filings.

## Files

| File | What it does |
|---|---|
| `build_forensic_model.py` | Builds `Forensic_Screener_<company>.xlsx` from an inputs JSON (each value carries its report and page) |
| `make_report.py` | Turns the recalculated workbook into the 4-page **Forensic Risk Report** PDF |

## Model (all live formulas)

| Check | Formula | Study threshold |
|---|---|---|
| Beneish M-Score | −4.84 + 0.920 DSRI + 0.528 GMI + 0.404 AQI + 0.892 SGI + 0.115 DEPI − 0.172 SGAI + 4.679 TATA − 0.327 LVGI (all 8 variables shown) | RED if > −1.78, AMBER if > −2.22 |
| Accruals ratio | (net profit − CFO) / average total assets | RED if > 10% |
| Cash conversion | 3-year rolling CFO / EBITDA | RED if < 50% |
| Receivables vs revenue | receivables growth − revenue growth, plus receivable days | RED if > 10pp for 2+ years in a row |
| Interest-on-cash | interest income / average(cash + bank + liquid investments), compared with the bank FD rate | RED if cash is over 20% of assets and the yield is under half the FD rate |
| Governance | auditor change, qualified opinion or emphasis of matter, RPT % of revenue, promoter pledge %, CFO changes | RED if any present |

**Score (0–100).** The weights are M-Score 20, accruals 15, cash conversion 15, receivables 15, interest-on-cash 15 and governance 20. Points = weight × (RED years + 0.5 × AMBER years) / years checked, rescaled to the weight that could be computed (the coverage is reported).

**Testing.** Tested on synthetic scratch numbers only (not shipped): the formulas match hand calculations and the PDF renders 4 pages.

## Run

```bash
python3 build_forensic_model.py inputs.json Forensic_Screener_Satyam.xlsx
```

```bash
soffice --headless --convert-to xlsx --outdir recalc Forensic_Screener_Satyam.xlsx
```

```bash
python3 make_report.py recalc/Forensic_Screener_Satyam.xlsx Forensic_Risk_Report_Satyam.pdf
```
