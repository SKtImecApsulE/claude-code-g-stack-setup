import datetime as dt, subprocess, csv, io, os, json, time
start=dt.date(2026,5,1); end=dt.date(2026,12,7)
first={}  # isin -> row on first appearance
log=[]
d=start
while d<=end:
    if d.weekday()<5:
        ds=d.strftime("%Y%m%d"); u=f"https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_{ds}_F_0000.CSV"
        r=subprocess.run(["curl","-s","-m","40","-w","%{http_code}","-o","bhav/t.csv",u],capture_output=True,text=True)
        code=r.stdout
        if code=="200" and open("bhav/t.csv",errors="ignore").read(6)=="TradDt":
            rows=list(csv.DictReader(open("bhav/t.csv",encoding="utf-8",errors="ignore")))
            for x in rows:
                k=x["ISIN"]
                if k not in first: first[k]=dict(date=d.isoformat(),url=u,isin=k,sym=x["TckrSymb"],name=x["FinInstrmNm"],series=x["SctySrs"],open=x["OpnPric"],close=x["ClsPric"],prev=x["PrvsClsgPric"],code=x["FinInstrmId"])
            log.append((d.isoformat(),len(rows)))
        else: log.append((d.isoformat(),code))
    d+=dt.timedelta(days=1)
json.dump({"first":first,"log":log},open("bhav_first.json","w"))
print(log[:3],len(first))
