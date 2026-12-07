import json,re,subprocess,os,sys,time
L=json.load(open("new_listings.json"))
keep=[x for x in L if (x["pros"] or x["rhp"])][:40]
meta={}
def get(url,dst=None,tm=300):
    for a in range(4):
        args=["curl","-s","-f","-m",str(tm),"--retry","2",url]+(["-o",dst] if dst else [])
        r=subprocess.run(args,capture_output=True,text=True)
        if r.returncode==0: return r.stdout if not dst else True
        time.sleep(5*(a+1))
    return None
W=int(sys.argv[1]);N=int(sys.argv[2])
for k,x in enumerate(keep):
    if k%N!=W: continue
    s=x["sym"]; url=x["pros"] or x["rhp"]; kind="Prospectus" if x["pros"] else "RHP"
    if os.path.exists(f"ptxt/{s}.txt") and os.path.getsize(f"ptxt/{s}.txt")>1000: continue
    h=get(url,tm=60)
    m=re.search(r"file=(https://www\.sebi\.gov\.in/sebi_data/attachdocs/[^'\"]+\.pdf)",h or "")
    if not m: print(s,"NO PDF",file=sys.stderr); continue
    pdf=m.group(1)
    if not get(pdf,f'p{W}.pdf'): print(s,"DL FAIL",file=sys.stderr); continue
    subprocess.run(["pdftotext","-f","1","-l","60","-layout",f'p{W}.pdf',f"ptxt/{s}.txt"])
    meta[s]={"page":url,"pdf":pdf,"kind":kind}; os.remove(f'p{W}.pdf')
    json.dump(meta[s],open(f"ptxt/{s}.json","w")); print(s,kind,"ok",file=sys.stderr)
