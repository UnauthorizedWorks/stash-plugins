#!/usr/bin/env python3
"""Stash raw-plugin entry point. stdout is reserved for a single result."""
import fcntl
import json
import shutil
import sys
import time
import uuid
from pathlib import Path
from clients import Stash
from jobs import schedule, tick
from store import Store, encode, endpoint, source_key

ROOT = Path(__file__).resolve().parent.parent


def source_list(store, stash, refresh):
    if refresh:
        # Only tracker setup needs current Stash settings. Keep older sources for cached scenes.
        sources = []
        for box in stash.boxes():
            url = endpoint(box['endpoint'])
            sources.append({'id': source_key(url), 'name': box.get('name') or url, 'endpoint': url})
        with store.db:
            store.db.executemany('INSERT INTO sources(id,endpoint,name) VALUES (:id,:endpoint,:name) ON CONFLICT(id) DO UPDATE SET name=excluded.name', sources)
    else:
        sources = store.rows('SELECT id,name,endpoint FROM sources')
    return sorted(sources, key=lambda b: ('stashdb.org' not in b['endpoint'], b['name']))


def bootstrap(store, stash, refresh_sources=True, include_counts=True):
    sources = source_list(store, stash, refresh_sources)
    trackers = store.rows('SELECT * FROM trackers ORDER BY name COLLATE NOCASE')
    for tracker in trackers:
        if include_counts:
            tracker['counters'] = store.counters(tracker['id'])
        snapshot = store.meta('rankings:'+tracker['id'], {})
        tracker['rankings_updated'] = snapshot.get('updated')
        tracker['ranking_modes'] = list(snapshot.get('ranks', {}))
    views = store.rows('SELECT * FROM views ORDER BY name COLLATE NOCASE')
    folders = store.meta('view_folders', [])
    locations = store.meta('view_locations', {})
    for view in views:
        view['folder'] = locations.get(view['id'])
        view['filters'] = json.loads(view['filters'])
        if include_counts:
            view['counters'] = store.counters(view['tracker'], view['filters'])
    result = {'sources': sources, 'trackers': trackers, 'views': views, 'folders': folders,
              'jobs': job_status(store), 'library_synced': store.meta('library_synced'),
              'quiesced': store.meta('quiesced', False), 'request_interval': store.meta('request_interval', 1)}
    if include_counts:
        result['image_errors'] = store.one("SELECT COUNT(*) n FROM scenes WHERE image_error IS NOT NULL AND image_error!='outdated'")['n']
    else:
        result['counts_pending'] = True
    return result


def job_status(store):
    # Worker tokens and checkpoints (including entire ranking maps) stay in SQLite.
    rows = store.rows('''SELECT id,kind,tracker,status,processed,total,started,touched,error
                         FROM jobs ORDER BY started DESC LIMIT 100''')
    for job in rows:
        activity = store.meta('activity:' + job['id'], {})
        job['activity'] = activity.get('message') if job['status'] == 'running' else {'queued':'Waiting for Stash task queue', 'paused':'Paused', 'done':'Complete', 'cancelled':'Cancelled', 'error':'Needs attention'}.get(job['status'])
        rate = activity.get('seconds_per_item')
        job['eta_seconds'] = round((job['total']-job['processed'])*rate) if rate and job['total'] > job['processed'] and job['status'] in ('queued','running') else None
        job['activity_at'] = activity.get('at', job['touched'])
    return rows


def dispatch(store, stash, args):
    op = args.get('op', 'bootstrap')
    if op == 'tick':
        return tick(store, stash, args.get('job'), args.get('token'))
    if op == 'jobs':
        return job_status(store)
    if op == 'dashboard':
        return bootstrap(store, stash, refresh_sources=False, include_counts=args.get('include_counts', True))
    if op == 'sources':
        return source_list(store, stash, True)
    if op == 'bootstrap':
        return bootstrap(store, stash)
    if op == 'search_library':
        return stash.search('studio' if args.get('kind') == 'studio' else 'performer', str(args.get('search', ''))[:200])
    if op == 'add_tracker':
        if store.meta('quiesced', False):
            raise ValueError('Plugin is prepared for removal; reset to use it again')
        kind = args.get('kind')
        if kind not in ('performer', 'studio'):
            raise ValueError('Choose a performer or studio')
        source = store.one('SELECT * FROM sources WHERE id=?', (args.get('source'),))
        if not source:
            raise ValueError('Choose a configured source')
        entity = stash.entity(kind, str(args['local_id']))
        ids = [s['stash_id'] for s in (entity or {}).get('stash_ids', []) if endpoint(s['endpoint']) == source['endpoint']]
        if not ids:
            raise ValueError('Add a StashBox ID to this entity in Stash first')
        remote_id = args.get('remote_id') or ids[0]
        if remote_id not in ids:
            raise ValueError('Remote ID is not mapped to this library entity')
        ident = str(uuid.uuid4())
        with store.db:
            store.db.execute('INSERT INTO trackers(id,source,kind,remote_id,local_id,name,descendants) VALUES (?,?,?,?,?,?,?)', (ident, source['id'], kind, remote_id, entity['id'], entity['name'], int(bool(args.get('descendants', True)))))
        job = store.new_job('full', ident, source['id'])
        schedule(store, stash, job)
        return {'id': ident}
    if op == 'browse':
        result = store.list_scenes(args['tracker'], args.get('filters'), args.get('page', 1), args.get('sort', 'date'), args.get('page_size', 25), args.get('direction'))
        if args.get('include_facets', False) and args['tracker'] != '@wishlist':
            result['facets'] = store.facets(args['tracker'])
        return result
    if op == 'scenes':
        return store.list_scenes(args['tracker'], args.get('filters'), args.get('page', 1), args.get('sort', 'date'), args.get('page_size', 25), args.get('direction'))
    if op == 'facets':
        return store.facets(args['tracker'], args.get('filters'))
    if op == 'review_preview':
        return {'count': store.review_count(args['tracker'], args.get('filters'))}
    if op == 'review_wishlist':
        return {'changed':store.review_items(args.get('items'),args['preference'])}
    if op == 'review':
        if args.get('ids') is None and not args.get('confirmed'):
            raise ValueError('Confirm apply-to-all first')
        return {'changed': store.review(args['tracker'], args.get('filters'), args.get('ids'), args['preference'], args.get('expected_count'))}
    if op in ('create_folder', 'rename_folder', 'delete_folder', 'move_view'):
        with store.db:
            store.db.execute('BEGIN IMMEDIATE')
            folders = store.meta('view_folders', [])
            locations = store.meta('view_locations', {})
            ident = args.get('id')
            if op == 'move_view':
                if not store.one('SELECT id FROM views WHERE id=?', (ident,)):
                    raise ValueError('Saved view no longer exists')
                target = args.get('folder') or None
                if target and not any(f['id'] == target for f in folders):
                    raise ValueError('Folder no longer exists')
                if target:
                    locations[ident] = target
                else:
                    locations.pop(ident, None)
            elif op == 'create_folder':
                name = str(args.get('name', '')).strip()[:120]
                if not name:
                    raise ValueError('Folder needs a name')
                ident = str(uuid.uuid4())
                folders.append({'id':ident,'name':name})
            else:
                folder = next((f for f in folders if f['id'] == ident), None)
                if not folder:
                    raise ValueError('Folder no longer exists')
                if op == 'rename_folder':
                    name = str(args.get('name', '')).strip()[:120]
                    if not name:
                        raise ValueError('Folder needs a name')
                    folder['name'] = name
                else:
                    folders = [f for f in folders if f['id'] != ident]
                    locations = {v:f for v,f in locations.items() if f != ident}
            store.set_meta('view_folders', folders)
            store.set_meta('view_locations', locations)
        return {'id':ident}
    if op == 'save_view':
        store.tracker(args['tracker'])
        name = str(args.get('name', '')).strip()[:120]
        if not name:
            raise ValueError('A view needs a name')
        ident = args.get('id') or str(uuid.uuid4())
        with store.db:
            store.db.execute('INSERT INTO views VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,filters=excluded.filters', (ident, args['tracker'], name, encode(store.filters(args.get('filters')))))
        return {'id': ident}
    if op == 'rename_view':
        name=str(args.get('name','')).strip()[:120]
        if not name:
            raise ValueError('A view needs a name')
        with store.db:
            changed=store.db.execute('UPDATE views SET name=? WHERE id=?',(name,args['id'])).rowcount
        if not changed:
            raise ValueError('Saved view no longer exists')
        return {'ok':True}
    if op == 'delete_view':
        with store.db:
            store.db.execute('DELETE FROM views WHERE id=?', (args['id'],))
        return {'ok': True}
    if op == 'rename_tracker':
        name = str(args.get('name', '')).strip()[:120]
        if not name:
            raise ValueError('Name cannot be empty')
        with store.db:
            store.db.execute('UPDATE trackers SET name=? WHERE id=?', (name, args['id']))
        return {'ok': True}
    if op == 'remove_tracker':
        if not args.get('confirmed'):
            raise ValueError('Confirm tracker and dependent view removal')
        with store.db:
            store.db.execute("UPDATE jobs SET status='cancelled',token=? WHERE tracker=? AND status!='done'", (str(uuid.uuid4()), args['id']))
            store.db.execute('DELETE FROM trackers WHERE id=?', (args['id'],))
        return {'ok': True}
    if op == 'start_job':
        if store.meta('quiesced', False):
            raise ValueError('Plugin is prepared for removal')
        kind = args['kind']
        if kind not in ('sync', 'full', 'new', 'thumbnails', 'rankings'):
            raise ValueError('Unknown job type')
        tracker = store.tracker(args['tracker']) if kind != 'sync' else None
        if kind == 'new' and not tracker['complete']:
            raise ValueError('Finish the initial full import first')
        if kind == 'thumbnails':
            with store.db:
                store.db.execute("UPDATE scenes SET image_error=CASE WHEN thumbnail IS NOT NULL AND image_error IS NOT NULL THEN 'outdated' ELSE NULL END WHERE (source,id) IN (SELECT source,scene FROM memberships WHERE tracker=?)", (tracker['id'],))
        job = store.new_job(kind, tracker['id'] if tracker else None, tracker['source'] if tracker else None)
        schedule(store, stash, job)
        return {'id': job['id']}
    if op == 'cancel_thumbnail_jobs':
        with store.db:
            # Also block auto-queueing by any pre-update worker still in flight.
            store.set_meta('images_cleared', True)
            result = store.db.execute("UPDATE jobs SET status='cancelled',token=?,touched=? WHERE kind='thumbnails' AND status IN ('queued','running','paused','error')", (str(uuid.uuid4()), time.time()))
        return {'cancelled': result.rowcount}
    if op == 'control_job':
        job = store.one('SELECT * FROM jobs WHERE id=?', (args['id'],))
        if not job or job['status'] in ('done', 'cancelled'):
            raise ValueError('Job is no longer active')
        action = args.get('action')
        if action not in ('pause', 'resume', 'cancel'):
            raise ValueError('Invalid job action')
        if action == 'resume' and store.meta('quiesced', False):
            raise ValueError('Plugin is prepared for removal')
        extra = json.loads(job['extra'])
        if action == 'resume' and extra.get('retry_at', 0) > time.time():
            raise ValueError('Remote backoff is still active; resume after the displayed time')
        status = {'pause': 'paused', 'resume': 'queued', 'cancel': 'cancelled'}[action]
        token = str(uuid.uuid4())
        with store.db:
            # Replay the last page on resume to overlap offset boundaries.
            page = max(1, job['page']-1) if action == 'resume' and job['kind'] in ('full', 'new') else job['page']
            store.db.execute('UPDATE jobs SET status=?,token=?,page=?,touched=?,error=NULL WHERE id=?', (status, token, page, time.time(), job['id']))
            if action == 'resume':
                progress = store.meta('activity:' + job['id'], {})
                progress['progress_at'] = time.time()
                store.set_meta('activity:' + job['id'], progress)
            if action == 'cancel':
                store.db.execute('DELETE FROM sync_stage WHERE job=?', (job['id'],))
        if action == 'resume':
            schedule(store, stash, {**job, 'token': token})
        return {'ok': True}
    if op == 'settings':
        interval = float(args.get('request_interval', 1))
        if not 1 <= interval <= 60:
            raise ValueError('Request interval must be between 1 and 60 seconds')
        with store.db:
            store.set_meta('request_interval', interval)
        return {'ok': True}
    if op == 'cleanup_preview':
        return store.one('SELECT COUNT(*) scenes,COALESCE(SUM(thumbnail IS NOT NULL),0) thumbnails FROM scenes s WHERE NOT EXISTS(SELECT 1 FROM memberships m WHERE m.source=s.source AND m.scene=s.id)')
    if op in ('cleanup', 'clear_thumbnails', 'reset', 'quiesce'):
        if not args.get('confirmed'):
            raise ValueError('Explicit confirmation is required')
        if op == 'cleanup':
            orphaned = store.rows('SELECT thumbnail FROM scenes s WHERE NOT EXISTS(SELECT 1 FROM memberships m WHERE m.source=s.source AND m.scene=s.id)')
            with store.db:
                store.db.execute('DELETE FROM scenes WHERE NOT EXISTS(SELECT 1 FROM memberships m WHERE m.source=scenes.source AND m.scene=scenes.id)')
            for row in orphaned:
                if row['thumbnail']:
                    (store.data / 'thumbnails' / row['thumbnail']).unlink(missing_ok=True)
            return {'removed': len(orphaned)}
        if op == 'quiesce':
            with store.db:
                store.set_meta('quiesced', True)
                store.db.execute("UPDATE jobs SET token=?,status='cancelled' WHERE status!='done'", (str(uuid.uuid4()),))
            return {'ok': True, 'message': 'No plugin work can restart. Remove this plugin directory and reload plugins.'}
        if op == 'clear_thumbnails':
            with store.db:
                store.db.execute("UPDATE jobs SET token=?,status='cancelled' WHERE kind='thumbnails' AND status!='done'", (str(uuid.uuid4()),))
                store.db.execute('UPDATE scenes SET thumbnail=NULL,image_error=NULL')
                # Prevent in-progress catalog imports from refilling the cache.
                store.set_meta('images_cleared', True)
            shutil.rmtree(store.data / 'thumbnails')
            (store.data / 'thumbnails').mkdir()
            for part in (store.data / 'tmp').glob('*.part'):
                part.unlink(missing_ok=True)
            return {'ok': True}
        store.db.close()
        shutil.rmtree(store.data)
        return {'ok': True}
    raise ValueError('Unknown Completionist operation')


def run(fragment, root=ROOT):
    args = fragment.get('args') or {}
    op = args.get('op', 'bootstrap')
    root = Path(root)
    # Tick must never create storage after reset/removal.
    if op == 'tick' and not (root / 'data/completionist.sqlite3').exists():
        return {'skipped': True}
    exclusive = op in ('reset', 'quiesce', 'clear_thumbnails', 'cleanup')
    with (root / '.runtime.lock').open('a') as lifecycle:
        fcntl.flock(lifecycle, fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH)
        if op == 'tick' and not (root / 'data/completionist.sqlite3').exists():
            return {'skipped': True}
        store = Store(root, create=op != 'tick')
        try:
            return dispatch(store, Stash(fragment), args)
        finally:
            store.db.close()


if __name__ == '__main__':
    try:
        result = run(json.load(sys.stdin))
        print(json.dumps({'output': result}, ensure_ascii=False))
    except Exception as exc:
        # Never print connection fragments, credential-bearing requests, or traceback locals.
        print(json.dumps({'output': {'error': str(exc)[:800]}}, ensure_ascii=False))
