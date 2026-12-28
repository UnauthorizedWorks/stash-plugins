"""Persistent plugin worker. Each request is an isolated Stash fragment."""
import fcntl
import json
import os
from pathlib import Path
import signal
import socket
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
SOCKET = Path(".ipc/worker.sock")
MAX_INPUT = 32 * 1024 * 1024
IDLE_SECONDS = 600


def version():
    return sorted((p.name, p.stat().st_mtime_ns, p.stat().st_ino) for p in HERE.glob("*.py"))


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def serve(owner):
    # The relay starts us with cwd at the plugin root and a private umask.
    initial = version()
    from main import run
    background_active = getattr(sys.modules['main'], 'background_active', lambda: False)
    closing = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: closing.set())
    signal.signal(signal.SIGINT, lambda *_: closing.set())
    slots = threading.BoundedSemaphore(12)
    last_activity = time.monotonic()
    active = 0
    state = threading.Lock()

    def handle(conn):
        nonlocal last_activity, active
        try:
            with conn:
                conn.settimeout(60)
                try:
                    with conn.makefile("rb") as stream:
                        raw = stream.read(MAX_INPUT + 1)
                    if len(raw) > MAX_INPUT:
                        raise ValueError("Request too large")
                    fragment = json.loads(raw)
                    # In particular, never cache the session cookie or Stash client.
                    result = run(fragment)
                    payload = json.dumps({"output": result}, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
                except Exception as exc:
                    payload = json.dumps({"output": {"error": str(exc)[:800]}})
                conn.sendall(payload.encode())
        except OSError:
            pass  # The requesting tab or task was cancelled.
        finally:
            with state:
                active -= 1
                last_activity = time.monotonic()
            slots.release()

    with ThreadPoolExecutor(max_workers=12) as pool, open(".ipc/instance.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        SOCKET.unlink(missing_ok=True)
        with socket.socket(socket.AF_UNIX) as server:
            server.bind(str(SOCKET))
            server.listen(32)
            server.settimeout(1)
            try:
                while not closing.is_set() and alive(owner):
                    with state:
                        if not active and time.monotonic() - last_activity >= IDLE_SECONDS and not background_active():
                            break
                    try:
                        conn, _ = server.accept()
                    except TimeoutError:
                        if initial != version() or not SOCKET.exists():
                            break
                        continue
                    if closing.is_set() or not alive(owner) or version() != initial:
                        conn.close()  # No handshake yet. Relay can reconnect safely.
                        break
                    if not slots.acquire(timeout=8):
                        conn.close()
                        continue
                    try:
                        conn.sendall(b"R")
                    except OSError:
                        conn.close()
                        slots.release()
                        continue
                    with state:
                        active += 1
                    pool.submit(handle, conn)
            finally:
                SOCKET.unlink(missing_ok=True)


if __name__ == "__main__":
    try:
        serve(int(sys.argv[1]))
    finally:
        # All outstanding handler threads have drained at this point.
        close = getattr(sys.modules.get("main"), "shutdown", None)
        if close:
            close()
