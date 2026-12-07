import json, numpy as np, matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt, networkx as nx
H=json.load(open("holdings.json")); C=list("ABCDE")
S={"A":"SBI Large Cap","B":"Nippon Large Cap","C":"PPFAS Flexi Cap","D":"Nippon Growth Mid Cap","E":"SBI Small Cap"}
W={}
for c in C:
    t=sum(x["pct"] for x in H[c]["holdings"]); W[c]={}
    for x in H[c]["holdings"]: W[c][x["isin"]]=W[c].get(x["isin"],0)+x["pct"]/t
O=np.array([[sum(min(W[a].get(i,0),W[b][i]) for i in W[b]) for b in C] for a in C])
print(np.round(O,3)); a=np.full(5,.2); print("Neff",1/(a@O@a))
OUT="/home/user/claude-code-g-stack-setup/finance-projects/2-mf-overlap"
plt.rcParams.update({"font.family":"DejaVu Sans","font.size":10})
fig,ax=plt.subplots(figsize=(8.4,6.4),dpi=200)
im=ax.imshow(O,cmap="YlOrBr",vmin=0,vmax=1)
lab=[f"{c}: {S[c]}" for c in C]
ax.set_xticks(range(5),lab,rotation=30,ha="right"); ax.set_yticks(range(5),lab)
for i in range(5):
    for j in range(5): ax.text(j,i,f"{O[i,j]*100:.0f}%",ha="center",va="center",color="white" if O[i,j]>.6 else "#222",fontsize=11,fontweight="bold" if i!=j else "normal")
ax.set_title("Pairwise portfolio overlap (ISIN-matched)\nEquity holdings as of 31 Oct 2026; official AMC disclosures",fontsize=11)
fig.colorbar(im,ax=ax,fraction=.046,format=lambda v,_:f"{v*100:.0f}%")
fig.text(.01,.01,"Educational only. Overlap = sum of min(weight A, weight B). Not a recommendation.",fontsize=7,color="#666")
fig.tight_layout(); fig.savefig(f"{OUT}/overlap_heatmap.png"); plt.close(fig)
# network
G=nx.Graph(); G.add_nodes_from(C)
for i in range(5):
    for j in range(i+1,5):
        if O[i,j]>=.20: G.add_edge(C[i],C[j],w=O[i,j])
pos={"A":(-1,0.5),"B":(1,0.5),"C":(0,1.4),"D":(-0.7,-0.8),"E":(0.9,-0.8)}
fig,ax=plt.subplots(figsize=(7,6),dpi=200)
for u,v,d in G.edges(data=True):
    ax.plot(*zip(pos[u],pos[v]),color="#E0A800",lw=d["w"]*22,alpha=.85,zorder=1,solid_capstyle="round")
    mx,my=(pos[u][0]+pos[v][0])/2,(pos[u][1]+pos[v][1])/2
    ax.text(mx,my,f"{d['w']*100:.0f}%",ha="center",va="center",fontsize=11,fontweight="bold",bbox=dict(boxstyle="round,pad=.2",fc="white",ec="none"),zorder=3)
for n,(x,y) in pos.items():
    ax.scatter([x],[y],s=2600,color="#3F51B5",zorder=2); ax.text(x,y,n,color="white",ha="center",va="center",fontsize=16,fontweight="bold",zorder=4)
    ax.text(x,y+(0.30 if n=="C" else -0.27),S[n],ha="center",va=("bottom" if n=="C" else "top"),fontsize=10,zorder=4)
ax.set_xlim(-1.8,1.8); ax.set_ylim(-1.4,2.1); ax.axis("off")
ax.set_title("Overlap map: edge thickness = overlap (edges below 20% hidden)\nAs of 31 Oct 2026; official AMC disclosures",fontsize=11)
fig.text(.01,.01,"Educational only. Not a recommendation to buy, sell, switch or keep any fund.",fontsize=7,color="#666")
fig.tight_layout(); fig.savefig(f"{OUT}/overlap_map.png"); plt.close(fig)
