# Serves nginx_ingress_controller_requests counters. A series appears only after its first request.
# POST /hit?pod=a&status=502 adds one request; GET /metrics serves the text format.
import http.server, urllib.parse, threading
counts = {}
lock = threading.Lock()
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        key = (q['pod'][0], q['status'][0])
        with lock: counts[key] = counts.get(key, 0) + 1
        self.send_response(200); self.end_headers(); self.wfile.write(b'ok\n')
    def do_GET(self):
        lines = ['# TYPE nginx_ingress_controller_requests counter']
        with lock:
            for (pod, st), v in sorted(counts.items()):
                lines.append(f'nginx_ingress_controller_requests{{controller_pod="{pod}",status="{st}",exported_namespace="team-a",ingress="qwen"}} {v}')
        body = ('\n'.join(lines) + '\n').encode()
        self.send_response(200); self.send_header('Content-Type', 'text/plain; version=0.0.4'); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('0.0.0.0', 19100), H).serve_forever()
