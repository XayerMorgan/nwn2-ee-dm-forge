"""
Native 100% Local Offline Push-to-Talk Voice Dictation for Windows.

Uses Windows' built-in System.Speech.Recognition.SpeechRecognitionEngine + winmm.dll
(zero external dependencies, zero cloud APIs, supports selecting any Windows
microphone device by index, and works inside PyWebView / Edge WebView2 EXE and
any desktop browser without browser mic-permission prompts).
"""

from __future__ import annotations

import base64
import ctypes
import os
import subprocess
import threading
from typing import Any, Dict, List, Optional


class _WAVEINCAPSW(ctypes.Structure):
    _fields_ = [
        ("wMid", ctypes.c_ushort),
        ("wPid", ctypes.c_ushort),
        ("vDriverVersion", ctypes.c_uint),
        ("szPname", ctypes.c_wchar * 32),
        ("dwFormats", ctypes.c_uint),
        ("wChannels", ctypes.c_ushort),
        ("wReserved1", ctypes.c_ushort),
    ]


def list_microphones() -> List[Dict[str, Any]]:
    """Return available Windows audio input (microphone) devices."""
    devices: List[Dict[str, Any]] = [{"id": -1, "name": "Windows Default Microphone"}]
    if os.name != "nt":
        return devices
    try:
        winmm = ctypes.windll.winmm
        count = int(winmm.waveInGetNumDevs())
        for idx in range(count):
            caps = _WAVEINCAPSW()
            if winmm.waveInGetDevCapsW(idx, ctypes.byref(caps), ctypes.sizeof(caps)) == 0:
                name = str(caps.szPname).strip() or f"Microphone #{idx + 1}"
                devices.append({"id": idx, "name": name})
    except Exception:
        pass
    return devices


_PS_VOICE_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
$devId = __DEVICE_ID__
try {
    $cs = @'
using System;
using System.Collections.Concurrent;
using System.IO;
using System.Runtime.InteropServices;
using System.Speech.AudioFormat;
using System.Speech.Recognition;
using System.Threading;

public sealed class WaveInPcmStream : Stream {
    private const int CALLBACK_FUNCTION = 0x00030000;
    private const int WIM_DATA = 0x3C0;
    private const int NUM_BUFFERS = 6;
    private const int BUFFER_BYTES = 3200; // 100ms at 16kHz 16-bit mono

    [StructLayout(LayoutKind.Sequential)]
    private struct WAVEFORMATEX {
        public ushort wFormatTag;
        public ushort nChannels;
        public uint nSamplesPerSec;
        public uint nAvgBytesPerSec;
        public ushort nBlockAlign;
        public ushort wBitsPerSample;
        public ushort cbSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WAVEHDR {
        public IntPtr lpData;
        public uint dwBufferLength;
        public uint dwBytesRecorded;
        public IntPtr dwUser;
        public uint dwFlags;
        public uint dwLoops;
        public IntPtr lpNext;
        public IntPtr reserved;
    }

    private delegate void WaveInProc(IntPtr hwi, uint uMsg, IntPtr dwInstance, IntPtr dwParam1, IntPtr dwParam2);

    [DllImport("winmm.dll")]
    private static extern int waveInOpen(out IntPtr phwi, int uDeviceID, ref WAVEFORMATEX pwfx, WaveInProc dwCallback, IntPtr dwInstance, int fdwOpen);
    [DllImport("winmm.dll")]
    private static extern int waveInPrepareHeader(IntPtr hwi, IntPtr pwh, int cbwh);
    [DllImport("winmm.dll")]
    private static extern int waveInUnprepareHeader(IntPtr hwi, IntPtr pwh, int cbwh);
    [DllImport("winmm.dll")]
    private static extern int waveInAddBuffer(IntPtr hwi, IntPtr pwh, int cbwh);
    [DllImport("winmm.dll")]
    private static extern int waveInStart(IntPtr hwi);
    [DllImport("winmm.dll")]
    private static extern int waveInReset(IntPtr hwi);
    [DllImport("winmm.dll")]
    private static extern int waveInClose(IntPtr hwi);

    private IntPtr _hwi = IntPtr.Zero;
    private readonly WaveInProc _callback;
    private readonly IntPtr[] _hdrPtrs = new IntPtr[NUM_BUFFERS];
    private readonly IntPtr[] _bufPtrs = new IntPtr[NUM_BUFFERS];
    private readonly BlockingCollection<byte[]> _queue = new BlockingCollection<byte[]>(64);
    private byte[] _current;
    private int _currentPos;
    private volatile bool _closed;
    private DateTime _lastLevel = DateTime.MinValue;

    public Action<int> OnAudioLevel;

    public WaveInPcmStream(int deviceId) {
        _callback = new WaveInProc(OnWaveInMessage);
        var fmt = new WAVEFORMATEX {
            wFormatTag = 1, // PCM
            nChannels = 1,
            nSamplesPerSec = 16000,
            wBitsPerSample = 16,
            nBlockAlign = 2,
            nAvgBytesPerSec = 32000,
            cbSize = 0
        };
        int rc = waveInOpen(out _hwi, deviceId, ref fmt, _callback, IntPtr.Zero, CALLBACK_FUNCTION);
        if (rc != 0) throw new InvalidOperationException("Could not open microphone device #" + deviceId + " (winmm code " + rc + ")");

        int hdrSize = Marshal.SizeOf(typeof(WAVEHDR));
        for (int i = 0; i < NUM_BUFFERS; i++) {
            _bufPtrs[i] = Marshal.AllocHGlobal(BUFFER_BYTES);
            var hdr = new WAVEHDR { lpData = _bufPtrs[i], dwBufferLength = BUFFER_BYTES };
            _hdrPtrs[i] = Marshal.AllocHGlobal(hdrSize);
            Marshal.StructureToPtr(hdr, _hdrPtrs[i], false);
            waveInPrepareHeader(_hwi, _hdrPtrs[i], hdrSize);
            waveInAddBuffer(_hwi, _hdrPtrs[i], hdrSize);
        }
        rc = waveInStart(_hwi);
        if (rc != 0) throw new InvalidOperationException("Could not start microphone capture (winmm code " + rc + ")");
    }

    private void OnWaveInMessage(IntPtr hwi, uint uMsg, IntPtr dwInstance, IntPtr dwParam1, IntPtr dwParam2) {
        if (_closed || uMsg != WIM_DATA) return;
        try {
            var hdr = (WAVEHDR)Marshal.PtrToStructure(dwParam1, typeof(WAVEHDR));
            int len = (int)hdr.dwBytesRecorded;
            if (len > 0) {
                byte[] chunk = new byte[len];
                Marshal.Copy(hdr.lpData, chunk, 0, len);
                if (!_queue.IsAddingCompleted) _queue.TryAdd(chunk);

                var now = DateTime.UtcNow;
                if (OnAudioLevel != null && (now - _lastLevel).TotalMilliseconds >= 160) {
                    _lastLevel = now;
                    long sumSq = 0;
                    int samples = len / 2;
                    for (int i = 0; i + 1 < len; i += 2) {
                        short s = (short)(chunk[i] | (chunk[i + 1] << 8));
                        sumSq += (long)s * s;
                    }
                    double rms = samples > 0 ? Math.Sqrt((double)sumSq / samples) : 0;
                    int lvl = (int)Math.Min(100, Math.Round((rms / 9000.0) * 100.0));
                    OnAudioLevel(lvl);
                }
            }
            if (!_closed) {
                waveInAddBuffer(_hwi, dwParam1, Marshal.SizeOf(typeof(WAVEHDR)));
            }
        } catch {}
    }

    public override int Read(byte[] buffer, int offset, int count) {
        if (_closed && (_current == null || _currentPos >= _current.Length) && _queue.Count == 0) return 0;
        int written = 0;
        while (written < count) {
            if (_current == null || _currentPos >= _current.Length) {
                if (written > 0 && _queue.Count == 0) break;
                byte[] next;
                if (!_queue.TryTake(out next, 250)) {
                    if (_closed) break;
                    continue;
                }
                _current = next;
                _currentPos = 0;
            }
            int toCopy = Math.Min(count - written, _current.Length - _currentPos);
            Buffer.BlockCopy(_current, _currentPos, buffer, offset + written, toCopy);
            _currentPos += toCopy;
            written += toCopy;
        }
        return written;
    }

    protected override void Dispose(bool disposing) {
        if (!_closed) {
            _closed = true;
            try { _queue.CompleteAdding(); } catch {}
            if (_hwi != IntPtr.Zero) {
                try { waveInReset(_hwi); } catch {}
                int hdrSize = Marshal.SizeOf(typeof(WAVEHDR));
                for (int i = 0; i < NUM_BUFFERS; i++) {
                    if (_hdrPtrs[i] != IntPtr.Zero) {
                        try { waveInUnprepareHeader(_hwi, _hdrPtrs[i], hdrSize); } catch {}
                        Marshal.FreeHGlobal(_hdrPtrs[i]);
                        _hdrPtrs[i] = IntPtr.Zero;
                    }
                    if (_bufPtrs[i] != IntPtr.Zero) {
                        Marshal.FreeHGlobal(_bufPtrs[i]);
                        _bufPtrs[i] = IntPtr.Zero;
                    }
                }
                try { waveInClose(_hwi); } catch {}
                _hwi = IntPtr.Zero;
            }
        }
        base.Dispose(disposing);
    }

    public override bool CanRead { get { return true; } }
    public override bool CanSeek { get { return false; } }
    public override bool CanWrite { get { return false; } }
    public override long Length { get { return 0; } }
    public override long Position { get { return 0; } set {} }
    public override void Flush() {}
    public override long Seek(long offset, SeekOrigin origin) { return 0; }
    public override void SetLength(long value) {}
    public override void Write(byte[] buffer, int offset, int count) {}
}

public static class ForgeVoiceRunner {
    private static DateTime _lastLevel = DateTime.MinValue;

    public static void Run(int deviceId) {
        WaveInPcmStream customStream = null;
        try {
            using (var rec = new SpeechRecognitionEngine()) {
                rec.LoadGrammar(new DictationGrammar());
                rec.EndSilenceTimeout = TimeSpan.FromMilliseconds(750);
                rec.EndSilenceTimeoutAmbiguous = TimeSpan.FromMilliseconds(950);
                rec.BabbleTimeout = TimeSpan.FromMilliseconds(1500);

                if (deviceId >= 0) {
                    customStream = new WaveInPcmStream(deviceId);
                    customStream.OnAudioLevel = (lvl) => {
                        Console.WriteLine("LEVEL:" + lvl);
                        Console.Out.Flush();
                    };
                    var fmt = new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono);
                    rec.SetInputToAudioStream(customStream, fmt);
                } else {
                    rec.SetInputToDefaultAudioDevice();
                    rec.AudioLevelUpdated += (s, e) => {
                        var now = DateTime.UtcNow;
                        if ((now - _lastLevel).TotalMilliseconds >= 160) {
                            _lastLevel = now;
                            Console.WriteLine("LEVEL:" + e.AudioLevel);
                            Console.Out.Flush();
                        }
                    };
                }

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
        } finally {
            if (customStream != null) {
                try { customStream.Dispose(); } catch {}
            }
        }
    }
}
'@
    Add-Type -TypeDefinition $cs -ReferencedAssemblies 'System.Speech' -Language CSharp
    [ForgeVoiceRunner]::Run($devId)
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
        self._device_id: int = -1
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

    def start(self, device_id: int = -1) -> Dict[str, Any]:
        if os.name != "nt":
            return {
                "ok": False,
                "active": False,
                "ready": False,
                "error": "Native Windows Speech Recognition is only available on Windows.",
            }

        self.stop()

        try:
            dev_id = int(device_id)
        except Exception:
            dev_id = -1

        script = _PS_VOICE_SCRIPT.replace("__DEVICE_ID__", str(dev_id))
        enc = base64.b64encode(script.encode("utf-16le")).decode("ascii")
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
            self._device_id = dev_id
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
                    "error": "Timed out initializing Windows Speech Recognition. Try choosing another microphone in the Mic dropdown.",
                }
            return {
                "ok": True,
                "active": self._active,
                "ready": self._ready,
                "deviceId": self._device_id,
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
                "deviceId": self._device_id,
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
