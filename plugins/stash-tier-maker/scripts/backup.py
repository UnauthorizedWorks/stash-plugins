"""Create a consistent, new SQLite backup without touching Stash's database."""
from contextlib import closing
from pathlib import Path
import sqlite3
import sys

if len(sys.argv) != 3:
    raise SystemExit("Usage: backup.py INSTALL_DIRECTORY NEW_BACKUP.sqlite3")
root, dest = (Path(arg).resolve() for arg in sys.argv[1:])
db = root / 'data/tier-maker.sqlite3'
if not (root/'stash-tier-maker.yml').is_file() or not db.is_file():
    raise SystemExit("Tier Maker database not found.")
with closing(sqlite3.connect(db.as_uri()+'?mode=ro', uri=True)) as source:
    dest.touch(mode=0o600, exist_ok=False)
    try:
        with closing(sqlite3.connect(dest)) as target:
            source.backup(target)
            if target.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise RuntimeError("Backup integrity check failed")
    except BaseException:
        dest.unlink(missing_ok=True)
        raise
print(dest)
