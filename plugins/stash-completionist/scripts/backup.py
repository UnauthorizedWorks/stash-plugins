"""Consistent self-contained plugin backup; no Stash credentials required."""
import fcntl
import shutil
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

root = Path(sys.argv[1]).resolve()
if not (root/'stash-completionist.yml').is_file():
    raise SystemExit('Not a stash-completionist installation')
with (root/'.runtime.lock').open('a') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    data=root/'data'
    with sqlite3.connect(f'file:{data / "completionist.sqlite3"}?mode=ro', uri=True) as source:
        if source.execute("SELECT COUNT(*) FROM jobs WHERE status IN ('queued','running')").fetchone()[0]:
            raise SystemExit('Pause plugin jobs before backing up')
        target=data/'backups'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
        target.mkdir(parents=True)
        with sqlite3.connect(target/'completionist.sqlite3') as destination:
            source.backup(destination)
        shutil.copytree(data/'thumbnails',target/'thumbnails')
print(target)
