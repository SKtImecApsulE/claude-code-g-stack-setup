# Interactive dashboards (Claude artifacts)

*Educational only. No GMP data, no buy/sell/hold or apply/avoid view, and no recommendation on any fund.*

These are the source pages and data files for the three published dashboards. They are snapshots of what is stored in each artifact, so the dashboards themselves remain the live copies.

| Dashboard | Artifact | Data file(s) |
|---|---|---|
| IPO Listing Reality Checker | https://claude.ai/artifact/Pcvp6nhoQr5U4sTkMJyxan | `ipo/ipos.csv` (40 IPOs: SEBI prospectus + BSE bhavcopy) |
| Mutual Fund Overlap Checker | https://claude.ai/artifact/DJgm22PvjCbGcDpvfgRtZ7 | `overlap/funds.csv`, `overlap/holdings.csv` (AMC portfolios as of 31 Oct 2026) |
| Forensic Red-Flag Screener: Zetwerk | https://claude.ai/artifact/CkxA1Qu8s9CuumDxtiy1Zs | `forensic/forensic_inputs.csv` (restated FY2024–26, with prospectus pages) |

The dashboards are private until the owner shares them.

## Features

| Dashboard | Filters | Reset | CSV downloads |
|---|---|---|---|
| IPO | Issue type (mostly fresh / mostly OFS), listing month, issue size band | Reset filters | The IPOs in view (all columns, gains, fresh share, source links); summary stats for the current view and every issue type, month and size group |
| Overlap | Fund picker (any 2–5 funds; the allocation is split equally) | Reset to all five | Combined portfolio (every stock, with its weight in each fund); overlap matrix with summary figures; stocks held by 3+ chosen funds; all industries (not just the top 5) |
| Forensic | Year (all years / FY2024 / FY2025 / FY2026) | Reset to all years | Checks by year, score summary, and input figures with sources |

Every figure on a page is computed in the page from its data file, and is marked so the dashboard's Sources panel can show where it came from. Downloads follow the current filters and ask the viewer to confirm before saving.

## Page format

Each `index.html` is a page for the dashboard artifact type, not a standalone web page. Its scripts expect the dashboard runtime (`dash.calc`, `dash.draw`, `dash.params`, d3), and the data files are attached to the artifact as datasets named `ipos`, `funds`, `holdings` and `inputs`. Opened directly in a browser, a page shows its layout but no data.

## Checks done

- Every page calculation was re-run in Node with d3 on the same files and compared with the Excel workbooks and Python. Filtered views were cross-checked separately in Python.
- Each CSV export was parsed back to confirm its row and column counts and its totals; for example, look-through weights sum to 100%.
- None of these pages has been opened and checked in a browser yet.
