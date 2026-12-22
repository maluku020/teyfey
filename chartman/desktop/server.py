#!/usr/bin/env python3
"""CHARTMAN voor de PC.

Start een klein servertje op http://localhost:8787 dat:
  - de CHARTMAN-app (dezelfde bestanden als in de Android-app) laat zien in je browser,
  - de koersen ophaalt bij Yahoo / Binance / Forex Factory (een browser mag dat niet zelf),
  - de live-stream van Yahoo doorgeeft (live Amerikaanse aandelen).

Alleen Python 3 nodig, geen extra pakketten. Stoppen: dit venster sluiten (of Ctrl+C).
"""
import base64
import http.cookiejar
import json
import os
import socket
import ssl
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("CHARTMAN_PORT", "8787"))
HERE = os.path.dirname(os.path.abspath(__file__))
# in de zip staan de app-bestanden in "www"; in de repo in ../app/src/main/assets
WWW = os.path.join(HERE, "www")
if not os.path.isdir(WWW):
    WWW = os.path.normpath(os.path.join(HERE, "..", "app", "src", "main", "assets"))

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
# alleen deze sites mag de proxy ophalen (veiligheid)
ALLOWED = {
    "query1.finance.yahoo.com", "query2.finance.yahoo.com", "fc.yahoo.com",
    "data-api.binance.vision", "nfs.faireconomy.media", "raw.githubusercontent.com", "api.alternative.me",
}
# STAX-lijst op de Mac (alleen lezen, nooit schrijven); andere plek via CHARTMAN_STAX_FILE
STAX_FILE = os.environ.get("CHARTMAN_STAX_FILE") or os.path.expanduser("~/STAXMAN/uitvoer/chartman/stax_chartman.json")

def make_ssl():
    """Python van python.org op de Mac heeft soms geen certificaten (dan faalt elke https-verbinding
    met CERTIFICATE_VERIFY_FAILED). Dan de certificaten van macOS zelf gebruiken."""
    ctx = ssl.create_default_context()
    try:
        if not ctx.cert_store_stats().get("x509_ca"):
            for f in ("/etc/ssl/cert.pem", "/usr/local/etc/openssl/cert.pem", "/opt/homebrew/etc/openssl@3/cert.pem"):
                if os.path.exists(f):
                    ctx.load_verify_locations(cafile=f)
                    break
            else:
                import certifi  # als het er toevallig is
                ctx.load_verify_locations(cafile=certifi.where())
    except Exception:
        pass
    return ctx


SSL_CTX = make_ssl()
jar = http.cookiejar.CookieJar()  # Yahoo-cookie voor de "crumb" (bedrijfsdata, voor-/nabeurs)
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar), urllib.request.HTTPSHandler(context=SSL_CTX))

TYPES = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png",
         ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8"}


# ---------------------------------------------------------------- Yahoo live-stream (eigen mini-websocket)
class YahooStream:
    """Heel kleine websocket-client (alleen standaard-Python) voor wss://streamer.finance.yahoo.com."""
    HOST = "streamer.finance.yahoo.com"

    def __init__(self, symbols):
        self.symbols = symbols
        self.sock = None
        self.lock = threading.Lock()

    def connect(self):
        raw = socket.create_connection((self.HOST, 443), timeout=20)
        self.sock = SSL_CTX.wrap_socket(raw, server_hostname=self.HOST)
        key = base64.b64encode(os.urandom(16)).decode()
        req = ("GET /?version=2 HTTP/1.1\r\n"
               f"Host: {self.HOST}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
               f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n"
               "Origin: https://finance.yahoo.com\r\n"
               f"User-Agent: {UA}\r\n\r\n")
        self.sock.sendall(req.encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(1024)
            if not chunk:
                raise ConnectionError("geen antwoord")
            head += chunk
        if b" 101" not in head.split(b"\r\n", 1)[0]:
            raise ConnectionError(head.split(b"\r\n", 1)[0].decode(errors="replace"))
        self.buf = head.split(b"\r\n\r\n", 1)[1]
        self.sock.settimeout(60)
        self.subscribe()

    def subscribe(self):
        self.send_text(json.dumps({"subscribe": self.symbols}))

    def send_frame(self, opcode, payload):
        mask = os.urandom(4)
        n = len(payload)
        if n < 126:
            hdr = struct.pack("!BB", 0x80 | opcode, 0x80 | n)
        elif n < 65536:
            hdr = struct.pack("!BBH", 0x80 | opcode, 0x80 | 126, n)
        else:
            hdr = struct.pack("!BBQ", 0x80 | opcode, 0x80 | 127, n)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        with self.lock:
            self.sock.sendall(hdr + mask + masked)

    def send_text(self, text):
        self.send_frame(0x1, text.encode())

    def _read(self, n):
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("verbinding dicht")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def messages(self):
        parts = b""
        while True:
            b1, b2 = self._read(2)
            fin, opcode, n = b1 & 0x80, b1 & 0x0F, b2 & 0x7F
            if n == 126:
                n = struct.unpack("!H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack("!Q", self._read(8))[0]
            if b2 & 0x80:
                mask = self._read(4)
                data = bytes(b ^ mask[i % 4] for i, b in enumerate(self._read(n)))
            else:
                data = self._read(n)
            if opcode == 0x9:
                self.send_frame(0xA, data)
                continue
            if opcode == 0x8:
                return
            if opcode in (0x1, 0x2, 0x0):
                parts += data
                if fin:
                    yield parts.decode(errors="replace")
                    parts = b""

    def close(self):
        try:
            self.sock.close()
        except Exception:
            pass


# ---------------------------------------------------------------- webserver
class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # rustig venster
        pass

    def send_body(self, code, body, ctype="text/plain; charset=utf-8", extra=None):
        if isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        # alleen verzoeken van CHARTMAN zelf (beschermt tegen andere websites die via "DNS-rebinding" binnen willen)
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost", "[::1]"):
            return self.send_body(403, "niet toegestaan")
        u = urllib.parse.urlparse(self.path)
        if u.path == "/proxy":
            return self.proxy(urllib.parse.parse_qs(u.query).get("url", [""])[0])
        if u.path == "/ystream":
            syms = [s for s in urllib.parse.parse_qs(u.query).get("symbols", [""])[0].split(",") if s]
            return self.ystream(syms)
        if u.path == "/staxfile":
            try:
                with open(STAX_FILE, "rb") as f:
                    return self.send_body(200, f.read(), "application/json; charset=utf-8")
            except OSError:
                return self.send_body(404, "geen STAX-bestand op " + STAX_FILE)
        if u.path in ("/pc-bridge.js", "/pc.css"):
            f = os.path.join(HERE, u.path.lstrip("/"))
            return self.send_body(200, open(f, "rb").read(), TYPES[os.path.splitext(f)[1]])
        path = u.path.lstrip("/") or "index.html"
        full = os.path.normpath(os.path.join(WWW, path))
        if not (full == WWW or full.startswith(WWW + os.sep)) or not os.path.isfile(full):
            return self.send_body(404, "niet gevonden")
        data = open(full, "rb").read()
        if path == "index.html":
            # de "Native"-brug van de telefoon vervangen door de PC-versie
            data = data.replace(b'<script src="lwc.js"></script>',
                                b'<link rel="stylesheet" href="/pc.css"><script src="/pc-bridge.js"></script>\n<script src="lwc.js"></script>')
        self.send_body(200, data, TYPES.get(os.path.splitext(full)[1], "application/octet-stream"))

    def proxy(self, url):
        host = urllib.parse.urlparse(url).hostname or ""
        if host not in ALLOWED:
            return self.send_body(403, "niet toegestaan: " + host)
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json,text/plain,*/*"})
        try:
            with opener.open(req, timeout=20) as r:
                return self.send_body(r.status, r.read(), r.headers.get("Content-Type", "text/plain"))
        except urllib.error.HTTPError as e:
            return self.send_body(e.code, e.read() or str(e).encode())
        except Exception as e:  # netwerkfout
            return self.send_body(502, str(e))

    def ystream(self, symbols):
        # Server-Sent Events: elke Yahoo-tick gaat als "data: <base64>" naar de browser
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        ys = YahooStream(symbols)
        stop = threading.Event()
        lock = threading.Lock()  # twee draadjes schrijven naar de browser: nooit tegelijk

        def send(b):
            with lock:
                self.wfile.write(b)
                self.wfile.flush()
        try:
            ys.connect()

            def heartbeat():
                while not stop.wait(15):
                    try:
                        ys.subscribe()
                        send(b": ping\n\n")
                    except Exception:
                        stop.set()
                        ys.close()
                        return
            threading.Thread(target=heartbeat, daemon=True).start()
            for text in ys.messages():
                try:
                    msg = json.loads(text).get("message", "")
                except Exception:
                    msg = ""
                if msg:
                    send(f"data: {msg}\n\n".encode())
        except Exception:
            pass
        finally:
            stop.set()
            ys.close()


def main():
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        print(f"Poort {PORT} is al in gebruik. Staat CHARTMAN al open? Ga naar http://localhost:{PORT}")
        webbrowser.open(f"http://localhost:{PORT}")
        time.sleep(5)
        return
    srv.daemon_threads = True
    print("=" * 52)
    print("  CHARTMAN draait op:  http://localhost:%d" % PORT)
    print("  Laat dit venster open. Sluiten = CHARTMAN stopt.")
    print("=" * 52)
    if "--no-browser" not in sys.argv:
        threading.Timer(1.0, lambda: webbrowser.open(f"http://localhost:{PORT}")).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
