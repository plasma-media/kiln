"""Host endpoints for the debug-only Android data smoke."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Event, Lock
from time import sleep

started = Event()
disconnected = Event()
rows = 0
lock = Lock()


class FixtureHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        global rows
        if self.path == "/slow":
            self.send_response(200)
            self.send_header("Content-Length", str(1024 * 1024))
            self.end_headers()
            try:
                for _ in range(1024):
                    self.wfile.write(b"x" * 1024)
                    self.wfile.flush()
                    started.set()
                    sleep(0.02)
            except (BrokenPipeError, ConnectionResetError):
                disconnected.set()
            return

        if self.path == "/row":
            with lock:
                rows += 1
                body = f"row-{rows}".encode()
        elif self.path == "/started":
            body = b"started" if started.wait(8) else b"timed out"
        elif self.path == "/disconnected":
            body = b"disconnected" if disconnected.wait(8) else b"timed out"
        else:
            self.send_error(404)
            return

        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler)
    print(server.server_port, flush=True)
    server.serve_forever()
