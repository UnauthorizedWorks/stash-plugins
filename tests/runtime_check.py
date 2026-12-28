"""Check the two packaged plugins and exercise their actual launcher in isolation."""
import concurrent.futures
from datetime import datetime
from hashlib import sha256
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import zipfile

import yaml

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "_site"
PROBES = {
    "stash-completionist": ({"op": "dashboard"}, "trackers", []),
    "stash-tier-maker": ({"op": "revision", "kind": "scenes"}, "rev", 0),
}


def install(entry, folder):
    plugin = entry["id"]
    slug = plugin.removeprefix("stash-")
    datetime.strptime(entry["date"], "%Y-%m-%d %H:%M:%S")
    assert entry["path"] == f"{plugin}.zip"
    path = SITE / entry["path"]
    assert sha256(path.read_bytes()).hexdigest() == entry["sha256"]
    expected = {
        "LICENSE", f"{plugin}.yml", f"ui/{slug}.css", f"ui/{slug}.js",
        "backend/main.py", "backend/worker.py", "backend/launch.sh",
        *(f"backend/relay-{os_name}-{cpu}" for os_name in ("linux", "darwin")
          for cpu in ("arm64", "x86_64")),
    }
    if plugin == "stash-completionist":
        expected.update({f"backend/{name}.py" for name in ("clients", "explore", "jobs", "logos", "whisparr", "whisparr_sync", "maintenance", "profiles", "refresh", "remote", "scheduler", "store")})
    else:
        expected.update({"backend/rank_snapshot.py", "backend/appearance.py"})
    dist = ROOT / "dist" / plugin
    assert {str(p.relative_to(dist)) for p in dist.rglob("*") if p.is_file()} == expected
    with zipfile.ZipFile(path) as archive:
        assert archive.read("LICENSE") == (ROOT / "LICENSE").read_bytes()
        assert sorted(archive.namelist()) == sorted(expected)
        for item in archive.infolist():
            mode = item.external_attr >> 16
            assert mode == (0o100755 if item.filename.startswith("backend/relay-")
                            or item.filename == "backend/launch.sh" else 0o100644)
            target = Path(archive.extract(item, folder))
            target.chmod(mode & 0o777)
            built = dist / item.filename
            assert not built.is_symlink() and built.stat().st_mode == mode
            assert built.read_bytes() == target.read_bytes()
    manifest = yaml.safe_load((folder / f"{plugin}.yml").read_text())
    assert entry["name"] == manifest["name"]
    assert entry["version"] == manifest["version"]
    assert entry["metadata"]["description"] == manifest["description"]
    for kind in ("css", "javascript"):
        for asset in manifest["ui"][kind]:
            assert (folder / asset).is_file()
    return [part.replace("{pluginDir}", str(folder)) for part in manifest["exec"]]


def invoke(command, payload):
    result = subprocess.run(command, input=json.dumps(payload), text=True,
                            capture_output=True, timeout=18)
    if result.returncode:
        raise RuntimeError(result.stderr)
    return json.loads(result.stdout)["output"]


def wait_until(predicate):
    for _ in range(120):
        if predicate():
            return
        time.sleep(0.05)
    raise RuntimeError("Timed out waiting for the worker")


def check(entry, folder):
    command = install(entry, folder)
    sock = folder / ".ipc/worker.sock"
    # A short-lived Stash stand-in owns the real worker for the first request.
    args, key, expected = PROBES[entry["id"]]
    result = subprocess.run([
        sys.executable, "-c", "import subprocess,sys; subprocess.run(sys.argv[1:],check=True)",
        *command,
    ], input=json.dumps({"args": args}), capture_output=True, text=True, timeout=20)
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)["output"]
    assert payload.get(key) == expected, payload
    wait_until(lambda: not sock.exists())

    # Exercise crash handling and concurrency with a synthetic backend.
    worker = folder / "backend/worker.py"
    stub = folder / "backend/main.py"
    stub.write_text("""import os, time
def run(fragment):
    if fragment.get("crash"):
        os._exit(5)
    time.sleep(fragment.get("delay",0))
    return dict(pid=os.getpid(), data=fragment.get('data'))
""")
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        results=list(pool.map(lambda i:invoke(command,dict(data=i)),range(16)))
        assert [x['data'] for x in results]==list(range(16))
        assert len({x['pid'] for x in results})==1, 'overlapping launches'
        first=results[0]['pid']
        assert sock.stat().st_mode & 0o077 == 0
        assert (folder/'.ipc').stat().st_mode & 0o077 == 0
        large='🍀'*100000
        assert invoke(command,dict(data=large))['data']==large
        slow=pool.submit(invoke,command,dict(delay=.6))
        time.sleep(.08)
        assert invoke(command,{})['pid']==first
        assert not slow.done(), 'a long job blocked an unrelated request'
        slow.result()
    try:
        invoke(command,dict(crash=True))
        raise AssertionError('crash was not detected')
    except RuntimeError:
        pass
    second=invoke(command,{})['pid']
    assert second!=first
    stub.write_text(stub.read_text()+'\n# upgraded\n')
    third=invoke(command,{})['pid']
    assert third!=second
    os.kill(third,signal.SIGTERM)
    wait_until(lambda:not sock.exists())
    # This subprocess models Stash. Its exit should retire the worker it started.
    subprocess.run([os.sys.executable,'-c',
        'import subprocess,sys;subprocess.run(sys.argv[1:],input=b"{}",check=True,stdout=subprocess.PIPE)',
        *command], check=True, timeout=16)
    wait_until(lambda:not sock.exists())
    worker.write_text(worker.read_text().replace('IDLE_SECONDS = 600','IDLE_SECONDS = 0.1'))
    invoke(command,{})
    wait_until(lambda:not sock.exists())
    print(entry["id"], "package and relay checks passed")


if __name__ == "__main__":
    index = yaml.safe_load((SITE / "index.yml").read_text())
    assert sorted(e["id"] for e in index) == sorted(PROBES)
    for entry in index:
        with tempfile.TemporaryDirectory() as tmp:
            check(entry, Path(tmp) / ("long plugin path " * 8) / entry["id"])
