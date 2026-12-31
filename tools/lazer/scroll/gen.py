import random,sys
N=int(sys.argv[1]); out=sys.argv[2]
def num(v): 
    s=repr(float(v)); return s[:-2] if s.endswith('.0') else s
for k in range(N):
    r=random.Random(7654321+k)
    kind=['plain','sv','stops','fast','weird','bpm','unsorted','same'][k%8]
    ver=r.choice([14]*8+[128,3])
    length=r.choice([5000,20000,60000,180000])
    pts=[]
    t=r.choice([0,0,37,500,-300,-1234.5,123.456,2000])
    npt=r.randint(1,40)
    def red(t):
        bl=60000/r.choice([60,90,120,150,175,180,180,200,222.22,300]) if kind!='weird' or r.random()<.5 else r.choice([1,5.9,6,0,-50,-100,59999,60000,60001,1e9,3e9,0.001,'NaN',400,-1e-9])
        if kind in('fast','stops','bpm') and r.random()<.25: bl=r.choice([6,6.5,10,20,30000,60000,1000,100000])
        if isinstance(bl,float) and r.random()<.3: bl=float(format(bl,'.12f'))
        m=r.choice(['4','4','4','3','1','7','0','5','04'])
        if kind=='weird' and r.random()<.1: m=r.choice(['-1','16','x'])
        e=r.choice(['0','0','0','1','8','8','9'])
        return (t,bl,m,'1',e)
    def green(t):
        sv=r.uniform(.3,3)
        if kind=='stops' : sv=r.choice([.01,.01,.005,.001,1,2,.1])
        if kind=='fast': sv=r.choice([10,12,100,9.99,.01,1,5,r.uniform(1,10)])
        bl=-100/sv
        if r.random()<.3: bl=float(format(bl,'.12f'))
        if kind=='weird': bl=r.choice([bl,100,0,'NaN','-0',-1e-10,-10000,-9999.99,-10000.01,-10,-9.9,-1e10,500,-1000])
        return (t,bl,r.choice(['4','4','0','3']),'0',r.choice(['0','1','8']))
    if r.random()<.2: pts.append(green(t-r.choice([1,500,5000])))
    pts.append(red(t))
    for i in range(npt):
        x=r.random()
        if x<.1 or kind=='same' and x<.5: pass
        elif kind=='stops' and x<.6: t+=r.choice([1,2,5])
        else: t+=r.uniform(0,2*length/npt)*r.choice([1,1,1,.05])
        if ver!=128 or r.random()<.7: t=round(t)
        pts.append(red(t) if r.random()<(.5 if kind in('bpm','same') else .15) else green(t))
    if r.random()<.15: pts.append((length*1.2,)+red(0)[1:]); pts.append(green(length*1.3))
    if kind=='unsorted': r.shuffle(pts)
    if k%97==5: pts=[p for p in pts if p[3]=='0']
    if k%97==6: pts=[]
    notes=[]
    nn=r.randint(1,60)
    if k%101==7: nn=0
    lo=r.choice([0,0,500,-700])
    for i in range(nn):
        a=round(r.uniform(lo,length*r.choice([1,.8])))
        x=r.randrange(7)*512//7+36
        if r.random()<.35: 
            e=a+r.choice([r.randint(1,4000),r.randint(1,200),0,-30])
            notes.append((a,f'{x},192,{a},128,0,{e}:0:0:0:0:'))
        else: notes.append((a,f'{x},192,{a},1,0,0:0:0:0:'))
    if r.random()<.85: notes.sort(key=lambda q:q[0])
    sm=r.choice(['1.4','1','0.4','3.6','1.7','2.32'])
    L=[f'osu file format v{ver}','','[General]','AudioFilename: a.mp3','Mode: 3','','[Metadata]','Title:r','Artist:r','Creator:r',f'Version:{k} {kind}','','[Difficulty]','HPDrainRate:8','CircleSize:7','OverallDifficulty:8','ApproachRate:5',f'SliderMultiplier:{sm}','SliderTickRate:1','','[TimingPoints]']
    for p in pts:
        b=p[1] if isinstance(p[1],str) else num(p[1])
        L.append(f'{num(p[0])},{b},{p[2]},1,0,70,{p[3]},{p[4]}')
    L+=['','[HitObjects]']+[n[1] for n in notes]
    open(f'{out}/r{k:05d}.osu','w',newline='').write('\r\n'.join(L)+'\r\n')
