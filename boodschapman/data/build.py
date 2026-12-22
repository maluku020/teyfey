#!/usr/bin/env python3
"""BOODSCHAPMAN – dagelijkse prijzen + acties.

Draait elke ochtend op GitHub (workflow boodschapdata.yml):
1. haalt de open prijsdata van Checkjebon (github.com/supermarkt/checkjebon), inclusief de
   geschiedenis van de laatste ~90 dagen (die zit gewoon in hun git-geschiedenis);
2. maakt het schoon (geen e-bikes, geen dubbele producten);
3. zoekt ACTIES: een product dat nu duidelijk goedkoper is dan normaal
   (normaal = de mediaan van de prijs in de afgelopen dagen);
4. schrijft prices.json (zelfde vorm als Checkjebon + "w" = normale prijs bij een actie)
   en meta.json in de map die je opgeeft.

Alleen open data, geen supermarktsites. Alleen standaard-Python 3.

Gebruik:  python3 build.py <pad-naar-checkjebon-clone> <uitvoermap>
"""
import json, os, statistics, subprocess, sys, datetime, hashlib, re

DAYS = 90            # zoveel dagen terugkijken
MIN_DAYS = 10        # pas een "normale prijs" als we het product minstens zo vaak zagen
DEAL_PCT = 0.08      # minstens 8% goedkoper dan normaal …
DEAL_EUR = 0.10      # … en minstens 10 cent
MAX_PRICE = 150      # duurder dan dit is geen boodschap (e-bikes bij Lidl)
MIN_PRICE = 0.10     # goedkoper dan dit is een foutje (statiegeld-regels, "€0,01")
MAX_DROP = 0.70      # meer dan 70% korting = vrijwel altijd een fout in de data, geen actie
NONFOOD = re.compile(r'-\d{5,}\s*$')   # Lidl-webshop (kleding, gereedschap): "Heren werkbroek-0479376"
JUNK = re.compile(r'^\s*[\(\[]|emballage|heffing|statiegeld|kraskaart', re.I)


def keep(p):
    pr = p.get('p')
    n = p.get('n') or ''
    return (isinstance(pr, (int, float)) and MIN_PRICE <= pr <= MAX_PRICE and n.strip()
            and not NONFOOD.search(n) and not JUNK.search(n))
FILE = 'data/supermarkets.json'


def git(repo, *args):
    return subprocess.run(['git', '-C', repo] + list(args), check=True, capture_output=True).stdout


def daily_commits(repo):
    """Per dag de laatste versie van het prijzenbestand: [(datum, sha)], oud → nieuw."""
    since = (datetime.date.today() - datetime.timedelta(days=DAYS)).isoformat()
    out = git(repo, 'log', '--since=' + since, '--format=%H %cI', '--', FILE).decode().split('\n')
    per_day = {}
    for line in out:
        if not line.strip():
            continue
        sha, when = line.split(' ', 1)
        day = when[:10]
        per_day.setdefault(day, sha)          # git log is nieuw → oud: de eerste per dag is de laatste van die dag
    return sorted(per_day.items())


def load_version(repo, sha):
    return json.loads(git(repo, 'show', sha + ':' + FILE))


def chain_hash(ch):
    return hashlib.md5(json.dumps([(p.get('n'), p.get('p')) for p in ch.get('d', [])]).encode()).hexdigest()


def freshness(repo, latest):
    """Per keten: sinds wanneer zijn de prijzen hetzelfde? (Checkjebon zet soms elke dag hetzelfde
    bestand terug terwijl een winkel al maanden niet meer is bijgewerkt.) We kijken per week terug,
    tot ± 2 jaar. Geeft {keten: 'JJJJ-MM-DD' (dag waarop deze prijzen begonnen) of 'voor JJJJ-MM-DD'}."""
    now = {ch['n']: chain_hash(ch) for ch in latest}
    log = [l.split() for l in git(repo, 'log', '--format=%H %cs', '--', FILE).decode().split('\n') if l.strip()]
    since = {}
    newest_same = {n: log[0][1] for n in now}       # oudste dag waarop de inhoud nog gelijk was
    last_day = log[0][1]
    for sha, day in log[::7][:110]:
        try:
            data = load_version(repo, sha)
        except Exception:
            continue
        present = {ch['n']: chain_hash(ch) for ch in data}
        for n in now:
            if n in since:
                continue
            if present.get(n) == now[n]:
                newest_same[n] = day
            else:
                since[n] = newest_same[n]
        last_day = day
        if len(since) == len(now):
            break
    for n in now:
        if n not in since:
            since[n] = 'voor ' + last_day
    return since


def key(chain, p):
    return chain + '|' + (p.get('l') or p.get('n', ''))


def main(repo, outdir):
    commits = daily_commits(repo)
    if not commits:
        # geen geschiedenis in het venster: dan alleen de nieuwste versie
        sha = git(repo, 'log', '-1', '--format=%H', '--', FILE).decode().strip()
        when = git(repo, 'log', '-1', '--format=%cI', '--', FILE).decode().strip()
        commits = [(when[:10], sha)]
    print('versies:', len(commits), commits[0][0], '→', commits[-1][0])

    # prijsgeschiedenis per product
    hist = {}
    for day, sha in commits[:-1]:
        try:
            data = load_version(repo, sha)
        except Exception as e:  # kapotte versie overslaan
            print('overslaan', day, e)
            continue
        for ch in data:
            for p in ch.get('d', []):
                if keep(p):
                    hist.setdefault(key(ch['n'], p), []).append(p['p'])

    latest_day, latest_sha = commits[-1]
    data = load_version(repo, latest_sha)
    deals = 0
    counts = {}
    out = []
    for ch in data:
        seen = {}
        items = []
        for p in ch.get('d', []):
            if not keep(p):
                continue
            pr = p['p']
            # dubbel (zelfde naam + maat): de goedkoopste houden
            dk = (p['n'].strip().lower(), str(p.get('s', '')).strip().lower())
            if dk in seen:
                if pr < items[seen[dk]]['p']:
                    items[seen[dk]] = dict(p)
                continue
            seen[dk] = len(items)
            q = {'n': p['n'], 'l': p.get('l', ''), 'p': round(pr, 2), 's': p.get('s', '')}
            h = hist.get(key(ch['n'], p), [])
            if len(h) >= MIN_DAYS:
                normal = statistics.median(h)
                if pr <= normal * (1 - DEAL_PCT) and normal - pr >= DEAL_EUR and pr >= normal * (1 - MAX_DROP):
                    q['w'] = round(normal, 2)           # normale prijs: nu is het een actie
                    q['lo'] = 1 if pr <= min(h) else 0  # 1 = laagste prijs van de afgelopen periode
                    deals += 1
            items.append(q)
        counts[ch['n']] = len(items)
        out.append({'n': ch['n'], 'c': ch.get('c', ch['n']), 'u': ch.get('u', ''), 'i': ch.get('i', ''), 'd': items})

    os.makedirs(outdir, exist_ok=True)
    with open(os.path.join(outdir, 'prices.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    src_when = git(repo, 'log', '-1', '--format=%cI', latest_sha).decode().strip()
    fresh = freshness(repo, data)
    meta = {
        'built': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'source': 'Checkjebon open data (github.com/supermarkt/checkjebon)',
        'source_date': src_when,
        'history_days': len(commits),
        'history_from': commits[0][0],
        'deals': deals,
        'counts': counts,
        'fresh': fresh,          # per keten: sinds wanneer de prijzen niet meer veranderd zijn
    }
    with open(os.path.join(outdir, 'meta.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print(json.dumps(meta, ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
