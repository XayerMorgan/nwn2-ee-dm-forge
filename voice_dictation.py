"""
Native 100% Local Offline Push-to-Talk Voice Dictation for Windows.

Uses Windows' built-in System.Speech.Recognition.SpeechRecognitionEngine
(zero external dependencies, zero cloud APIs, works inside PyWebView / Edge
WebView2 EXE and any desktop browser without browser mic-permission prompts).
"""

from __future__ import annotations

import base64
import os
import subprocess
import sys
import threading
import time
from typing import Any, Dict, List, Optional

_PS_VOICE_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
try {
    $cs = @'
using System;
using System.Speech.Recognition;

public static class ForgeVoiceRunner {
    private static DateTime _lastLevel = DateTime.MinValue;

    public static void Run() {
        using (var rec = new SpeechRecognitionEngine()) {
            rec.LoadGrammar(new DictationGrammar());
            rec.EndSilenceTimeout = TimeSpan.FromMilliseconds(750);
            rec.EndSilenceTimeoutAmbiguous = TimeSpan.FromMilliseconds(950);
            rec.BabbleTimeout = TimeSpan.FromMilliseconds(1500);
            rec.SetInputToDefaultAudioDevice();

            rec.SpeechHypothesized += (s, e) => {
                if (e.Result != null && !string.IsNullOrWhiteSpace(e.Result.Text)) {
                    Console.WriteLine("PARTIAL:" + e.Result.Text.Replace("\r", " ").Replace("\n", " "));
                    Console.Out.Flush();
                }
            };
            rec.SpeechRecognized += (s, e) => {
                if (e.Result != null && !string.IsNullOrWhiteSpace(e.Result.Text)) {
                    Console.WriteLine("FINAL:" + e.Result.Text.Replace("\r", " ").Replace("\n", " "));
                    Console.Out.Flush();
                }
            };
            rec.AudioLevelUpdated += (s, e) => {
                var now = DateTime.UtcNow;
                if ((now - _lastLevel).TotalMilliseconds >= 160) {
                    _lastLevel = now;
                    Console.WriteLine("LEVEL:" + e.AudioLevel);
                    Console.Out.Flush();
                }
            };
            rec.RecognizeCompleted += (s, e) => {
                if (e.Error != null) {
                    Console.WriteLine("ERROR:" + e.Error.Message.Replace("\r", " ").Replace("\n", " "));
                    Console.Out.Flush();
                }
            };

            rec.RecognizeAsync(RecognizeMode.Multiple);
            Console.WriteLine("READY:" + rec.RecognizerInfo.Description);
            Console.Out.Flush();

            string line;
            while ((line = Console.ReadLine()) != null) {
                if (line.Trim().Equals("STOP", StringComparison.OrdinalIgnoreCase)) {
                    break;
                }
            }
            try { rec.RecognizeAsyncCancel(); } catch {}
        }
    }
}
'@
    Add-Type -TypeDefinition $cs -ReferencedAssemblies 'System.Speech' -Language CSharp
    [ForgeVoiceRunner]::Run()
} catch {
    [Console]::WriteLine('ERROR:' + ($_.Exception.Message -replace '[\r\n]+', ' '))
    [Console]::Out.Flush()
    exit 1
}
"""


class VoiceDictationManager:
    """Thread-safe controller for a single local Windows speech dictation session."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._proc: Optional[subprocess.Popen] = None
        self._reader: Optional[threading.Thread] = None
        self._active: bool = False
        self._ready: bool = False
        self._engine: str = ""
        self._error: str = ""
        self._finals: List[str] = []
        self._partial: str = ""
        self._level: int = 0
        self._ready_event = threading.Event()

    def _read_loop(self, proc: subprocess.Popen) -> None:
        assert proc.stdout is not None
        try:
            for raw_line in proc.stdout:
                line = raw_line.strip()
                if not line:
                    continue
                with self._lock:
                    if proc is not self._proc:
                        break
                    if line.startswith("READY:"):
                        self._engine = line[6:].strip()
                        self._ready = True
                        self._ready_event.set()
                    elif line.startswith("FINAL:"):
                        txt = line[6:].strip()
                        if txt:
                            self._finals.append(txt)
                        self._partial = ""
                    elif line.startswith("PARTIAL:"):
                        self._partial = line[8:].strip()
                    elif line.startswith("LEVEL:"):
                        try:
                            self._level = int(line[6:].strip())
                        except ValueError:
                            pass
                    elif line.startswith("ERROR:"):
                        self._error = line[6:].strip()
                        self._ready_event.set()
        except Exception as exc:
            with self._lock:
                if proc is self._proc and not self._error:
                    self._error = str(exc)
        finally:
            stderr_txt = ""
            try:
                if proc.stderr is not None:
                    stderr_txt = proc.stderr.read().strip()
            except Exception:
                pass
            with self._lock:
                if proc is self._proc:
                    if stderr_txt and not self._error and not self._ready:
                        self._error = stderr_txt.splitlines()[0][:240]
                    self._active = False
                    self._ready_event.set()

    def start(self) -> Dict[str, Any]:
        if os.name != "nt":
            return {
                "ok": False,
                "active": False,
                "ready": False,
                "error": "Native Windows Speech Recognition is only available on Windows.",
            }

        self.stop()

        enc = base64.b64encode(_PS_VOICE_SCRIPT.encode("utf-16le")).decode("ascii")
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        cmd = [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-STA",
            "-EncodedCommand",
            enc,
        ]

        with self._lock:
            self._finals = []
            self._partial = ""
            self._error = ""
            self._engine = ""
            self._level = 0
            self._ready = False
            self._active = True
            self._ready_event.clear()

            try:
                proc = subprocess.Popen(
                    cmd,
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    bufsize=1,
                    creationflags=creation_flags,
                )
            except Exception as exc:
                self._active = False
                self._error = f"Could not launch Windows speech engine: {exc}"
                return {"ok": False, "active": False, "ready": False, "error": self._error}

            self._proc = proc
            self._reader = threading.Thread(target=self._read_loop, args=(proc,), daemon=True)
            self._reader.start()

        # Wait up to 8 seconds for C# Add-Type + SAPI init
        self._ready_event.wait(timeout=8.0)

        with self._lock:
            if self._error:
                err = self._error
                self._stop_locked()
                return {"ok": False, "active": False, "ready": False, "error": err}
            if not self._ready:
                self._stop_locked()
                return {
                    "ok": False,
                    "active": False,
                    "ready": False,
                    "error": "Timed out initializing Windows Speech Recognition. Check that a default microphone is enabled in Windows Sound Settings.",
                }
            return {
                "ok": True,
                "active": self._active,
                "ready": self._ready,
                "engine": self._engine,
                "error": "",
            }

    def poll(self) -> Dict[str, Any]:
        with self._lock:
            full_final = " ".join(self._finals).strip()
            return {
                "ok": not bool(self._error),
                "active": self._active,
                "ready": self._ready,
                "finalText": full_final,
                "partialText": self._partial,
                "level": self._level,
                "engine": self._engine,
                "error": self._error,
            }

    def _stop_locked(self) -> None:
        proc = self._proc
        self._proc = None
        self._active = False
        self._partial = ""
        self._level = 0
        if proc is not None:
            try:
                if proc.stdin is not None and not proc.stdin.closed:
                    proc.stdin.write("STOP\n")
                    proc.stdin.flush()
                    proc.stdin.close()
            except Exception:
                pass
            try:
                proc.wait(timeout=1.2)
            except Exception:
                try:
                    proc.terminate()
                except Exception:
                    pass

    def stop(self) -> Dict[str, Any]:
        with self._lock:
            full_final = " ".join(self._finals).strip()
            engine = self._engine
            err = self._error
            self._stop_locked()
            return {
                "ok": True,
                "active": False,
                "finalText": full_final,
                "engine": engine,
                "error": err,
            }


VOICE_MANAGER = VoiceDictationManager()
