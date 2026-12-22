# labels for works and actors -> labels.pkl
import pickle,time,subprocess
from get import q,id
from collections import defaultdict
D=pickle.load(open('pairs.pkl','rb')); P=pickle.load(open('labels.pkl','rb')) if __import__('os').path.exists('labels.pkl') else {'w':{},'a':{}}
S={}; act=defaultdict(set)
for v in D.values():
    for w,a,s in v:
        if a[0]=='Q': S[w]=s; act[a].add(w)
pop={a:sum(S[w] for w in ws) for a,ws in act.items() if len(ws)>=2 or sum(S[w] for w in ws)>=25}
ws=[w for w in sorted({w for a in pop for w in act[a]}) if w not in P['w']]; as_=[a for a in sorted(pop) if a not in P['a']]
print(len(ws),len(as_),flush=True)
def batches(l,n):
    for i in range(0,len(l),n): yield l[i:i+n]
for n,b in enumerate(batches(ws,1500)):
    r=q('SELECT ?w (MIN(?y) AS ?yr) (GROUP_CONCAT(DISTINCT ?t;separator="|") AS ?ts) WHERE { VALUES ?w {%s} OPTIONAL { ?w wdt:P577|wdt:P580 ?d . BIND(YEAR(?d) AS ?y) } { ?w rdfs:label ?t . FILTER(LANG(?t) IN ("en","mul","nl","de","fr","es","tr","it")) } UNION { ?w wdt:P1476 ?t } } GROUP BY ?w'%' '.join('wd:'+x for x in b))
    for w,y,t in r or []: P['w'][id(w)]=(y,t)
    if n%5==0: pickle.dump(P,open('labels.pkl','wb')); print('w',n,len(P['w']),flush=True)
for n,b in enumerate(batches(as_,4000)):
    r=q('SELECT ?w (SAMPLE(?e) AS ?en) (SAMPLE(?m) AS ?mu) WHERE { VALUES ?w {%s} OPTIONAL { ?w rdfs:label ?e . FILTER(LANG(?e)="en") } OPTIONAL { ?w rdfs:label ?m . FILTER(LANG(?m)="mul") } } GROUP BY ?w'%' '.join('wd:'+x for x in b))
    for w,e,m in r or []: P['a'][id(w)]=e or m
    print('a',n,len(P['a']),flush=True)
pickle.dump(P,open('labels.pkl','wb')); print('LDONE')
