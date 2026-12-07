# Mutual Fund Overlap Checker

*Educational project only. It describes overlap only and does not recommend buying, selling, switching or keeping any fund.*

**Question.** How much does a 5-fund list really diversify?

## Inputs

The prompt's `[FUND]` brackets were left blank. These funds mirror the guide's worked example (two large-cap, one flexi-cap, one mid-cap, one small-cap), with 20% in each:

| Code | Scheme | AMC file (official) |
|---|---|---|
| A | SBI Large Cap Fund | SBI MF all-schemes monthly portfolio, 31 Oct 2026 (sheet `SBLUECHIP`) |
| B | Nippon India Large Cap Fund | Nippon India MF monthly portfolio, 31 Oct 2026 (sheet `EA`) |
| C | Parag Parikh Flexi Cap Fund | PPFAS monthly portfolio, 31 Oct 2026 (`PPFCF` file) |
| D | Nippon India Growth Mid Cap Fund | Nippon India MF monthly portfolio, 31 Oct 2026 (sheet `GF`) |
| E | SBI Small Cap Fund | SBI MF all-schemes monthly portfolio, 31 Oct 2026 (sheet `SSCF`) |

- **Same as-of date:** all five portfolios are as of 31 Oct 2026, the latest month on all three AMC sites on 7 Dec 2026.
- **Sources:** the full URLs are on the `Sources` sheet.
- **Changing funds or weights:** edit the allocations on the `Inputs` sheet to change the weights. To change funds, edit `scripts/parse.py`.

## Method

1. **Holdings.** Take equity holdings only: listed Indian equity (ISIN type 01) plus foreign equity. Exclude REITs, debt, T-bills, CP/CDs, TREPS, MF units, cash and derivatives. Rescale each fund to 100% of its equity. Stocks are matched **by ISIN**.
2. **Pairwise overlap.** Overlap = Σ min(wA, wB) over common stocks, computed as `SUMPRODUCT((a<b)*a+(a>=b)*b)`.
3. **Effective number of funds.** N_eff = 1 / Σ aᵢ aⱼ Oᵢⱼ, built on a 5×5 helper grid.
4. **Look-through.** Each stock's weight = Σ allocation × stock weight. The sheet shows the top 15 stocks and top 5 industries.

All figures are live formulas. The overlap matrix and N_eff were cross-checked against an independent Python calculation and match exactly.

## Result

| | A | B | C | D | E |
|---|---|---|---|---|---|
| A SBI Large Cap | 100% | **52%** | 31% | 14% | 0% |
| B Nippon Large Cap | | 100% | **39%** | 19% | 1% |
| C PPFAS Flexi Cap | | | 100% | 3% | 1% |
| D Nippon Growth Mid Cap | | | | 100% | 4% |

- **Average pairwise overlap:** 16.4%.
- **N_eff = 3.02.** The five funds diversify, in holdings terms, roughly like three independent ones.
- **Shared holdings:** 20 stocks are held by 3 or more funds, led by HDFC Bank, ICICI Bank, Kotak, Infosys and Axis.
- **Banks** make up 19% of the look-through portfolio.

## Files

- `MF_Overlap_Checker.xlsx`, with sheets Summary, Inputs, Holdings, Wide, Overlap_Matrix, Common_Stocks, Look_Through and Sources
- `overlap_heatmap.png`: the 5×5 heatmap
- `overlap_map.png`: the network map, with edge thickness showing overlap and edges below 20% hidden

## Limits

- This is a one-month snapshot.
- Overlap of holdings is not correlation of returns.
- PPFAS's ~1.3% of NAV in hedged (arbitrage) positions is kept as disclosed.

## Interview prep

- **Why ISIN?** Names differ across AMC files.
- **What does overlap miss?** Sector and style co-movement.
- **Is 3.0 "bad"?** Not by itself. Suitability depends on goals, which this study doesn't judge.
