import json,os
exec(open("verified.py").read())
L=json.load(open("new_listings.json")); keep=[x for x in L if (x["pros"] or x["rhp"])][:40]
rows=[]
for x in keep:
    s=x["sym"]; m=json.load(open(f"ptxt/{s}.json")) if os.path.exists(f"ptxt/{s}.json") else {}
    r=dict(company=x["docname"].replace("​","").strip(), sym=s, isin=x["isin"], listing_date=x["date"],
           open=float(x["open"]), close=float(x["close"]), bhav_url=x["url"])
    if s in V:
        p,fr,of,pg,note=V[s]
        r.update(price=p, fresh_cr=round(fr/10,2), ofs_cr=round(of/10,2), doc_pdf=m.get("pdf"), doc_pages=f"PDF p.1 (cover: fresh/OFS); p.{pg} (offer price)", note=note)
    else:
        url = m.get("pdf") or x["rhp"] or x["pros"]
        r.update(price=None, fresh_cr=None, ofs_cr=None, size_cr=None, doc_pdf=url,
                 doc_pages=None, note="Only the RHP (price band, no final price) is on SEBI; final Prospectus NOT FOUND on SEBI" if not x["pros"] else "Prospectus could not be downloaded from SEBI")
    rows.append(r)
json.dump(rows,open("ipo_rows.json","w"),indent=1)
ex=[{"name":"HGS (India) Limited","url":"https://www.sebi.gov.in/filings/public-issues/nov-2026/hgs-india-limited-prospectus_102572.html"},
    {"name":"LIQVD Digital India Limited","url":None},{"name":"Amtech Esters Limited","url":None},
    {"name":"Monomark Engineering (India) Limited","url":"https://www.sebi.gov.in/filings/public-issues/dec-2026/monomark-engineering-india-limited-prospectus_80149.html"},
    {"name":"Swara Baby Products Limited","url":"https://www.sebi.gov.in/filings/public-issues/dec-2026/swara-baby-products-limited-prospectus_91083.html"}]
S=json.load(open("sebi_12.json"))
for e in ex:
    if not e["url"]:
        e["url"]=next(x["url"] for x in S if e["name"].split()[0].lower() in x["title"].lower())
    e["reason"]="SEBI Prospectus in window but no BSE trade on/before 7 Dec 2026 in the BSE bhavcopies (NSE-only listing or listing after cut-off); NSE could not be checked"
json.dump(ex,open("excluded.json","w"),indent=1)
print(sum(1 for r in rows if r.get("price")),"with price of",len(rows))
