import openpyxl,re,json
FUNDS=[("A","SBI Large Cap Fund","sbi.xlsx","SBLUECHIP","https://www.sbimf.com/docs/default-source/scheme-portfolios/all-schemes-monthly-portfolio---as-on-31st-october-2026.xlsx?sfvrsn=95fe7a7e_2","SBI Mutual Fund"),
 ("B","Nippon India Large Cap Fund","nimf.xlsx","EA","https://mf.nipponindiaim.com/InvestorServices/FactsheetsDocuments/NIMF-MONTHLY-PORTFOLIO-31-Oct-26.xls","Nippon India Mutual Fund"),
 ("C","Parag Parikh Flexi Cap Fund","ppfcf.xlsx","PPFCF","https://amc.ppfas.com/downloads/portfolio-disclosure/2026/PPFCF_PPFAS_Monthly_Portfolio_Report_October_31_2026.xlsx?09112026","PPFAS Mutual Fund"),
 ("D","Nippon India Growth Mid Cap Fund","nimf.xlsx","GF","https://mf.nipponindiaim.com/InvestorServices/FactsheetsDocuments/NIMF-MONTHLY-PORTFOLIO-31-Oct-26.xls","Nippon India Mutual Fund"),
 ("E","SBI Small Cap Fund","sbi.xlsx","SSCF","https://www.sbimf.com/docs/default-source/scheme-portfolios/all-schemes-monthly-portfolio---as-on-31st-october-2026.xlsx?sfvrsn=95fe7a7e_2","SBI Mutual Fund")]
ISIN=re.compile(r"^[A-Z]{2}[A-Z0-9]{9}\d$")
out={}
for code,name,f,sh,url,amc in FUNDS:
    ws=openpyxl.load_workbook(f,read_only=True,data_only=True)[sh]
    rows=[list(r) for r in ws.iter_rows(values_only=True)]
    asof=None; hdr=None
    for i,r in enumerate(rows):
        for c in r:
            if isinstance(c,str) and re.search(r"(as on|as at)",c,re.I) and not asof: asof=c
            if hasattr(c,"year") and not asof: asof=c.date().isoformat()
        if hdr is None and any(isinstance(c,str) and c.strip().upper()=="ISIN" for c in r): hdr=i
    H=[str(c or "").lower() for c in rows[hdr]]
    ci=next(j for j,h in enumerate(H) if h.strip()=="isin"); 
    pi=next(j for j,h in enumerate(H) if "%" in h and ("aum" in h or "net" in h or "nav" in h))
    ii=next((j for j,h in enumerate(H) if "industry" in h),ci+1)
    ni=next(j for j,h in enumerate(H) if "name" in h or "instrument" in h)
    sec=None; eq=[]
    for r in rows[hdr+1:]:
        txt=" ".join(str(c) for c in r if isinstance(c,str)).lower()
        isin=str(r[ci] or "").strip()
        if not ISIN.match(isin):
            if re.search(r"equity|foreign securities|overseas",txt) and not re.search(r"total|debt",txt): sec="eq"
            if re.search(r"debt instruments|money market|treps|mutual fund units|reverse repo|cash and|net current|derivative|futures|margin",txt): sec=None
            continue
        if sec!="eq": continue
        if isin.startswith("IN") and isin[2]=="E" and isin[7:9]!="01" : continue  # non-equity Indian ISIN
        if isin.startswith("INF"): continue
        w=r[pi]; 
        if not isinstance(w,(int,float)): continue
        eq.append(dict(name=str(r[ni]).strip(),isin=isin,industry=str(r[ii] or "").strip(),pct=float(w)))
    # PPFAS uses fractions; SBI/Nippon use percent
    tot=sum(x["pct"] for x in eq)
    if tot<=1.5:
        for x in eq: x["pct"]*=100
        tot*=100
    out[code]=dict(name=name,amc=amc,url=url,sheet=sh,asof=str(asof),equity_pct_of_nav=tot,holdings=eq)
    print(code,name,"asof",asof,"n",len(eq),"equity % NAV",round(tot,2))
json.dump(out,open("holdings.json","w"),indent=1)
