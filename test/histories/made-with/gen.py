import random, json, datetime as D, sys
from collections import defaultdict
OUT='../'
C={ # code:(price $, class, weight, max units)
'D0120':(62,'P',9,1),'D0140':(98,'P',5,1),'D0150':(115,'P',4,1),'D0210':(165,'P',3,1),'D0220':(36,'P',5,1),
'D0230':(30,'P',4,4),'D0274':(82,'P',7,1),'D0330':(142,'P',3,1),'D1110':(118,'P',10,1),'D1120':(86,'P',5,1),
'D1206':(48,'P',5,1),'D1351':(64,'P',4,4),'D2330':(195,'B',4,1),'D2331':(242,'B',4,1),'D2391':(212,'B',6,1),
'D2392':(268,'B',6,1),'D2393':(325,'B',3,1),'D3310':(890,'B',2,1),'D3320':(1015,'B',2,1),'D3330':(1240,'B',3,1),
'D4341':(295,'B',5,4),'D4342':(218,'B',2,2),'D4910':(165,'B',5,1),'D7140':(215,'B',5,3),'D7210':(335,'B',3,2),
'D2740':(1450,'M',5,1),'D2750':(1385,'M',3,1),'D2950':(330,'M',4,1),'D5110':(1980,'M',1,1),'D5213':(2060,'M',1,1),
'D6010':(2310,'M',2,1),'D6240':(1360,'M',1,1)}
RARE={'D4249':(860,'B'),'D3348':(1420,'B'),'D7240':(515,'B'),'D2962':(1490,'M'),'D4260':(1320,'M'),'D5820':(690,'M'),
'D6058':(1610,'M'),'D7953':(720,'M'),'D9944':(640,'M'),'D2980':(290,'M'),'D7310':(410,'B'),'D3221':(225,'B')}
ALL={**{k:v for k,v in C.items()},**{k:(v[0],v[1],1,1) for k,v in RARE.items()}}
bpmul=lambda x,bp:(x*bp+5000)//10000
usd=lambda c:'$%d.%02d'%(c//100,c%100)
d=D.date.fromisoformat
NAMES=iter(['Harborline Dental Plan','Cedar Mesa Dental','Northfork Benefit Life','Pinegate Dental Trust','Summit Valley Dental','Ironbridge Insurance','Larkfield Dental Mutual','Quarry Hill Benefits','Bluewater Smile Plan','Oakhaven Life & Dental','Redstone Employees Dental','Meridian Crest Dental','Foxglove Health Dental','Tallgrass Dental Assurance','Granite Point Benefits','Silverlake Dental Network','Copperfield Dental','Windmere Group Dental','Eastgate Union Dental','Prairie Star Dental','Falcon Ridge Insurance','Juniper Dental Alliance','Stonecreek Benefits','Amberley Dental','Kestrel Dental Plan','Riverbend Assurance','Maplecourt Dental','Dunmore Life Dental','Thistledown Dental Plan'])
S=lambda p,b,m:{'P':p*100,'B':b*100,'M':m*100}
def P(n,sh,f=.70,k=8,**kw): return dict(n=n,share=sh,f=f,k=k,**kw)
# office: start, new count, wrong past, billed levels [(date,factor)], locations, payers, preferred odd kinds
O=[
dict(start='2025-04-01',q=(6,4,2),wrong=2,pay=[P(44,S(100,80,50),k=8)],odd=['low','share','ded','highbig']),
dict(start='2025-05-05',q=(7,5,2),wrong=3,pay=[P(50,S(100,80,50),k=8),P(44,S(90,70,40),f=.63,k=7,cents=1)],odd=['sharehigh','share','high','lowbig','ded']),
dict(start='2025-04-14',q=(6,4,2),wrong=3,bill=[('2026-01-02',1.08)],pay=[P(62,S(100,80,50),pct=7200,k=8),P(26,S(100,80,50),k=4)],odd=['oldbill','low','share','high']),
dict(start='2025-06-02',q=(8,5,3),wrong=5,locs=[1,1.12],pay=[P(46,S(100,80,50),k=6),P(54,S(100,90,60),pct=6750,k=7),P(44,S(100,80,50),f=.78,k=6,cap=2)],odd=['otherloc','low','high','overcap','share']),
dict(start='2025-05-01',q=(8,5,3),wrong=4,pay=[P(76,S(100,80,50),k=8,up=('2026-01-01',1.05)),P(40,S(80,80,50),k=6,f=.66)],odd=['oldprice','oldprice','oldprice','share','low']),
dict(start='2025-06-09',q=(8,5,5),wrong=3,pay=[P(48,S(100,80,50),k=7),P(34,S(100,80,50),k=5,chaos=1),P(44,S(100,60,50),k=7,f=.74,cents=1)],odd=['high','low','ded','share','lowbig']),
dict(start='2025-04-21',q=(8,5,2),wrong=4,pay=[P(62,S(100,80,50),k=8,need=['D4341','D1351','D7140','D0230'],mu=.55),P(46,S(100,75,50),f=.62,k=6,cents=1,need=['D4341','D7140','D0230'],mu=.55)],odd=['unit','unit','unit','high','share']),
dict(start='2025-05-12',q=(8,5,3),wrong=4,bill=[('2025-12-01',1.10)],pay=[P(66,S(100,80,50),k=8,f=.80,cap=3),P(50,S(100,80,60),k=7,f=.68)],odd=['overcap','low','high','share','ded']),
dict(start='2025-06-02',q=(10,7,3),wrong=7,pay=[P(60,S(100,80,50),k=8),P(52,S(80,60,40),k=7,f=.65),P(46,S(100,90,60),k=6,f=.76,cents=1),P(40,S(100,80,50),k=6,f=.60,major=['D3310','D3320','D3330','D4341','D4342','D4910','D7210'],need=['D4341','D3330'])],odd=['share','share','low','high','ded','lowbig','unit']),
dict(start='2025-04-07',q=(8,5,3),wrong=4,pay=[P(76,S(100,80,50),k=6,up=('2026-07-01',1.04)),P(66,S(100,70,50),k=6,f=.64,cents=1,up=('2026-01-01',1.06))],odd=['oldprice','oldprice','low','sharehigh','high']),
dict(start='2025-05-19',q=(8,5,2),wrong=4,bill=[('2026-02-02',1.06)],fresh=1.12,pay=[P(66,S(100,80,50),k=6,pct=8000),P(62,S(100,80,50),k=6,f=.69)],odd=['lowbig','low','high','ded','share']),
dict(start='2025-06-02',q=(10,7,3),wrong=6,bill=[('2026-01-05',1.07)],pay=[P(56,S(100,80,50),k=6,up=('2026-03-01',1.05)),P(50,S(80,80,50),k=6,pct=7000),P(46,S(100,80,50),k=5,f=.79,cap=2,cents=1),P(38,S(100,50,50),k=5,f=.61,need=['D7140'],mu=.5)],odd=['oldprice','oldbill','unit','high','lowbig','share','ded']),
]
class Bad(Exception): pass
def office(i,cfg,rnd,names):
    start=d(cfg['start']); end=start+D.timedelta(days=545); ns=end+D.timedelta(days=3)
    lv=[(D.date.min,1.0)]+[(d(a),b) for a,b in cfg.get('bill',[])]
    if 'fresh' in cfg: lv.append((ns,cfg['fresh']))
    locs=cfg.get('locs',[1])
    def bill(code,dt,loc): 
        f=[b for a,b in lv if a<=dt][-1]; return int(ALL[code][0]*f*loc+.5)*100
    def day(a,b):
        while 1:
            x=a+D.timedelta(days=rnd.randrange((b-a).days+1))
            if x.weekday()<5: return x
    pays=[]; rows=[]
    for p,name in zip(cfg['pay'],names):
        p=dict(p,name=name); core=list(p.get('need',[]))
        for cls,m in (('P',.45),('B',.35),('M',.2)):
            want=max(1,round(p['k']*m)); have=[c for c in core if C[c][1]==cls]
            pool=[c for c in C if C[c][1]==cls and c not in core and c!='D5110']
            while len(have)<want:
                c=rnd.choices(pool,[C[x][2] for x in pool])[0]; pool.remove(c); have.append(c); core.append(c)
        p['core']=core
        p['list']={}
        for c in ALL:
            v=ALL[c][0]*(p['f']+rnd.uniform(-.06,.06))
            p['list'][c]=round(v*100) if p.get('cents') else int(v+.5)*100
            if p.get('cents') : p['list'][c]=p['list'][c]//5*5
        p['caps']=rnd.sample([c for c in core if ALL[c][0]>60],p.get('cap',0))
        for j,c in enumerate(p['caps']): p['list'][c]=int(ALL[c][0]*(1.04 if j==0 and cfg.get('bill') else 1.18 if cfg.get('bill') else 1.05 if j==0 else 1.2)+.5)*100
        if 'up' in p:
            p['new']={c:(bpmul(v,round(p['up'][1]*10000))+(50 if not p.get('cents') else 0))//(100 if not p.get('cents') else 5)*(100 if not p.get('cents') else 5) for c,v in p['list'].items()}
        pays.append(p)
        base=5 if p['n']>=5.5*len(core) else 4; cnt={c:base for c in core}; extra=[c for c in C if c not in core and c!='D5110' and C[c][1]!='M']; rnd.shuffle(extra)
        left=p['n']-base*len(core)
        if left<0: raise Bad('n')
        if p['n']>45 and not p.get('chaos'):
            for c in extra[:2]:
                t=rnd.choice([1,2,3]); cnt[c]=t; left-=t
        for _ in range(left): cnt[rnd.choices(core,[C[c][2] for c in core])[0]]+=1
        for c,n in cnt.items():
            for z in range(n):
                a=start
                if c in core and z<4:
                    if 'up' in p: a=d(p['up'][0])
                    elif cfg.get('bill') and not('fresh' in cfg and z<2): a=lv[1][0]
                dt=day(a,end) if not('fresh' in cfg and c in core and z in(0,1)) else day(start,lv[1][0]-D.timedelta(days=1))
                rows.append([p,c,dt])
    def allow(p,c,dt,b,u):
        if 'pct' in p: return bpmul(b,p['pct'])
        L=p['new'] if 'up' in p and dt>=d(p['up'][0]) else p['list']
        return min(L[c]*u,b)
    def share(p,c): return p['share']['M' if c in p.get('major',[]) else ALL[c][1]]
    def line(p,c,dt,u=None,ded=None,loc=None):
        if u is None: u=rnd.randint(2,C[c][3]) if c in C and C[c][3]>1 and rnd.random()<p.get('mu',.4) else 1
        b=bill(c,dt,loc or rnd.choice(locs))*u
        a=allow(p,c,dt,b,u)
        if p.get('chaos'): a=round(b*rnd.uniform(.3,.98))
        if ded is None: ded=0
        cls=ALL[c][1]
        if ded==-1 or (ded==0 and cls!='P' and rnd.random()<.17): ded=rnd.choice([5000,5000,5000,2500,7500,10000,rnd.randrange(1200,4900)])
        ded=min(ded,a)
        paid=bpmul(a-ded,share(p,c))
        if p.get('chaos'): paid=round((a-ded)*rnd.uniform(.12,1))
        return dict(payer=p['name'],code=c,billed=b,units=u,deductible=ded,allowed=a,paid=paid,date=dt.isoformat())
    def step(p): return 5 if p.get('cents') or 'pct' in p else 100
    def mutate(p,l,kind):
        l=dict(l); c=l['code']; a=l['allowed']; sh=share(p,c); ded=l['deductible']; dt=d(l['date'])
        if kind in('low','high','lowbig','highbig'):
            if kind[-3:]=='big': x=a*rnd.uniform(.28,.5)
            else: x=max(300,min(a*.2,rnd.choice([rnd.uniform(300,900),rnd.uniform(900,2500),a*rnd.uniform(.06,.14)])))
            x=round(x/step(p))*step(p)
            n=a-x if kind[0]=='l' else a+x
            if n>l['billed']-100 or n<=ded+1000 or (kind[-3:]=='big' and a<5000): return None
            w='allowed %s, this insurer normally allows %s for it'%(usd(n),usd(a))
        elif kind=='overcap':
            if c not in p.get('caps',[]) or a!=l['billed']: return None
            n=p['list'][c]*l['units']
            if n-a<200: return None
            w='allowed %s is above the billed %s; this insurer never allows more than billed'%(usd(n),usd(a))
        elif kind=='oldprice':
            if 'up' not in p: return None
            n=min(p['list'][c]*l['units'],l['billed'])
            if a-n<200: return None
            w="allowed %s is the insurer's old price; since its increase it allows %s"%(usd(n),usd(a))
        elif kind=='oldbill':
            if 'pct' not in p or len(lv)<2: return None
            n=bpmul(int(ALL[c][0]*lv[-2][1]+.5)*100*l['units'],p['pct'])
            if a-n<200: return None
            w="allowed %s was worked out from the office's old fee; %s of the billed amount is %s"%(usd(n),'%g%%'%(p['pct']/100),usd(a))
        elif kind=='otherloc':
            if 'pct' not in p: return None
            o=bpmul(bill(c,dt,1)*l['units'],p['pct'])
            if o==a: return None
            n=o; w='allowed %s, but this insurer allows %g%% of what was billed, which is %s'%(usd(n),p['pct']/100,usd(a))
        elif kind=='unit':
            if l['units']<2: return None
            n=allow(p,c,dt,l['billed']//l['units'],1)*(l['units']-1)
            if n<=ded+500: return None
            w='%d units billed, only %d priced: %s allowed instead of %s'%(l['units'],l['units']-1,usd(n),usd(a))
        elif kind=='ded':
            if ded<1000: return None
            l['paid']=bpmul(a,sh); 
            l['_w']='%s deductible taken, but the payment %s was worked out as if there were none; it should be %s'%(usd(ded),usd(l['paid']),usd(bpmul(a-ded,sh))); return l
        elif kind in('share','sharehigh'):
            s=rnd.choice([x for x in {10000:[8000,9000,5000],9000:[8000,7000,5000],8000:[5000,7000,6000,10000],7500:[5000,6000],7000:[5000,8000],6000:[5000,8000,4000],5000:[4000,8000,3000],4000:[5000,3000,2500]}[sh] if kind=='share' or x>sh] or [sh])
            l['paid']=bpmul(a-ded,s)
            if abs(l['paid']-bpmul(a-ded,sh))<300: return None
            l['_w']='paid %s, which is %d%% after the deductible; this insurer pays %d%% for this work, %s'%(usd(l['paid']),s//100,sh//100,usd(bpmul(a-ded,sh))) if ded else 'paid %s, which is %d%%; this insurer pays %d%% for this work, %s'%(usd(l['paid']),s//100,sh//100,usd(bpmul(a,sh))); return l
        l['allowed']=n; l['paid']=bpmul(n-ded,sh); l['_w']=w; return l
    past=[]
    for p,c,dt in rows:
        l=line(p,c,dt); l['_p']=p; l['_ok']=True; past.append(l)
    def cur(p,l): return 'up' not in p or l['date']>=p['up'][0]
    reg=[p for p in pays if not p.get('chaos')]
    # rare codes for cannot-tell
    fN,oN,cN=cfg['q']; new=[]; wrong=cfg['wrong']
    rarep=[p for p in reg if 'pct' not in p]; rc=list(RARE); rnd.shuffle(rc)
    nch=0
    for p in pays:
        if p.get('chaos'):
            nch=3
            for c in rnd.sample(p['core'],3):
                l=line(p,c,day(ns,ns+D.timedelta(days=24))); l.update(expect='cannot-tell',why="this insurer's past payments follow no pattern, so nothing says what is normal"); new.append(l)
    modes=[0,1,0,2] if i%2 else [0,2,1,0]
    for j in range(cN-nch):
        c=rc.pop(); m=modes[j]; rp=[p for p in rarep if m==0 or 'up' not in p]
        if not rp: m=0; rp=rarep
        p=rnd.choice(rp); l=line(p,c,day(ns,ns+D.timedelta(days=24)))
        if m:
            q=line(p,c,day(start,end),ded=0); q['_p']=p; q['_ok']=True; past.append(q)
            if m==2:
                q2=mutate(p,line(p,c,day(start,end),ded=0),'low' if rnd.random()<.5 else 'high')
                if not q2: raise Bad('r')
                q2['_p']=p;q2['_ok']=False; past.append(q2); wrong-=1
            t=mutate(p,l,rnd.choice(['low','high']))
            if not t or t['allowed'] in [x['allowed'] for x in past if x['code']==c and x['_p'] is p]: raise Bad('r2')
            pr=[x['allowed']/x['billed'] for x in past if x['code']==c and x['_p'] is p]; me=t['allowed']/t['billed']
            if m==1 and abs(me/pr[0]-1)>.08: raise Bad('r3')
            if m==2 and (abs(pr[0]/pr[1]-1)<.04 or not min(pr)*1.005<me<max(pr)*.995): raise Bad('r4')
            l=t; l.pop('_w')
        l.update(expect='cannot-tell',why=['this insurer has never paid this procedure here, so its price is unknown','only one earlier payment for this procedure from this insurer, at a different price; one example is not a pattern','only two earlier payments for this procedure from this insurer, and they disagree'][m]); new.append(l)
    # wrong past
    used=set(); tries=0
    while wrong>0:
        tries+=1
        if tries>3000: raise Bad('w')
        k=rnd.randrange(len(past)); l=past[k]; p=l['_p']; key=(p['name'],l['code'])
        if p.get('chaos') or not l['_ok'] or l['code'] not in p['core'] or key in used: continue
        if sum(1 for x in past if x['_p'] is p and x['code']==l['code'] and cur(p,x))<6: continue
        t=mutate(p,l,rnd.choice(['low','high','lowbig','share','share','ded','unit']))
        if not t: continue
        t.pop('_w'); t['_ok']=False; past[k]=t; used.add(key); wrong-=1
    def judgeable(p,l):
        E=[x for x in past if x['_p'] is p and x['code']==l['code'] and x['_ok'] and cur(p,x)]
        ub=l['billed']//l['units']; lev=defaultdict(int)
        for x in E: lev[x['billed']//x['units']]+=1
        if len(E)<4: return False
        if l['units']>1 and sum(x['units']>1 for x in E)<2: return False
        if l['deductible'] and sum(1 for x in past if x['_p'] is p and x['_ok'] and x['deductible'] and x['paid'])<3: return False
        return lev[ub]>=3 or (l['code'] not in p['caps'] and sum(v>=2 for v in lev.values())>=2)
    def pick(ded=None,units=None,pp=None):
        p=pp or rnd.choices(reg,[x['n'] for x in reg])[0]; c=rnd.choice(p['core'])
        if ded and ALL[c][1]=='P': return None
        l=line(p,c,day(ns,ns+D.timedelta(days=24)),ded=-1 if ded else 0)
        if units and l['units']<2: return None
        if l['deductible'] and l['deductible']>l['allowed']*.8: return None
        return (p,l) if judgeable(p,l) else None
    seen=defaultdict(int)
    for kind in cfg['odd']:
        for _ in range(4000):
            r=pick(ded=kind=='ded',units=kind=='unit')
            if not r or seen[r[0]['name'],r[1]['code']]>=1: continue
            t=mutate(r[0],r[1],kind)
            if t: break
        else: raise Bad(kind)
        # must not look like any past line of the current list
        if kind not in('oldprice',) and any(x['_p'] is r[0] and x['code']==t['code'] and x['allowed']*t['units']==t['allowed']*x['units'] and x['deductible']==t['deductible']==0 and x['paid']*t['units']==t['paid']*x['units'] for x in past if kind not in('oldbill','otherloc')): raise Bad('dup')
        seen[r[0]['name'],r[1]['code']]+=1
        t.update(expect='odd',why=t.pop('_w')); new.append(t)
    fs=defaultdict(int); got=0
    # each regular insurer gets at least one fits; caps, units and deductibles are favoured
    order=reg+[None]*fN
    while got<fN:
        for _ in range(4000):
            r=pick(ded=got==1,units=got==2 and any(p.get('mu') for p in reg),pp=order[got] if got not in(1,2) else None)
            if r and got==3 and any(p['caps'] for p in reg) and r[1]['code'] not in r[0]['caps']:
                if order[3] and not order[3]['caps']: order[3]=None
                continue
            if r and fs[r[0]['name'],r[1]['code']]<1: break
        else: raise Bad('fit')
        p,l=r; fs[p['name'],l['code']]+=1; got+=1
        w='normal price %s for this insurer and its usual %d%%'%(usd(l['allowed']),share(p,l['code'])//100)
        if 'pct' in p: w='the usual %g%% of the billed amount is allowed, and the usual %d%% of it paid'%(p['pct']/100,share(p,l['code'])//100)
        elif l['allowed']==l['billed'] : w='allowed the full billed amount, as this insurer always does for this one, and paid its usual %d%%'%(share(p,l['code'])//100)
        elif 'up' in p: w="the insurer's current price since its increase, %s, and its usual %d%%"%(usd(l['allowed']),share(p,l['code'])//100)
        if l['units']>1: w+=', for %d units'%l['units']
        if l['deductible']: w+=' after the deductible'
        l.update(expect='fits',why=w); new.append(l)
    ab=[]
    for p in pays:
        if p.get('chaos'): ab.append(p['name']+': no pattern at all'); continue
        s=p['name']+': '+('allows %g%% of billed'%(p['pct']/100) if 'pct' in p else 'fixed price list')+', pays %d/%d/%d (preventive/basic/major)'%tuple(p['share'][x]//100 for x in'PBM')
        if 'up' in p: s+=', list raised about %g%% on %s'%(round((p['up'][1]-1)*100,1),p['up'][0])
        if p['caps']: s+=', list price above the office fee for '+' '.join(p['caps'])+' so allowed is capped at billed'
        if p.get('major'): s+=', root canals, gum treatment and surgical extractions count as major'
        ab.append(s)
    if len(locs)>1: ab.append('office bills two fee levels (two locations, 12% apart)')
    for a,b in lv[1:]: ab.append('office fees %d%% above the starting level from %s'%(round(b*100-100),a))
    bad=sum(not x['_ok'] for x in past); ab.append('%d wrong payments in the past'%bad)
    past.sort(key=lambda x:x['date']); rnd.shuffle(new); new.sort(key=lambda x:x['date'])
    for x in past: x.pop('_p')
    flags=[x.pop('_ok') for x in past]
    rules=dict(payers={p['name']:{k:v for k,v in p.items() if k in('list','new','up','pct','share','major','chaos','cents')} for p in pays},wrong=[k for k,f in enumerate(flags) if not f])
    return dict(about='; '.join(ab),past=past,new=new),rules
R={}
for i,cfg in enumerate(O,1):
    names=[next(NAMES) for _ in cfg['pay']]
    errs=defaultdict(int)
    for s in range(3000):
        try: o,r=office(i,cfg,random.Random(9177*i+s),names); break
        except Bad as e: errs[str(e)]+=1
    else: sys.exit(('fail',i,dict(errs)))
    R['office%02d'%i]=r
    with open(OUT+'office%02d.json'%i,'w') as f:
        f.write('{"about":'+json.dumps(o['about'])+',\n "past":[\n'+',\n'.join('  '+json.dumps(x) for x in o['past'])+'\n ],\n "new":[\n'+',\n'.join('  '+json.dumps(x) for x in o['new'])+'\n ]}\n')
json.dump(R,open('rules.json','w'))
