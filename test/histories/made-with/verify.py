import json,glob,os
from fractions import Fraction as F
from collections import Counter,defaultdict
R=json.load(open('rules.json')); C0=set('D0120 D0140 D0150 D0210 D0220 D0230 D0274 D0330 D1110 D1120 D1206 D1351'.split())
M0=set('D2740 D2750 D2950 D5110 D5213 D6010 D6240 D2962 D4260 D5820 D6058 D7953 D9944 D2980'.split())
hu=lambda x:int(x+F(1,2)); T=Counter(); kinds=Counter(); err=[]
K=['payer','code','billed','units','deductible','allowed','paid','date']
def exp(r,l):
    p=r['payers'][l['payer']]
    if 'pct' in p: a=hu(F(l['billed']*p['pct'],10000))
    else:
        L=p['new'] if 'up' in p and l['date']>=p['up'][0] else p['list']; a=min(L[l['code']]*l['units'],l['billed'])
    c=l['code']; s=p['share']['M' if c in p.get('major',[]) or c in M0 else 'P' if c in C0 else 'B']
    return a,hu(F((l['allowed']-l['deductible'])*s,10000)),s
for f in sorted(glob.glob('../*.json')):
    n=os.path.basename(f)[:-5]; o=json.load(open(f)); r=R[n]; past=o['past']; E=lambda m,l=None:err.append((n,m,l))
    chaos={k for k,v in r['payers'].items() if v.get('chaos')}
    if not 40<=len(past)<=200: E('past count')
    if not 12<=len(o['new'])<=20: E('new count')
    if not 1<=len(r['payers'])<=4: E('payers')
    if not .02<=len(r['wrong'])/len(past)<=.05: E('wrong rate %.3f'%(len(r['wrong'])/len(past)))
    for i,l in enumerate(past+o['new']):
        if list(l)[:8]!=K or any(type(l[k])is not int for k in K[2:7]): E('fields',l)
        if not(0<=l['paid']<=l['allowed'] and 0<=l['deductible']<=l['allowed'] and l['units']>=1): E('sane',l)
        if l['allowed']>l['billed'] and 'above the billed' not in l.get('why',''): E('over billed',l)
    for i,l in enumerate(past):
        if l['payer'] in chaos: continue
        a,p,_=exp(r,l); ok=a==l['allowed'] and p==l['paid']
        if ok==(i in r['wrong']): E('past flag',l)
        if not ok and max(abs(a-l['allowed']),abs(p-l['paid']))<100: E('past wrong small',l)
    last=max(l['date'] for l in past)
    for l in o['new']:
        T[l['expect']]+=1; h=[(i,x) for i,x in enumerate(past) if x['payer']==l['payer'] and x['code']==l['code']]
        if l['date']<=last: E('date',l)
        if l['expect']=='cannot-tell':
            if len(h)>2 and l['payer'] not in chaos: E('ct seen',l)
            if l['payer'] not in chaos and 'pct' in r['payers'][l['payer']]: E('ct pct',l)
            continue
        if l['payer'] in chaos: E('chaos',l)
        a,p,s=exp(r,l); da=abs(a-l['allowed']); dp=abs(p-l['paid'])
        if l['expect']=='fits' and (da or dp): E('fits',l)
        if l['expect']=='odd':
            if max(da,dp)<100: E('odd',l)
        # data-only check, no hidden rules: what do past lines say?
        up=r['payers'][l['payer']].get('up'); cur=[x for i,x in h if not up or x['date']>=up[0]]
        same=[x for x in cur if x['billed']*l['units']==l['billed']*x['units']]
        def match(x,byratio):
            aa=F(x['allowed'],x['billed'])*l['billed'] if byratio else F(x['allowed'],x['units'])*l['units']
            if abs(aa-l['allowed'])>1: return False
            b=x['allowed']-x['deductible']
            return b>0 and abs(F(x['paid'],b)-F(l['paid'],l['allowed']-l['deductible']))<F(1,100)
        if len(same)>=3: m=sum(match(x,0) for x in same); t=len(same)
        else:
            m=max(sum(match(x,z) for x in cur) for z in(0,1)); t=len(cur)
            if len({F(x['billed'],x['units']) for x in cur})<2: E('levels',l)
        if len(cur)<4: E('thin',l)
        if l['expect']=='fits' and m<max(3,.6*t): E('data fits %d/%d'%(m,t),l)
        if l['expect']=='odd' and m>0: E('data odd %d/%d'%(m,t),l)
    e=Counter(l['expect'] for l in o['new']); print(n,len(past),len(r['wrong']),dict(e),'units>1',sum(l['units']>1 for l in o['new']),'ded',sum(l['deductible']>0 for l in o['new']))
print(dict(T)); print(len(err)); [print(x) for x in err[:40]]
