"""One bounded unit of work per Stash task, with durable continuation tokens."""
import fcntl
import json
import os
import random
import time
import urllib.request
import urllib.error
import uuid
from datetime import datetime, timedelta, timezone
from clients import HTTPFailure
from profiles import missing_links
from remote import box_for, configuration, pace, capabilities as schema, retry_seconds
from refresh import updates
from store import encode, source_key


def schedule(store, stash, job):
    try:
        ident = stash.enqueue(job)
        with store.db:
            store.db.execute('UPDATE jobs SET stash_job=? WHERE id=? AND token=?', (ident, job['id'], job['token']))
    except Exception as exc:
        with store.db:
            store.db.execute("UPDATE jobs SET status='error',error=?,touched=? WHERE id=? AND token=?", ('Could not queue next batch: ' + str(exc), time.time(), job['id'], job['token']))


def checkpoint(store, job, **updates):
    fields = {**updates, 'touched': time.time()}
    assignments = ','.join(k + '=?' for k in fields)
    cur = store.db.execute('UPDATE jobs SET ' + assignments + ' WHERE id=? AND token=?', [*fields.values(), job['id'], job['token']])
    if not cur.rowcount:
        raise ValueError('Job was cancelled or superseded')


def activity(store, job, message):
    with store.db:
        value = store.meta('activity:' + job['id'], {})
        value.update(message=message, at=time.time())
        store.set_meta('activity:' + job['id'], value)


def progress_rate(store, job):
    current = store.one('SELECT processed FROM jobs WHERE id=?', (job['id'],))
    if not current or current['processed'] <= job['processed']:
        return
    now = time.time()
    with store.db:
        value = store.meta('activity:' + job['id'], {})
        elapsed = now - value.get('progress_at', job['touched'])
        if 0 < elapsed < 120:
            sample = elapsed / (current['processed']-job['processed'])
            value['seconds_per_item'] = .3*sample + .7*value.get('seconds_per_item', sample)
        value['progress_at'] = now
        store.set_meta('activity:' + job['id'], value)


def catalog(store, stash, job):
    tracker = store.tracker(job['tracker'])
    box = box_for(store, stash, job['source'])
    row = store.one('SELECT capabilities FROM sources WHERE id=?', (job['source'],))
    if not row['capabilities']:
        activity(store, job, 'Checking source capabilities')
        schema(store, job['source'], box)
        return False
    capabilities = json.loads(row['capabilities'])
    extra = json.loads(job['extra'])
    if extra.get('phase') == 'reconcile':
        return reconcile(store, stash, job, tracker, box, capabilities)
    activity(store, job, f"Requesting catalog page {job['page']}")
    # Do not change the page boundaries of a pre-upgrade import in progress.
    size = extra.get('size', 25)
    result = box.page(tracker, job['page'], {**capabilities, 'page_size':size})
    activity(store, job, 'Saving catalog metadata')
    scenes = result['scenes']
    total = result['count']
    # Offset pagination is not a snapshot. Restart a full traversal if its size
    # changes rather than deleting memberships on an unstable traversal.
    if job['kind'] == 'full' and job['page'] > 1 and total != job['total']:
        restarts = extra.get('restarts', 0) + 1
        if restarts > 3:
            raise RuntimeError('Catalog keeps changing; retry the full refresh later')
        with store.db:
            store.db.execute('UPDATE memberships SET seen=NULL WHERE tracker=?', (tracker['id'],))
            checkpoint(store, job, page=1, processed=0, total=total, extra=encode({'restarts': restarts, 'size':size}))
        return False
    maximum = max([s.get('updated') or s.get('created') or '' for s in scenes] + [job['watermark'] or '', tracker['watermark'] or ''])
    stop = not scenes or job['page'] * size >= total
    if job['kind'] == 'new' and tracker['watermark'] and 'UPDATED_AT' in capabilities['sorts']:
        try:
            threshold = datetime.fromisoformat(tracker['watermark'].replace('Z', '+00:00')) - timedelta(minutes=5)
            # Every record on a complete page must be older than the overlap.
            if scenes and all(datetime.fromisoformat(s['updated'].replace('Z', '+00:00')) < threshold for s in scenes):
                stop = True
        except (KeyError, ValueError, TypeError):
            pass  # Compatible boxes without timestamps safely fall back to full paging.
    with store.db:
        # Pause/cancel may have arrived during HTTP; do not commit stale results.
        current = store.one('SELECT token,status FROM jobs WHERE id=?', (job['id'],))
        if current['token'] != job['token'] or current['status'] != 'running':
            return True
        store.ingest(tracker, job['id'], [s for s in scenes if not s.get('deleted')])
        processed = store.one('SELECT COUNT(*) n FROM memberships WHERE tracker=? AND seen=?', (tracker['id'], job['id']))['n']
        checkpoint(store, job, page=job['page']+1, processed=processed, total=total, watermark=maximum)
        if stop:
            if job['kind'] == 'full':
                checkpoint(store, job, extra=encode({**extra, 'phase': 'reconcile'}))
                return False
            store.db.execute('UPDATE trackers SET complete=CASE WHEN ? THEN 1 ELSE complete END,watermark=?,refreshed=? WHERE id=?', (job['kind'] == 'full', maximum or tracker['watermark'], time.time(), tracker['id']))
            checkpoint(store, job, status='done', error=None)
    return stop


def in_scope(scene, tracker):
    if not scene or scene.get('deleted'):
        return False
    if tracker['kind'] == 'performer':
        return any(p['performer']['id'] == tracker['remote_id'] for p in scene.get('performers', []))
    studio = scene.get('studio')
    seen = set()
    while studio and studio['id'] not in seen:
        seen.add(studio['id'])
        if studio['id'] == tracker['remote_id']:
            return True
        studio = studio.get('parent') if tracker['descendants'] else None
    return False


def reconcile(store, stash, job, tracker, box, capabilities):
    activity(store, job, 'Reconciling catalog membership')
    removed = 'removed:' + job['id']
    candidates = store.rows('SELECT scene FROM memberships WHERE tracker=? AND (seen IS NULL OR seen NOT IN (?,?)) LIMIT 25', (tracker['id'], job['id'], removed))
    if candidates:
        scenes = box.by_ids([r['scene'] for r in candidates], capabilities)
        lookup = {s['id']: s for s in scenes if s}
        with store.db:
            current = store.one('SELECT token,status FROM jobs WHERE id=?', (job['id'],))
            if current['token'] != job['token'] or current['status'] != 'running':
                return True
            for candidate in candidates:
                scene = lookup.get(candidate['scene'])
                if in_scope(scene, tracker):
                    store.ingest(tracker, job['id'], [scene])
                else:
                    store.db.execute('UPDATE memberships SET seen=? WHERE tracker=? AND scene=?', (removed, tracker['id'], candidate['scene']))
        return False
    with store.db:
        store.db.execute('DELETE FROM memberships WHERE tracker=? AND seen=?', (tracker['id'], removed))
        store.db.execute('UPDATE trackers SET complete=1,watermark=?,refreshed=? WHERE id=?', (job['watermark'], job['started'], tracker['id']))
        store.set_meta('catalog:' + tracker['id'], time.time())
        processed = store.one('SELECT COUNT(*) n FROM memberships WHERE tracker=?', (tracker['id'],))['n']
        checkpoint(store, job, status='done', processed=processed, error=None)
    return True


def rankings(store, stash, job):
    tracker = store.tracker(job['tracker'])
    box = box_for(store, stash, job['source'])
    extra = json.loads(job['extra'])
    if not extra.get('modes'):
        caps = schema(store, job['source'], box)
        modes = [m for m in ('POPULARITY','TRENDING') if m in caps['sorts'] and (not extra.get('mode') or m.lower() == extra['mode'])]
        with store.db:
            checkpoint(store, job, extra=encode({**extra,'modes':modes,'index':0,'ranks':{},'caps':caps,'size':100}))
            store.db.execute('UPDATE sources SET capabilities=? WHERE id=?', (encode(caps),job['source']))
        if not modes:
            raise ValueError('This source does not support popularity or trending sorting')
        return False
    mode = extra['modes'][extra['index']]
    activity(store, job, f"Requesting {mode.lower()} ranking page {job['page']}")
    size = extra.get('size', 25)
    result = box.page(tracker, job['page'], {**extra['caps'], 'page_size':size}, ranking=mode)
    count = result['count']
    if job['page'] > 1 and count != extra.get('count'):
        raise ValueError('Catalog size changed during ranking refresh; cancel and refresh rankings again')
    ranks = extra['ranks'].setdefault(mode.lower(), {})
    for scene in result['scenes']:
        ranks.setdefault(scene['id'], -len(ranks))
    done = not result['scenes'] or job['page']*size >= count
    if done and len(ranks) != count:
        raise ValueError('Ranking traversal was incomplete; cancel and refresh rankings again')
    extra['count'] = count
    with store.db:
        store.db.execute('BEGIN IMMEDIATE')
        current = store.one('SELECT token,status FROM jobs WHERE id=?', (job['id'],))
        if not current or current['token'] != job['token'] or current['status'] != 'running':
            return True
        other = store.meta('also:' + job['id'])
        if other:
            if other.upper() in extra['caps']['sorts'] and other.upper() not in extra['modes']:
                extra['modes'].append(other.upper())
            store.db.execute('DELETE FROM meta WHERE key=?', ('also:'+job['id'],))
        if done and extra['index']+1 == len(extra['modes']):
            key = 'rankings:' + tracker['id']
            old = store.meta(key, {})
            now = time.time()
            times = {**old.get('times', {}), **dict.fromkeys(extra['ranks'], now)}
            store.set_meta(key, {'updated':now, 'times':times, 'ranks':{**old.get('ranks', {}), **extra['ranks']}})
            checkpoint(store, job, status='done', processed=job['processed']+len(result['scenes']),total=count*len(extra['modes']),extra=encode({}))
            return True
        if done:
            extra['index'] += 1
            extra.pop('count', None)
        checkpoint(store, job, page=1 if done else job['page']+1,processed=job['processed']+len(result['scenes']),total=count*len(extra['modes']),extra=encode(extra))
    return False


def sync_library(store, stash, job):
    activity(store, job, f"Reading local library page {job['page']}")
    result = stash.library_page(job['page'])
    extra = json.loads(job['extra'])
    if job['page'] > 1 and result['count'] != job['total']:
        restarts = extra.get('restarts', 0)+1
        if restarts > 3:
            raise RuntimeError('Library keeps changing; retry after scans finish')
        with store.db:
            store.db.execute('DELETE FROM sync_stage WHERE job=?', (job['id'],))
            checkpoint(store, job, page=1, processed=0, extra=encode({'restarts':restarts}))
        return False
    expected = max(0, min(500, result['count'] - (job['page'] - 1) * 500))
    if len(result['scenes']) != expected:
        raise RuntimeError('Incomplete Stash library page. Retry sync after scans finish.')
    complete = job['page'] * 500 >= result['count']
    links, warning = [], ''
    if complete:
        # Keep local GraphQL reads outside the write transaction. A failed
        # profile lookup must not discard a complete scene snapshot.
        activity(store, job, 'Matching trackers to Stash profiles')
        try:
            links = missing_links(store, stash)
        except (RuntimeError, ValueError, KeyError, TypeError):
            warning = 'Scenes synced. Could not check tracker profiles. Sync again to retry.'
    with store.db:
        store.db.execute('BEGIN IMMEDIATE')
        current = store.one('SELECT token,status FROM jobs WHERE id=?', (job['id'],))
        if not current or current['token'] != job['token'] or current['status'] != 'running':
            return True
        for scene in result['scenes']:
            if scene.get('updated_at'):
                extra['latest'] = max(extra.get('latest', ''), scene['updated_at'])
            if not scene.get('files'):
                continue
            for sid in scene['stash_ids']:
                store.db.execute('INSERT OR IGNORE INTO sync_stage VALUES (?,?,?,?)', (job['id'], source_key(sid['endpoint']), sid['stash_id'], scene['id']))
        checkpoint(store, job, page=job['page']+1, processed=job['processed']+len(result['scenes']), total=result['count'], extra=encode(extra))
        if complete:
            store.db.executemany("UPDATE trackers SET local_id=? WHERE id=? AND local_id=''", links)
            if warning:
                store.set_meta('activity:' + job['id'], {'summary': warning})
            store.db.execute('DELETE FROM availability')
            store.db.execute('INSERT INTO availability SELECT source,scene,local_id FROM sync_stage WHERE job=?', (job['id'],))
            store.db.execute('DELETE FROM sync_stage WHERE job=?', (job['id'],))
            store.set_meta('library_synced', time.time())
            store.set_meta('library_latest', extra.get('latest'))
            # Count the full local library, including scenes without files or mappings.
            store.set_meta('library_scene_count', result['count'])
            checkpoint(store, job, status='done', error=None)
    return complete


def download_thumbnail(store, scene):
    from urllib.parse import urlsplit
    url = scene['image_url']
    if urlsplit(url).scheme not in ('http', 'https'):
        raise ValueError('Unsupported thumbnail URL')
    request = urllib.request.Request(url, headers={'User-Agent': 'stash-completionist/0.1.0'})
    try:
        response = urllib.request.urlopen(request, timeout=15)
    except urllib.error.HTTPError as exc:
        raise HTTPFailure(exc.code, exc.headers.get('Retry-After')) from None
    with response:
        kind = response.headers.get_content_type()
        extension = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif'}.get(kind)
        if not extension:
            raise ValueError('Thumbnail is not a supported raster image')
        contents = response.read(8*1024*1024+1)
        if len(contents) > 8*1024*1024:
            raise ValueError('Thumbnail exceeds 8 MiB')
    # Hash remote IDs: no remote-controlled path components.
    import hashlib
    name = hashlib.sha256(scene['id'].encode()).hexdigest()[:32] + '.' + extension
    relative = scene['source'] + '/' + name
    target = store.data / 'thumbnails' / relative
    target.parent.mkdir(exist_ok=True)
    temporary = store.data / 'tmp' / (str(uuid.uuid4()) + '.part')
    try:
        temporary.write_bytes(contents)
        os.replace(temporary, target)
        if scene['thumbnail'] and scene['thumbnail'] != relative:
            (store.data / 'thumbnails' / scene['thumbnail']).unlink(missing_ok=True)
    finally:
        temporary.unlink(missing_ok=True)
    return relative


def thumbnails(store, stash, job):
    # The source lock protects this batch. Count the queue once, but still
    # respect pauses between images and checkpoint every completed download.
    rows = store.rows("""SELECT s.source,s.id,s.thumbnail,s.image_url,COUNT(*) OVER () remaining
        FROM memberships m JOIN scenes s ON m.source=s.source AND m.scene=s.id
        WHERE m.tracker=? AND s.image_url IS NOT NULL AND
          (s.image_error='outdated' OR (s.thumbnail IS NULL AND s.image_error IS NULL)) LIMIT 25""",
        (job['tracker'],))
    remaining = rows[0]['remaining'] if rows else 0
    with store.db:
        checkpoint(store, job, total=job['processed'] + remaining)
    limit = configuration(store, stash, job['source']).get('max_requests_per_minute') if rows else 0
    started = time.monotonic()
    for index, row in enumerate(rows, 1):
        if time.monotonic() - started > 8:
            return False
        activity(store, job, 'Waiting for thumbnail pacing')
        if not store.one("SELECT 1 FROM jobs WHERE id=? AND token=? AND status='running'", (job['id'], job['token'])):
            return True
        activity(store, job, f'Downloading thumbnail {index}/25 in this batch')
        relative, error = row['thumbnail'], None
        try:
            with pace(store, row['source'], limit):
                if not store.one("SELECT 1 FROM jobs WHERE id=? AND token=? AND status='running'", (job['id'], job['token'])):
                    return True
                relative = download_thumbnail(store, row)
        except Exception as exc:
            if isinstance(exc, HTTPFailure) and (exc.status in (0, 429) or exc.status >= 500):
                raise
            error = str(exc)[:300]
        with store.db:
            store.db.execute('UPDATE scenes SET thumbnail=?,image_error=? WHERE source=? AND id=?',
                             (relative, error, row['source'], row['id']))
        with store.db:
            checkpoint(store, job, processed=job['processed'] + index)
    if remaining > len(rows):
        return False
    with store.db:
        checkpoint(store, job, status='done', error=None)
    return True


def tick(store, stash, ident, token):
    from whisparr_sync import sync_wishlist
    job = store.one('SELECT * FROM jobs WHERE id=? AND token=?', (ident, token))
    if not job or job['status'] != 'queued' or store.meta('quiesced', False):
        return {'skipped': True}
    # flock is released even on Stash's hard process kill. Endpoint lock also
    # excludes a stale worker while a resumed task has already been queued.
    path = store.data / 'tmp' / ('worker-' + (job['source'] or 'library') + '.lock')
    with path.open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            with store.db:
                checkpoint(store, job, status='paused', error='Another worker is finishing; resume shortly')
            return {'paused': True}
        extra = json.loads(job['extra'])
        if extra.get('auto') and not store.meta('refresh_hours', 6):
            with store.db:
                checkpoint(store, job, status='cancelled')
            return {'skipped': True}
        due = extra.get('retry_at', 0)
        if due > time.time():
            # Never occupy Stash's serial queue for a long Retry-After delay.
            with store.db:
                checkpoint(store, job, status='paused', error='Rate limited; resume after ' + datetime.fromtimestamp(due, timezone.utc).isoformat())
            return {'paused': True}
        with store.db:
            checkpoint(store, job, status='running', error=None)
        try:
            handler = {'updates': updates, 'full': catalog, 'new': catalog, 'sync': sync_library, 'thumbnails': thumbnails,
                       'rankings': rankings, 'whisparr': sync_wishlist}[job['kind']]
            done = handler(store, stash, job)
        except HTTPFailure as exc:
            retryable = exc.status in (0, 429) or exc.status >= 500
            attempts = extra.get('attempts', 0)+1
            delay = min(300, 2**min(attempts, 8)) + random.random()
            delay = max(delay, retry_seconds(exc.retry_after))
            extra.update(attempts=attempts, retry_at=time.time()+delay)
            if retryable and (attempts <= 2 or exc.status == 429 or extra.get('auto')):
                extra['deferred'] = True
                if extra.get('auto') and attempts > 2:
                    # Space unattended retries out even when no Retry-After was provided.
                    delay = max(delay, min(21600, 300 * 2**min(attempts-3, 7)))
                    extra['retry_at'] = time.time() + delay
            retry_automatically = retryable and attempts <= 2 and delay <= 5
            with store.db:
                checkpoint(store, job, status='queued' if retry_automatically else ('paused' if retryable else 'error'), error=str(exc) + ('; backoff until ' + datetime.fromtimestamp(extra['retry_at'], timezone.utc).isoformat() if retryable else ''), extra=encode(extra))
            if retry_automatically:
                time.sleep(delay)
                schedule(store, stash, job)
            return {'error': str(exc)}
        except Exception as exc:
            with store.db:
                # A cancellation token change must not be overwritten by an error.
                store.db.execute("UPDATE jobs SET status='error',error=?,touched=? WHERE id=? AND token=?", (str(exc)[:600], time.time(), ident, token))
            return {'error': str(exc)}
        progress_rate(store, job)
        current = store.one('SELECT * FROM jobs WHERE id=?', (ident,))
        if not done and current and current['token'] == token and current['status'] == 'running':
            extra = json.loads(current['extra'])
            extra.pop('deferred', None)
            extra.pop('attempts', None)
            extra.pop('retry_at', None)
            with store.db:
                checkpoint(store, job, status='queued', extra=encode(extra))
            current['status'] = 'queued'
            schedule(store, stash, current)
    return {'ok': True}
