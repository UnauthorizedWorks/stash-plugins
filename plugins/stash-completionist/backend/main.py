#!/usr/bin/env python3
"""Stash raw-plugin entry point. stdout is reserved for a single result."""
import fcntl
import json
import shutil
import sys
import time
import uuid
from pathlib import Path
import explore
import profiles
import maintenance
import refresh
import scheduler
from clients import Stash
from jobs import schedule, tick
from logos import studio_logos
from store import Store, encode, endpoint, source_key, PREDICATES, restricts_groups, scene_grouping
import whisparr_sync

# Optional lifecycle hooks used by the shared worker.
background_active = scheduler.active
shutdown = scheduler.shutdown
ROOT = Path(__file__).resolve().parent.parent


def source_list(store, stash, refresh):
    if refresh:
        # Tracker setup and Explore need current settings. Keep older sources for cached scenes.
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
    capabilities = {s['id']: json.loads(s['capabilities'] or '{}').get('fields', [])
                    for s in store.rows('SELECT id,capabilities FROM sources')}
    for source in sources:
        source['retry_at'] = store.meta('pause:' + source['id'], 0)
        source['fields'] = capabilities.get(source['id'], [])
    # Read job state before computing counts. A job that finishes during this
    # read must still be observed completing by the UI.
    jobs = job_status(store)
    synced = store.meta('library_synced')
    library_count = store.meta('library_scene_count')
    if synced and library_count is None:
        # Existing installations already recorded this total on each sync.
        last = store.one("SELECT total FROM jobs WHERE kind='sync' AND status='done' ORDER BY touched DESC LIMIT 1")
        library_count = last['total'] if last else None
    trackers = store.rows('SELECT * FROM trackers ORDER BY name COLLATE NOCASE')
    totals = {}
    for tracker in trackers:
        if include_counts:
            tracker['counters'] = totals[tracker['id']] = store.counters(tracker['id'])
        key = 'rankings:' + tracker['id']
        snapshot = store.meta('summary:' + key) or store.meta(key, {})
        tracker['catalog_updated'] = store.meta('catalog:' + tracker['id'])
        tracker['checked'] = store.meta('check:' + tracker['id'])
        tracker['rankings_updated'] = snapshot.get('updated')
        tracker['ranking_times'] = snapshot.get('times', {})
        tracker['ranking_modes'] = list(snapshot.get('ranks', {}))
    views = store.rows('SELECT * FROM views ORDER BY name COLLATE NOCASE')
    folders = store.meta('view_folders', [])
    locations = store.meta('view_locations', {})
    labels = {}
    tracker_sources = {t['id']: t['source'] for t in trackers}
    for view in views:
        view['folder'] = locations.get(view['id'])
        view['filters'] = json.loads(view['filters'])
        grouping = view['filters'].pop('grouping', None)
        if grouping:
            view['grouping'] = grouping
        # Chips are available before the deferred counters. Resolve just the
        # selected IDs once per source using the entities_filter index.
        source = tracker_sources.get(view['tracker'])
        for kind in ('performer', 'studio', 'tag'):
            for entity in view['filters'].get(kind, []) + view['filters'].get(kind + '_exclude', []):
                key = (source, kind, entity)
                if key not in labels:
                    row = store.one('SELECT name FROM entities WHERE source=? AND kind=? AND id=? LIMIT 1',
                                    (source, 'studio_tree' if kind == 'studio' else kind, entity))
                    labels[key] = row['name'] if row else ''
        if include_counts:
            # Status-only views have exactly the tracker's completion denominator.
            filtered = restricts_groups(grouping) or any(view['filters'].get(k) for k in PREDICATES)
            total = totals.get(view['tracker'])
            view['counters'] = store.counters(view['tracker'], view['filters'], grouping) if filtered or total is None else total
    result = {'sources': sources, 'trackers': trackers, 'views': views, 'folders': folders,
              'jobs': jobs, 'library_synced': synced, 'library_scene_count': library_count, 'library_latest': store.meta('library_latest'),
              'refresh_hours': store.meta('refresh_hours', 6), 'refresh_mode': scheduler.mode(),
              'quiesced': store.meta('quiesced', False), 'request_interval': store.meta('request_interval', 1)}
    result['filter_names'] = [[*key, value] for key, value in labels.items() if value]
    if include_counts:
        result['image_errors'] = store.one("SELECT COUNT(*) n FROM scenes WHERE image_error IS NOT NULL AND image_error!='outdated'")['n']
    else:
        result['counts_pending'] = True
    return result


def job_status(store):
    # Worker tokens and checkpoints (including entire ranking maps) stay in SQLite.
    rows = store.rows('''SELECT id,kind,tracker,status,processed,total,started,touched,error,value
                         FROM jobs LEFT JOIN meta ON key='activity:' || jobs.id
                         ORDER BY status IN ('done','cancelled'), touched DESC, id LIMIT 100''')
    for job in rows:
        activity = json.loads(job.pop('value') or '{}')
        if job['kind'] in ('whisparr', 'sync'):
            job['summary'] = activity.get('summary')
        job['activity'] = activity.get('message') if job['status'] == 'running' else {'queued':'Waiting for Stash task queue', 'paused':'Paused', 'done':'Complete', 'cancelled':'Cancelled', 'error':'Needs attention'}.get(job['status'])
        rate = activity.get('seconds_per_item')
        job['eta_seconds'] = round((job['total']-job['processed'])*rate) if rate and job['total'] > job['processed'] and job['status'] in ('queued','running') else None
        job['activity_at'] = activity.get('at', job['touched'])
    return rows


def set_location(locations, ident, target):
    if target:
        locations[ident] = target
    else:
        locations.pop(ident, None)


def dispatch(store, stash, args):
    op = args.get('op', 'bootstrap')
    if op == 'tick':
        return tick(store, stash, args.get('job'), args.get('token'))
    if op == 'wake':
        return scheduler.wake(store, stash)
    if op == 'diagnostics':
        return maintenance.diagnostics(store, scheduler.mode())
    if op == 'backups':
        return maintenance.snapshots(store)
    if op == 'backup':
        return {'id': maintenance.backup(store)}
    if op == 'restore':
        if args.get('confirmed') is not True:
            raise ValueError('Confirm the restore first.')
        saved = maintenance.restore(store, args.get('id'))
        shutdown()
        return {'safety_backup': saved}
    if op == 'limits':
        interval = store.meta('request_interval', 1)
        return [dict(id=s['id'],name=s['name'], retry_at=store.meta('pause:'+s['id'], 0),
                     rate=min(20, 60 // interval, store.meta('limit:'+s['id'], 20)))
                for s in source_list(store, stash, False)]
    if op == 'matches':
        return store.rows("""SELECT t.id,t.name FROM memberships m JOIN trackers t ON t.id=m.tracker
                             WHERE m.source=? AND m.scene=? ORDER BY t.name COLLATE NOCASE""",
                          (args['source'], args['id']))
    if op in ('explore', 'track_remote', 'search_remote', 'check_updates'):
        if store.meta('quiesced', False):
            raise ValueError('Plugin is prepared for removal')
        if op == 'check_updates':
            return refresh.check(store, stash)
        if op == 'search_remote':
            return profiles.search(store, stash, args)
        if op == 'track_remote':
            return profiles.track(store, stash, args)
        return explore.browse(store, stash, args)
    if op == 'jobs':
        return job_status(store)
    if op in ('whisparr_settings', 'whisparr_test', 'whisparr_save', 'whisparr_disconnect'):
        return whisparr_sync.configure(store, args)
    if op == 'dashboard':
        return bootstrap(store, stash, refresh_sources=False, include_counts=args.get('include_counts', True))
    if op == 'studio_logos':
        return studio_logos(store, stash, args.get('source'), args.get('ids'))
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
            children = int(kind == 'performer' or bool(args.get('descendants', True)))
            store.db.execute('BEGIN IMMEDIATE')
            prior = store.one('SELECT id,local_id FROM trackers WHERE source=? AND remote_id=? AND kind=? AND descendants=?',
                              (source['id'], remote_id, kind, children))
            if prior:
                if not prior['local_id']:
                    store.db.execute('UPDATE trackers SET local_id=? WHERE id=?', (entity['id'],prior['id']))
                return {'id': prior['id']}
            store.db.execute('INSERT INTO trackers(id,source,kind,remote_id,local_id,name,descendants) VALUES (?,?,?,?,?,?,?)', (ident, source['id'], kind, remote_id, entity['id'], entity['name'], children))
            job = store.insert_job('full', ident, source['id'], {'size':100})
        schedule(store, stash, job)
        return {'id': ident}
    if op in ('browse', 'scenes'):
        result = store.list_scenes(
            args['tracker'], args.get('filters'), args.get('page', 1), args.get('sort', 'date'),
            args.get('page_size', 25), args.get('direction'), group_by=args.get('group_by'),
            studio_search=args.get('studio_search', ''), studio_only=args.get('studio_only'),
            coappearance_search=args.get('coappearance_search', ''), coappearance_only=args.get('coappearance_only'),
            coappearance_genders=args.get('coappearance_genders'), folds=args.get('folds'))
        if op == 'browse' and args.get('include_facets') and args['tracker'] not in ('@wishlist', '@recent'):
            result['facets'] = store.facets(args['tracker'])
        return result
    if op == 'facets':
        return store.facets(args['tracker'], args.get('filters'), args.get('kind'))
    if op == 'match_count':
        return {'count': store.match_count(args['tracker'], args.get('filters'))}
    if op == 'review_preview':
        return {'count': store.review_count(args['tracker'], args.get('filters'))}
    if op in ('review', 'review_wishlist', 'review_explore'):
        preference = args['preference']
        additions = [] if preference == 'wishlisted' and (store.data / 'whisparr.json').exists() else None
        if op == 'review_explore':
            changed = explore.review(store, args, additions)
        elif op == 'review_wishlist':
            changed = store.review_items(args.get('items'), preference, additions)
        else:
            if args.get('ids') is None and not args.get('confirmed'):
                raise ValueError('Confirm apply-to-all first')
            changed = store.review(args['tracker'], args.get('filters'), args.get('ids'), preference,
                                   args.get('expected_count'), additions)
        if additions:
            try:
                whisparr_sync.enqueue(store, stash, additions)
            except Exception:
                # The review has committed. Do not roll back optimistic UI on a queue failure.
                return {'changed': changed, 'warning': 'Wishlist saved. Could not queue Whisparr sync.'}
        return {'changed': changed}
    if op in ('create_folder', 'rename_folder', 'delete_folder', 'move_view', 'move_items'):
        with store.db:
            store.db.execute('BEGIN IMMEDIATE')
            folders = store.meta('view_folders', [])
            locations = store.meta('view_locations', {})
            ident = args.get('id')
            by_id = {f['id']: f for f in folders}
            target = args.get('folder') or None
            if target and target not in by_id:
                raise ValueError('Folder no longer exists')
            if op in ('move_view', 'move_items'):
                views = [ident] if op == 'move_view' else args.get('views', [])
                moving = args.get('folders', [])
                if not isinstance(views, list) or not isinstance(moving, list) or not (views or moving):
                    raise ValueError('Empty selection')
                if not set(moving).issubset(by_id):
                    raise ValueError('Folder no longer exists')
                ancestor = target
                while ancestor:
                    if ancestor in moving:
                        raise ValueError('Cannot move a folder inside itself')
                    ancestor = by_id[ancestor].get('parent')
                for entry in moving:
                    by_id[entry]['parent'] = target
                for entry in views:
                    if not store.one('SELECT id FROM views WHERE id=?', (entry,)):
                        raise ValueError('View no longer exists')
                    set_location(locations, entry, target)
            elif op in ('create_folder', 'rename_folder'):
                name = str(args.get('name', '')).strip()[:120]
                if not name:
                    raise ValueError('Folder needs a name')
                if op == 'create_folder':
                    ident = str(uuid.uuid4())
                    folders.append({'id':ident,'name':name,'parent':target})
            if op in ('rename_folder', 'delete_folder'):
                folder = by_id.get(ident)
                if not folder:
                    raise ValueError('Folder no longer exists')
                if op == 'rename_folder':
                    folder['name'] = name
                else:
                    folders.remove(folder)
                    for child in folders:
                        if child.get('parent') == ident:
                            child['parent'] = folder.get('parent')
                    for key in list(locations):
                        if locations[key] == ident:
                            set_location(locations, key, folder.get('parent'))
            store.set_meta('view_folders', folders)
            store.set_meta('view_locations', locations)
        return {'id':ident, 'folders':folders, 'locations':locations}
    if op == 'save_view':
        store.tracker(args['tracker'])
        filters = store.filters(args.get('filters'))
        grouping = scene_grouping(args.get('grouping'))
        name = str(args.get('name', '')).strip()[:120]
        if not name:
            raise ValueError('A view needs a name')
        ident = args.get('id') or str(uuid.uuid4())
        with store.db:
            store.db.execute('BEGIN IMMEDIATE')
            if 'folder' in args:
                target = args['folder'] or None
                if target and not any(f['id'] == target for f in store.meta('view_folders', [])):
                    raise ValueError('Folder no longer exists')
                locations = store.meta('view_locations', {})
                set_location(locations, ident, target)
                store.set_meta('view_locations', locations)
            # Keep layout in the existing view document. Older clients omit the
            # field, while an explicit null restores the ungrouped layout.
            if args.get('id') and 'grouping' not in args:
                previous = store.one('SELECT filters FROM views WHERE id=?', (ident,))
                if previous:
                    grouping = json.loads(previous['filters']).get('grouping')
            if grouping:
                filters['grouping'] = grouping
            store.db.execute('INSERT INTO views VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,filters=excluded.filters', (ident, args['tracker'], name, encode(filters)))
        return {'id': ident}
    if op in ('rename_view', 'rename_tracker'):
        name = str(args.get('name', '')).strip()[:120]
        if not name:
            raise ValueError('Name cannot be empty')
        table = 'views' if op == 'rename_view' else 'trackers'
        with store.db:
            changed = store.db.execute(f'UPDATE {table} SET name=? WHERE id=?', (name, args['id'])).rowcount
        if not changed and op == 'rename_view':
            raise ValueError('View no longer exists')
        return {'ok': True}
    if op == 'delete_view':
        with store.db:
            store.db.execute('DELETE FROM views WHERE id=?', (args['id'],))
            locations = store.meta('view_locations', {})
            locations.pop(args['id'], None)
            store.set_meta('view_locations', locations)
        return {'ok': True}
    if op == 'remove_tracker':
        if not args.get('confirmed'):
            raise ValueError('Confirm tracker and dependent view removal')
        with store.db:
            store.db.execute("UPDATE jobs SET status='cancelled',token=? WHERE tracker=? AND status!='done'", (str(uuid.uuid4()), args['id']))
            locations = store.meta('view_locations', {})
            for row in store.rows('SELECT id FROM views WHERE tracker=?', (args['id'],)):
                locations.pop(row['id'], None)
            store.set_meta('view_locations', locations)
            store.db.execute('DELETE FROM trackers WHERE id=?', (args['id'],))
            store.db.execute("DELETE FROM meta WHERE key IN ('rankings:' || ?, 'summary:rankings:' || ?, 'catalog:' || ?, 'check:' || ?)", (args['id'],) * 4)
        if not store.one('SELECT 1 FROM trackers'):
            shutdown()
        return {'ok': True}
    if op == 'start_job':
        if store.meta('quiesced', False):
            raise ValueError('Plugin is prepared for removal')
        kind = args['kind']
        if kind == 'whisparr':
            return whisparr_sync.enqueue(store, stash)
        if kind not in ('sync', 'full', 'new', 'thumbnails', 'rankings'):
            raise ValueError('Unknown job type')
        tracker = store.tracker(args['tracker']) if kind != 'sync' else None
        if kind == 'new' and not tracker['complete']:
            raise ValueError('Finish the initial full import first')
        if kind == 'thumbnails':
            with store.db:
                store.db.execute("UPDATE scenes SET image_error=CASE WHEN thumbnail IS NOT NULL AND image_error IS NOT NULL THEN 'outdated' ELSE NULL END WHERE (source,id) IN (SELECT source,scene FROM memberships WHERE tracker=?)", (tracker['id'],))
        if kind == 'new':
            return refresh.check(store, stash, tracker=tracker['id'])
        ident = tracker['id'] if tracker else None
        mode = args.get('mode') if kind == 'rankings' else None
        with store.db:
            store.db.execute('BEGIN IMMEDIATE')
            if kind == 'full' and ident in refresh.pending(store, tracker['source']):
                raise ValueError('Finish or cancel the pending update first.')
            active = store.one("SELECT id,extra FROM jobs WHERE kind=? AND tracker IS ? AND status IN ('queued','running')", (kind, ident))
            if active:
                if kind == 'rankings':
                    requested = json.loads(active['extra'])
                    if requested.get('mode') and requested['mode'] != mode:
                        # Leave the in-flight worker's page checkpoint untouched.
                        other = mode or ('popularity' if requested['mode'] == 'trending' else 'trending')
                        store.set_meta('also:' + active['id'], other)
                return {'id':active['id']}
            if mode:
                if mode not in ('trending','popularity'):
                    raise ValueError('Invalid ranking')
                snapshot = store.meta('summary:rankings:' + ident, {})
                then = snapshot.get('times', {}).get(mode, 0)
                if then > time.time() - (3600 if mode == 'trending' else 86400):
                    return {'cached': True}
            options = {'size':100} if kind == 'full' else ({'mode':mode} if mode else {})
            job = store.insert_job(kind, ident, tracker['source'] if tracker else None, options)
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
        if action == 'resume' and max(extra.get('retry_at', 0), store.meta('pause:'+(job['source'] or ''), 0)) > time.time():
            raise ValueError('Remote backoff is still active; resume after the displayed time')
        status = {'pause': 'paused', 'resume': 'queued', 'cancel': 'cancelled'}[action]
        token = str(uuid.uuid4())
        with store.db:
            # Replay the last page on resume to overlap offset boundaries.
            page = max(1, job['page']-1) if action == 'resume' and job['kind'] in ('full', 'new') else job['page']
            changed = store.db.execute("""UPDATE jobs SET status=?,token=?,page=?,touched=?,error=NULL
                WHERE id=? AND token=? AND status NOT IN ('done','cancelled')""",
                (status, token, page, time.time(), job['id'], job['token']))
            if not changed.rowcount:
                raise ValueError('Job is no longer active')
            if action == 'resume':
                progress = store.meta('activity:' + job['id'], {})
                progress['progress_at'] = time.time()
                store.set_meta('activity:' + job['id'], progress)
            if action in ('cancel','pause'):
                store.db.execute("UPDATE jobs SET extra=json_remove(extra,'$.deferred') WHERE id=?", (job['id'],))
            if action == 'cancel':
                store.db.execute('DELETE FROM meta WHERE key=?', ('also:'+job['id'],))
                store.db.execute('DELETE FROM sync_stage WHERE job=?', (job['id'],))
                if job['kind'] == 'whisparr':
                    store.db.execute('DELETE FROM whisparr_queue')
        if action == 'resume':
            schedule(store, stash, {**job, 'token': token})
        return {'ok': True}
    if op == 'settings':
        hours = args.get('refresh_hours', store.meta('refresh_hours', 6))
        if hours not in refresh.INTERVALS:
            raise ValueError('Choose a supported refresh interval')
        interval = float(args.get('request_interval', store.meta('request_interval', 1)))
        if not 1 <= interval <= 60:
            raise ValueError('Request interval must be between 1 and 60 seconds')
        with store.db:
            store.set_meta('request_interval', interval)
            store.set_meta('refresh_hours', hours)
            if not hours:
                store.db.execute("""UPDATE jobs SET status='cancelled',token=? WHERE kind='updates'
                    AND status NOT IN ('cancelled','done') AND json_extract(extra,'$.auto')""", (str(uuid.uuid4()),))
        if not hours:
            shutdown()
        elif 'refresh_hours' in args:
            scheduler.wake(store, stash)
        return {'ok': True}
    if op == 'cleanup_preview':
        return store.one('SELECT COUNT(*) scenes,COALESCE(SUM(thumbnail IS NOT NULL),0) thumbnails FROM scenes s WHERE preference=\'unreviewed\' AND NOT EXISTS(SELECT 1 FROM memberships m WHERE m.source=s.source AND m.scene=s.id)')
    if op in ('cleanup', 'clear_thumbnails', 'reset', 'quiesce'):
        if not args.get('confirmed'):
            raise ValueError('Explicit confirmation is required')
        if op == 'cleanup':
            orphaned = store.rows('SELECT thumbnail FROM scenes s WHERE preference=\'unreviewed\' AND NOT EXISTS(SELECT 1 FROM memberships m WHERE m.source=s.source AND m.scene=s.id)')
            with store.db:
                store.db.execute('DELETE FROM browse_cache')
                store.db.execute('DELETE FROM scenes WHERE preference=\'unreviewed\' AND NOT EXISTS(SELECT 1 FROM memberships m WHERE m.source=scenes.source AND m.scene=scenes.id)')
            for row in orphaned:
                if row['thumbnail']:
                    (store.data / 'thumbnails' / row['thumbnail']).unlink(missing_ok=True)
            return {'removed': len(orphaned)}
        if op in ('quiesce', 'reset'):
            shutdown()
        if op == 'quiesce':
            with store.db:
                store.set_meta('quiesced', True)
                store.db.execute("UPDATE jobs SET token=?,status='cancelled' WHERE status!='done'", (str(uuid.uuid4()),))
            return {'ok': True, 'message': 'No plugin work can restart. Remove this plugin directory and reload plugins.'}
        if op == 'clear_thumbnails':
            with store.db:
                store.db.execute("UPDATE jobs SET token=?,status='cancelled' WHERE kind='thumbnails' AND status!='done'", (str(uuid.uuid4()),))
                store.db.execute('UPDATE scenes SET thumbnail=NULL,image_error=NULL')
                store.db.execute("DELETE FROM meta WHERE key GLOB 'studio-logo:*'")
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
    # Late background requests must never create storage after reset/removal.
    background = op in ('tick', 'studio_logos', 'wake')
    if background and not (root / 'data/completionist.sqlite3').exists():
        return {'skipped': True}
    exclusive = op in ('backup', 'restore', 'reset', 'quiesce', 'clear_thumbnails', 'cleanup', 'settings')
    with (root / '.runtime.lock').open('a') as lifecycle:
        fcntl.flock(lifecycle, fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH)
        if background and not (root / 'data/completionist.sqlite3').exists():
            return {'skipped': True}
        store = Store(root, create=not background)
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
