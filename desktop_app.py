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

        class DesktopBridge:
            def __init__(self, base_url: str) -> None:
                self.base_url = base_url
                self.palette_win = None

            def open_floating_palette(self) -> dict:
                try:
                    if self.palette_win is not None:
                        try:
                            self.palette_win.restore()
                            return {"ok": True, "reused": True}
                        except Exception:
                            self.palette_win = None
                    win = webview.create_window(
                        "NWN2 DM Palette",
                        url=f"{self.base_url}/palette.html",
                        width=365,
                        height=680,
                        min_size=(310, 440),
                        on_top=True,
                        background_color="#0d0c11",
                    )
                    def _on_closed():
                        self.palette_win = None
                    try:
                        win.events.closed += _on_closed
                    except Exception:
                        pass
                    self.palette_win = win
                    return {"ok": True, "onTop": True}
                except Exception as exc:
                    return {"ok": False, "error": str(exc)}

        bridge = DesktopBridge(url)
        webview.create_window(
            "NWN2 EE DM Forge",
            url=url,
            width=1420,
            height=900,
            min_size=(1024, 680),
            background_color="#0d0c11",
            js_api=bridge,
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
