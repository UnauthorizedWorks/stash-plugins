"""Local backups. The caller holds the exclusive runtime lock for all writes."""
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile
import uuid

from store import Store

NAME = re.compile(r'[0-9]{8}T[0-9]{6}\.[0-9]{6}Z')
DB = 'completionist.sqlite3'


def snapshots(store):
    base = store.data / 'backups'
    if not base.exists() or base.is_symlink():
        return []
    result = []
    for path in sorted(base.iterdir(), reverse=True):
        if (NAME.fullmatch(path.name) and not path.is_symlink()
                and (path / DB).is_file() and not (path / DB).is_symlink()):
            result.append(dict(id=path.name, created=(path / DB).stat().st_mtime,
                               bytes=(path / DB).stat().st_size))
    return result


def require_idle(store):
    if store.meta('quiesced') or store.one("SELECT 1 FROM jobs WHERE status IN ('queued','running')"):
        raise ValueError('Pause active jobs in Library activity and try again.')


def backup(store):
    require_idle(store)
    base = store.data / 'backups'
    if base.is_symlink():
        raise ValueError('Invalid backup directory.')
    base.mkdir(exist_ok=True, mode=0o700)
    target = base / datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        staged = Path(tmp)
        with closing(sqlite3.connect(staged / DB)) as dest:
            store.db.backup(dest)
        shutil.copytree(store.data / 'thumbnails', staged / 'thumbnails', symlinks=True)
        staged.rename(target)
    return target.name


def restore(store, ident):
    require_idle(store)
    if not isinstance(ident, str) or ident not in {b['id'] for b in snapshots(store)}:
        raise ValueError('Choose an existing backup.')
    source = store.data / 'backups' / ident
    thumbs = source / 'thumbnails'
    if not thumbs.is_dir() or thumbs.is_symlink() or any(p.is_symlink() for p in thumbs.rglob('*')):
        raise ValueError('This backup has an invalid thumbnail folder.')
    with tempfile.TemporaryDirectory(dir=store.data) as tmp:
        work = Path(tmp)
        stage = work / 'data'
        stage.mkdir()
        shutil.copyfile(source / DB, stage / DB)
        with closing(sqlite3.connect(stage / DB)) as check:
            if (check.execute('PRAGMA user_version').fetchone()[0] != 1
                    or check.execute('PRAGMA integrity_check').fetchone()[0] != 'ok'
                    or check.execute('PRAGMA foreign_key_check').fetchone()):
                raise ValueError('This backup is damaged or incompatible.')
        candidate = Store(work, create=False)
        with closing(candidate.db) as db:
            with db:
                # A restore never replays requests, resumes jobs or resets a source cooldown.
                db.execute("UPDATE jobs SET status='cancelled',token=? WHERE status NOT IN ('cancelled','done')",
                           (str(uuid.uuid4()),))
                db.execute('DELETE FROM sync_stage')
                if candidate.one("SELECT name FROM sqlite_master WHERE name='whisparr_queue'"):
                    db.execute('DELETE FROM whisparr_queue')
                for row in store.rows("SELECT key FROM meta WHERE key GLOB 'rate:*' OR key GLOB 'pause:*'"):
                    key = row['key']
                    candidate.set_meta(key, max(candidate.meta(key, 0), store.meta(key, 0)))
                candidate.set_meta('quiesced', False)
                # Reconfirm ownership against this Stash before permitting outgoing sync.
                db.execute("DELETE FROM meta WHERE key IN ('library_synced','library_latest','library_scene_count')")
                db.execute('DELETE FROM availability')
            shutil.copytree(thumbs, stage / 'thumbnails', dirs_exist_ok=True)
            saved = backup(store)
            current = store.data / 'thumbnails'
            current.rename(work / 'old')
            try:
                (stage / 'thumbnails').rename(current)
                # SQLite's backup API replaces the live database transactionally, including WAL mode.
                db.backup(store.db)
            except BaseException:
                if current.exists():
                    current.rename(stage / 'thumbnails')
                (work / 'old').rename(current)
                raise
    return saved


def diagnostics(store, mode):
    # Allowlist aggregates only. Never include queries, names, IDs, paths, errors, URLs or credentials.
    import platform
    manifest = store.root / 'stash-completionist.yml'
    version = next((line.split(':',1)[1].strip() for line in manifest.read_text().splitlines()
                    if line.startswith('version:')), '') if manifest.is_file() else ''
    return dict(version=version if re.fullmatch(r'[0-9.]+(?:-beta[.0-9]*)?',version) else 'dev',
                system=platform.system(), machine=platform.machine(), python=platform.python_version(),
                sqlite=sqlite3.sqlite_version, schema=store.db.execute('PRAGMA user_version').fetchone()[0],
                counts={table: store.one(f'SELECT COUNT(*) n FROM {table}')['n']
                        for table in ('sources','trackers','views','scenes','availability')},
                jobs={row['status']: row['n'] for row in store.rows(
                    "SELECT status,COUNT(*) n FROM jobs GROUP BY status") if row['status'] in
                    ('queued','running','paused','error','done','cancelled')},
                synced=bool(store.meta('library_synced')), refresh=mode, hours=store.meta('refresh_hours',6))
