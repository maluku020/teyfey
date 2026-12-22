import subprocess,csv,io,time,pickle,os,sys
UA='Teyfey/1.0 (https://github.com/maluku020/teyfey)'
def q(s):
    for k in range(5):
        r=subprocess.run(['curl','-s','-m','70','-A',UA,'-H','Accept: text/csv','-w','\n%{http_code}','--data-urlencode','query@-','https://query.wikidata.org/sparql'],input=s,capture_output=True,text=True).stdout
        b,c=r.rsplit('\n',1)
        if c=="200" and 'java.' not in b[-6000:] and 'java.' not in b[:500]: 
            rows=list(csv.reader(io.StringIO(b)))
            if rows and all(len(x)==len(rows[0]) for x in rows): return rows[1:]
        print('retry',c,flush=True); time.sleep(12*(k+1))
    return None
id=lambda u:u.rsplit('/',1)[-1]
def main():
    F='pairs.pkl'; D=pickle.load(open(F,'rb')) if os.path.exists(F) else {}
    def run(key,body,n):
        if key in D: return
        t=time.time(); r=q('SELECT ?w ?a ?s WHERE { hint:Query hint:optimizer "None". %s ?w wikibase:sitelinks ?s . FILTER(?s>=%d) ?w wdt:P161|wdt:P725 ?a . }'%(body,n))
        if r is None: print('FAIL',key,flush=True); return
        D[key]=[(id(w),id(a),int(s)) for w,a,s in r if s]; pickle.dump(D,open(F,'wb'))
        print(key,len(r),len({x[0] for x in r}),round(time.time()-t,1),flush=True)
    for y in range(2026,1969,-1):
        run(('tv',y),'?w wdt:P580 ?d . FILTER(?d>="%d-01-01T00:00:00Z"^^xsd:dateTime && ?d<"%d-01-01T00:00:00Z"^^xsd:dateTime) hint:Prior hint:rangeSafe true .'%(y,y+1),6)
    for y in range(2026,1964,-1):
        for h,(m1,m2) in enumerate((('01','07'),('07','13'))):
            a='%d-%s-01'%(y,m1); b='%d-07-01'%y if h==0 else '%d-01-01'%(y+1)
            run((y,h),'?w wdt:P577 ?d . FILTER(?d>="%sT00:00:00Z"^^xsd:dateTime && ?d<"%sT00:00:00Z"^^xsd:dateTime) hint:Prior hint:rangeSafe true .'%(a,b),8)
    print('DONE')
if __name__=='__main__': main()
