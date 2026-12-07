# IPO Listing Reality Checker

*Educational project only. Uses official data only. No grey market premium (GMP) data. No apply/avoid or buy/sell view on any IPO.*

**Question.** Does official demand data (subscription) explain listing-day returns?

**Cut-off date.** 7 December 2026, fixed.

## Data

| Field | Official source |
|---|---|
| IPO universe | SEBI → Filings → Public Issues → Prospectus / Red Herring Documents. An issuer counts as mainboard if it filed with SEBI; SME documents go to the exchanges. |
| Listing date, listing-day open and close | BSE daily equity bhavcopy (`BhavCopy_BSE_CM_0_0_0_YYYYMMDD_F_0000.CSV`). The listing date is the first day the new ISIN trades with a previous close of 0. |
| Issue price, fresh issue, OFS | Final Prospectus PDF filed with SEBI: the cover gives fresh/OFS, and the stated Offer Price page is cited per row |
| QIB / NII / Retail / Total subscription | **NOT FOUND.** These are only published on NSE/BSE bid-detail pages, which refused automated access from the build environment. |

Every row in `Raw_Data` cites its prospectus PDF, page, bhavcopy URL and access date (7 Dec 2026).

## Sample

The 40 most recent mainboard IPOs that first traded on BSE between 17 Sep and 3 Dec 2026. Excluded:
- **NSE-only listings in the window:** HGS (India), LIQVD Digital, Amtech Esters. NSE could not be reached, so they couldn't be priced.
- **Prospectus filed but not listed by the cut-off:** Monomark, Swara Baby.

All five are listed on the `Sources` sheet.

## Workbook (`IPO_Listing_Reality_Checker.xlsx`)

| Sheet | What it does |
|---|---|
| Summary | 200-word summary plus key numbers as live formulas |
| Raw_Data | 40 rows of prices, sizes and subscription. Missing values are written NOT FOUND, never estimated. |
| Calculations | Listing gain on close and on open; QIB bucket; **leave-one-out** bucket median (array formula `MEDIAN(IF(bucket=this AND row<>this row …))`); HIT if within ±5pp; Spearman via average-rank helper columns |
| Bucket_Summary | Count, median gain, % positive and hit rate per bucket (<10x, 10–50x, 50–100x, >100x); counts add up to 40. Native Excel charts (a) scatter with log x-axis, (b) median by bucket, (c) hit vs miss. |
| Verification | Three IPOs re-checked by hand (FOODLINK, ZETWERK, RENTOMOJO) |
| Sources | Every source used, the method notes and the exclusions |

**The formulas were tested.** On a scratch copy filled with dummy subscription values (never shipped), every leave-one-out median, bucket statistic and Spearman ρ matched an independent Python calculation (scipy).

## Result (as of 7 Dec 2026)

- **Final issue price:** 33 of 40 IPOs have an official one. The other 7 have only an RHP on SEBI, which gives a price band but no final price.
- **Listing-day gain:** the median was **12.2% on close** and **7.5% on open**. 26 of 33 (79%) closed above the issue price. The range ran from −18% (Acevector) to +85% (Adroit Industries).
- **Buckets, Spearman, hit rate and charts (a)–(c):** these show *NO DATA* until official final-day subscription figures are typed into `Raw_Data!K:N`. Everything recalculates and the charts fill in automatically.

## Limits

- 40 IPOs from one three-month market phase is a small sample.
- Prices are from BSE only.
- NSE-only IPOs are excluded.
- Subscription data still has to be entered by hand from nseindia.com / bseindia.com. Use final-day category figures, not day-1 figures.

## Interview prep

- **Why leave-one-out?** Otherwise an IPO helps calculate its own bucket median and partly predicts itself.
- **Why Spearman?** Subscription is extremely skewed, and ranks aren't dominated by a few 100x+ issues.
- **Why median?** One very large listing gain drags the mean away from what a typical IPO did.

## Reproduce

Run these from `scripts/`:
1. `bhav.py`: BSE bhavcopies → first-trade rows
2. `sebi_pw.cjs 12 8` and `sebi_pw.cjs 11 10`: SEBI lists
3. `pros3.py`: download the prospectuses and extract text
4. `blk.py SYMBOL`: read the cover; verified values go in `verified.py`
5. `assemble.py`
6. `build_ipo.py`
7. Recalculate in LibreOffice, then run `charts_ipo.py`
