"""Makes actors.bin and works.bin (see data/ActorData.kt) from pairs.pkl and labels.pkl.
Steps: python3 get.py ; python3 labels.py ; python3 build.py <output folder> [<output folder> …]
Data: Wikidata (CC0)."""
import gzip, pickle, re, sys, unicodedata
from collections import defaultdict

def norm(s):
    out = []
    for ch in unicodedata.normalize('NFKD', s).lower():
        if '\u0300' <= ch <= '\u036f' or ch in "'’.": continue
        if ch == 'ı': out.append('i')
        elif ch.isalnum(): out.append(ch)
        elif out and out[-1] != ' ': out.append(' ')
    return ''.join(out).strip()

def b36(n):
    s = ''
    while True:
        n, r = divmod(n, 36); s = '0123456789abcdefghijklmnopqrstuvwxyz'[r] + s
        if n == 0: return s

D = pickle.load(open('pairs.pkl', 'rb')); P = pickle.load(open('labels.pkl', 'rb'))
S = {}; act = defaultdict(set)
for v in D.values():
    for w, a, s in v:
        if a[0] == 'Q' and P['w'].get(w, ('', ''))[1]: S[w] = s; act[a].add(w)
flat = lambda t: re.sub(r'\s+', ' ', t).strip()
people = []
for a, ws in act.items():
    name = flat(P['a'].get(a) or ''); pop = sum(S[w] for w in ws)
    if len(norm(name)) >= 3 and (len(ws) >= 2 or pop >= 25): people.append((pop, name, ws))
people.sort(key=lambda p: (-p[0], p[1]))
used = sorted({w for p in people for w in p[2]}, key=lambda w: (-S[w], w))   # best known first
num = {w: i for i, w in enumerate(used)}
A = []; seen = set()
for pop, name, ws in people:
    k = norm(name)
    if k in seen: continue                                    # same name: keep the best known one
    seen.add(k); last = 0; ids = []
    for i in sorted(num[w] for w in ws): ids.append(b36(i - last)); last = i
    A.append(f'{k}\t{name}\t{",".join(ids)}')
W = []
for w in used:
    y, ts = P['w'][w]; keep = {}
    for t in ts.split('|'):
        t = flat(t)
        if norm(t): keep.setdefault(norm(t), t)
    W.append(f'{y}\t{"|".join(keep.values())}')
for out in sys.argv[1:]:
    for f, lines in (('actors.bin', A), ('works.bin', W)):
        data = gzip.compress('\n'.join(lines).encode(), 9, mtime=0); open(f'{out}/{f}', 'wb').write(data)
        print(out, f, len(lines), len(data) // 1024, 'KB')
