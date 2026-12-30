"""Serve compiled console files directly, keeping synthetic APIs on loopback."""
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlsplit

def intercepted_requests(origin):
    # Only loopback static assets bypass the Python routing round trip.
    # Keep every API and non-fixture request under the existing route handler.
    return re.compile(r'^(?!'+re.escape(origin)+r'/(?!api/))')

def serve(root, html, api=None):
    assets = {'/': ('text/html',html.encode())}
    for folder in ('views','styles'):
        for f in (root/folder).iterdir():
            if f.suffix in ('.js','.css') and f.is_file():
                mime = 'text/javascript' if f.suffix=='.js' else 'text/css'
                assets['/'+folder+'/'+f.name]=(mime,f.read_bytes())

    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        disable_nagle_algorithm = True
        def log_message(self,*args):
            pass
        def do_GET(self):
            path=urlsplit(self.path).path
            status=200
            guide=path=='/views/hakimipara-ai.md'
            if path in assets:
                mime,data=assets[path]
            elif guide:
                mime,data='text/markdown',(root/path[1:]).read_bytes()
            elif path.startswith('/api/') and hasattr(self.server, 'synthetic_api'):
                import json
                mime='application/json'
                data=json.dumps(self.server.synthetic_api(self.command,path)).encode()
            elif api and path.startswith('/api/'):
                status,data=api(path)
                mime='application/json'
            else:
                return self.send_error(404)
            self.send_response(status)
            if guide:
                self.send_header('Content-Disposition','attachment; filename="HakimiPara-AI.md"')
            if path=='/':
                self.send_header('Content-Security-Policy',"default-src 'self' data: blob: 'unsafe-inline'; connect-src 'self'; form-action 'none'")
            self.send_header('Content-Type',mime+'; charset=utf-8')
            if hasattr(self.server,'synthetic_api'):
                self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        def do_POST(self):
            self.rfile.read(int(self.headers.get('Content-Length',0)))
            if urlsplit(self.path).path.startswith('/api/'):
                return self.do_GET()
            self.send_error(405)

    class Server(ThreadingHTTPServer):
        request_queue_size=64
    server=Server(('127.0.0.1',0),Handler)
    Thread(target=server.serve_forever,daemon=True).start()
    return server,'http://127.0.0.1:'+str(server.server_port)
