"""One in-memory scheduler for Completionist's persistent worker."""

import fcntl
import json
import threading
import time
import uuid

from clients import Stash
from jobs import schedule
from refresh import WORKER, check
from store import Store, encode

_guard = threading.Lock()
_session = None
_visits = False


def active():
    with _guard:
        return _session is not None


def mode():
    with _guard:
        return 'background' if _session else ('visits' if _visits else 'idle')


def shutdown():
    global _session, _visits
    with _guard:
        if _session:
            _session.set()
        _session = None
        _visits = False


def enabled(stash):
    result = stash.gql('{plugins{id enabled}}')
    return any(p['id'] == 'stash-completionist' and p['enabled'] for p in result['plugins'])


def unattended(stash):
    # Never retain the fragment, its cookie, or a StashBox configuration.
    client = Stash({})
    client.url = stash.url
    try:
        if enabled(client):
            return client
        return None
    except Exception:
        key = (
            stash.headers.get('ApiKey')
            or stash.gql('{configuration{general{apiKey}}}')['configuration']['general']['apiKey']
        )
        if key:
            client.headers['ApiKey'] = key
            if enabled(client):
                return client
    return None


def resume_due(store, stash):
    # The worker process holds an exclusive instance lock. Re-issue only
    # interrupted automatic checks and timed retries, never a user pause.
    for job in store.rows(
        """SELECT * FROM jobs WHERE
            (status='paused' AND json_extract(extra,'$.deferred')) OR
            (kind='updates' AND status IN ('queued','running') AND json_extract(extra,'$.auto')
             AND json_extract(extra,'$.worker') IS NOT ?)""",
        (WORKER,),
    ):
        extra = json.loads(job['extra'])
        deadline = max(extra.get('retry_at', 0), store.meta('pause:' + (job['source'] or ''), 0))
        if deadline > time.time():
            continue
        extra.pop('deferred', None)
        extra['worker'] = WORKER
        token = str(uuid.uuid4())
        with store.db:
            changed = store.db.execute(
                """UPDATE jobs SET status='queued',token=?,extra=?,error=NULL
                WHERE id=? AND token=? AND status=?""",
                (token, encode(extra), job['id'], job['token'], job['status']),
            )
        if changed.rowcount:
            schedule(store, stash, {**job, 'token': token})


def poll(root, client, stopped):
    global _session, _visits
    try:
        while not stopped.is_set():
            if not enabled(client):
                return
            with (root / '.runtime.lock').open('a') as lock:
                fcntl.flock(lock, fcntl.LOCK_SH)
                if stopped.is_set() or not (root / 'data/completionist.sqlite3').exists():
                    return
                store = Store(root, create=False)
                try:
                    if (
                        store.meta('quiesced')
                        or not store.meta('refresh_hours', 6)
                        or not store.one('SELECT 1 FROM trackers')
                    ):
                        return
                    resume_due(store, client)
                    check(store, client, automatic=True)
                finally:
                    store.db.close()
            stopped.wait(60)
    except Exception:
        # A revoked key must not cause repeated login attempts.
        with _guard:
            if _session is stopped:
                _visits = True
    finally:
        with _guard:
            if _session is stopped:
                _session = None


def wake(store, stash):
    global _session, _visits
    if (
        not store.meta('refresh_hours', 6)
        or store.meta('quiesced')
        or not store.one('SELECT 1 FROM trackers')
    ):
        return {'mode': 'idle'}
    with _guard:
        if _session:
            return {'mode': 'background'}
    try:
        client = unattended(stash)
    except Exception:
        client = None
    with _guard:
        if _session:
            return {'mode': 'background'}
        _visits = client is None
        if client:
            _session = threading.Event()
            threading.Thread(target=poll, args=(store.root, client, _session), daemon=True).start()
            return {'mode': 'background'}
    if enabled(stash):
        resume_due(store, stash)
        check(store, stash, automatic=True, visiting=True)
    return {'mode': 'visits'}
