import re,sys
for s in sys.argv[1:]:
    P=open(f"ptxt/{s}.txt",errors="ignore").read().split("\f")
    t=re.sub(r"[ \t]+"," ",P[0]); U=t.upper(); a=[U.find(k) for k in ("DETAILS OF THE OFFER","DETAILS OF OFFER","DETAILS OF THE ISSUE","TYPE")]; a=min([x for x in a if x>=0] or [0])
    print("#####",s); print("\n".join(l[:75] for l in t[a:a+1300].splitlines()[:16]))
    pr={}
    for i,tt in enumerate(P,1):
        tt=re.sub(r"\s+"," ",tt)
        for m in re.finditer(r"(?:Offer|Issue|Cut-off) Price[^₹]{0,40}₹ ?([\d,]+(?:\.\d+)?)",tt,re.I): pr.setdefault(m.group(1),[]).append(i)
    print("PRICE:",{k:v[:4] for k,v in sorted(pr.items(),key=lambda kv:-len(kv[1]))[:5]})
