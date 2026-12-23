"""Pretend IPTV provider for the Android test (port 8099)."""
import json, time, base64, sys, os
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
VID=sys.argv[1]; U='http://10.0.2.2:8099'
b=lambda s: base64.b64encode(s.encode()).decode()
class H(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(s,*a): print(s.path.split('?')[0], parse_qs(urlparse(s.path).query).get('action'), flush=True)
    def out(s,x,c=200):
        x=x if isinstance(x,bytes) else json.dumps(x).encode(); s.send_response(c); s.send_header('Content-Length',str(len(x))); s.end_headers(); s.wfile.write(x)
    def do_GET(s):
        u=urlparse(s.path); a=parse_qs(u.query).get('action',[None])[0]; n=int(time.time())
        if u.path=='/player_api.php':
            if a is None: return s.out({'user_info':{'auth':1,'status':'Active','exp_date':str(n+5*86400),'max_connections':'1','active_cons':'0'},'server_info':{'timezone':'Europe/Amsterdam'}})
            if a.endswith('_categories'): return s.out([{'category_id':str(i),'category_name':c} for i,c in enumerate(['NL | Een','NL | Twee','AR | Drie'])])
            if a=='get_live_streams': return s.out([{'num':28700+i,'name':f'NL | Zender {i}','stream_id':i+1,'stream_icon':f'{U}/kapot.png','category_id':str(i%3),'tv_archive':i%2,'tv_archive_duration':'7'} for i in range(300)])
            if a=='get_vod_streams': return s.out([{'name':['NL | Fast X (2023)','EN - Riddick (2013)','Film %d'%i][min(i,2)],'stream_id':1000+i,'rating':'10.0','added':str(n-i),'category_id':str(i%3),'container_extension':'mkv'} for i in range(20000)])
            if a=='get_series': return s.out([{'series_id':i,'name':f'Serie {i}','category_id':str(i%3),'releaseDate':'12/05/2020'} for i in range(500)])
            if a=='get_vod_info': return s.out({'info':{'plot':'Een film','cast':'Iemand','releasedate':'2020-01-01'}})
            if a=='get_series_info': return s.out({'info':{'plot':'x'},'episodes':{str(k):[{'id':str(5000+k*10+i),'episode_num':i+1,'title':f'Deel {i+1}','container_extension':'mkv'} for i in range(4)] for k in (1,2)}})
            if a=='get_simple_data_table': return s.out({'epg_listings':[{'title':b(f'Gemist {i}'),'description':b('x'),'start_timestamp':str(n-i*3600),'stop_timestamp':str(n-i*3600+3000)} for i in range(1,60)]})
            return s.out([])
        if u.path=='/xmltv.php':
            f=lambda t: time.strftime('%Y%m%d%H%M%S +0000',time.gmtime(t)); t0=n//3600*3600-3600
            x='<?xml version="1.0"?><tv>'+''.join(f'<channel id="c{i}"><display-name>Zender {i}</display-name></channel>' for i in range(300))
            x+=''.join(f'<programme start="{f(t0+h*3600)}" stop="{f(t0+h*3600+3600)}" channel="c{i}"><title>Show {h} &amp; co</title></programme>' for i in range(300) for h in range(38))+'</tv>'
            return s.out(x.encode())
        if u.path.split('/')[1] in ('live','movie','series','timeshift'):
            if u.path.endswith('/7.ts'): return s.out(b'weg',404)
            vid='/tmp/stil.mkv' if u.path.endswith('/3.ts') else VID
            z=os.path.getsize(vid); r=s.headers.get('Range'); o=int(r.split('=')[1].split('-')[0]) if r else 0
            if o>=z: return s.out(b'',416)
            s.send_response(206 if r else 200); s.send_header('Content-Length',str(z-o)); s.send_header('Accept-Ranges','bytes')
            if r: s.send_header('Content-Range',f'bytes {o}-{z-1}/{z}')
            s.end_headers()
            try:
                with open(vid,'rb') as fh:
                    fh.seek(o)
                    while (d:=fh.read(65536)): s.wfile.write(d)
            except OSError: pass
            return
        s.out(b'?',404)
ThreadingHTTPServer(('127.0.0.1',8099),H).serve_forever()
