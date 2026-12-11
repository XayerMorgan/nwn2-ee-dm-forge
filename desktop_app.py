"""
NWN2 EE DM Forge — Native Windows Desktop Launcher (PyWebView + Local HTTP Server).

Starts the local ForgeHandler on an available localhost port and opens it inside
a native Windows WebView2 desktop window (with automatic browser fallback if
PyWebView is unavailable).
"""

from __future__ import annotations

import socket
import threading
import webbrowser
from http.server import ThreadingHTTPServer

from server import ForgeHandler


def find_free_port(preferred: int = 8765) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def main() -> None:
    port = find_free_port(8765)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), ForgeHandler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    url = f"http://127.0.0.1:{port}"

    try:
        import webview

        webview.create_window(
            "NWN2 EE DM Forge",
            url=url,
            width=1420,
            height=900,
            min_size=(1024, 680),
            background_color="#0d0c11",
        )
        webview.start()
    except Exception:
        webbrowser.open(url)
        try:
            t.join()
        except KeyboardInterrupt:
            pass
    finally:
        httpd.shutdown()
        httpd.server_close()


if __name__ == "__main__":
    main()
