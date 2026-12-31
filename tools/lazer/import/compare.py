import json,re
idx=json.load(open('cases/index.json'))
for c in idx:
    t=open(f"runs/{c['id']}.txt").read()
    m=[json.loads(x) for x in re.findall(r'files=(\[.*\])',t)]
    want=[n[len(c['root']):] for n in c['appNames']]
    notes=re.findall(r'NOTES (.*?) (\[\[.*\]\])',t)
    e=c['editNotes']; k=lambda n:(n[1],n[0])
    ok=any(sorted([[int(a),int(b),None if d is None else int(d)] for a,b,d in json.loads(x)],key=k)==sorted(e,key=k) for _,x in notes)
    print(c['id'],'names equal:',[sorted(a)==sorted(want) for a in m],'edited notes equal:',ok, 'app audio/bg:',[(d['audio'],d['bg'],d['readOnly'],d['error']) for d in c['appDiffs']][:2])
