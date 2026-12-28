"""Coalesce incremental checks and stop at the previous successful scan."""

from collections import defaultdict
from datetime import datetime, timezone
import json
import time
import uuid

from remote import box_for, capabilities
from store import encode

WORKER = str(uuid.uuid4())
INTERVALS = (0, 1, 3, 6, 12, 24)
ACTIVE = "status IN ('queued','running','paused','error')"


def pending(store, source):
    return {
        tracker: job['id']
        for job in store.rows(
            f"SELECT id,extra FROM jobs WHERE kind='updates' AND source=? AND {ACTIVE}", (source,)
        )
        for group in json.loads(job['extra'])['groups']
        for tracker in group
    }


def groups_for(trackers):
    buckets = defaultdict(list)
    for t in trackers:
        # parentStudio takes a single ID. INCLUDES matches any ID in one kind.
        key = t['id'] if t['kind'] == 'studio' and t['descendants'] else t['kind']
        buckets[key].append(t['id'])
    return [ids[i : i + 10] for ids in buckets.values() for i in range(0, len(ids), 10)]


def check(store, stash, automatic=False, tracker=None, visiting=False):
    from jobs import schedule

    jobs, existing = [], set()
    with store.db:
        store.db.execute('BEGIN IMMEDIATE')
        hours = store.meta('refresh_hours', 6)
        if store.meta('quiesced', False) or (automatic and not hours):
            return {}
        due = time.time() - hours * 3600 if automatic else time.time()
        by_source = defaultdict(list)
        for t in store.rows(
            f"""SELECT id,source,kind,descendants FROM trackers t
                WHERE complete AND COALESCE(refreshed,0)<=? AND (? IS NULL OR id=?)
                AND NOT EXISTS(SELECT 1 FROM jobs WHERE tracker=t.id AND kind IN ('full','new') AND {ACTIVE})
                ORDER BY refreshed,id""",
            (due, tracker, tracker),
        ):
            by_source[t['source']].append(t)
        for source, candidates in by_source.items():
            busy = pending(store, source)
            existing.update(busy[t['id']] for t in candidates if t['id'] in busy)
            if automatic and (
                store.meta('pause:' + source, 0) > time.time()
                or store.one(
                    "SELECT 1 FROM jobs WHERE source=? AND kind='updates' AND status IN ('queued','running')",
                    (source,),
                )
            ):
                continue
            groups = groups_for([t for t in candidates if t['id'] not in busy])
            if groups:
                # Stagger background work across ticks. An explicit check may
                # cover every remaining group, without duplicating active work.
                jobs.append(
                    store.insert_job(
                        'updates',
                        source=source,
                        extra={
                            'groups': groups[:1] if automatic and not visiting else groups,
                            'auto': automatic,
                            'worker': WORKER,
                        },
                    )
                )
    for job in jobs:
        schedule(store, stash, job)
    ids = [job['id'] for job in jobs] + sorted(existing)
    return {'id': ids[0] if ids else None, 'jobs': ids}


def timestamp(value):
    try:
        dt = datetime.fromisoformat((value or '').replace('Z', '+00:00'))
        if dt.tzinfo:
            return dt.timestamp()
    except (ValueError, TypeError):
        pass
    raise ValueError('Missing source update times. Use a full catalog refresh.')


def updates(store, stash, job):
    from jobs import checkpoint, activity, in_scope

    extra = json.loads(job['extra'])
    groups = extra['groups']
    ids = groups[0]
    trackers = store.rows(
        'SELECT * FROM trackers WHERE source=? AND id IN (' + ','.join('?' for _ in ids) + ')',
        [job['source'], *ids],
    )
    scenes = []
    finished = True
    if trackers:
        source = job['source']
        box = box_for(store, stash, source)
        caps = capabilities(store, source, box)
        if 'UPDATED_AT' not in caps['sorts'] or 'updated' not in caps['fields']:
            raise ValueError('Source lacks update ordering. Use a full catalog refresh.')
        since = min(t['refreshed'] or timestamp(t['watermark']) for t in trackers) - 300
        filters = dict(page=job['page'], per_page=100, sort='UPDATED_AT', direction='DESC')
        first = trackers[0]
        if first['kind'] == 'studio' and first['descendants']:
            if 'parentStudio' not in caps['inputs']:
                raise ValueError('This source cannot include child studios.')
            filters['parentStudio'] = first['remote_id']
        else:
            filters[first['kind'] + 's'] = dict(value=[t['remote_id'] for t in trackers], modifier='INCLUDES')
        activity(store, job, f'Checking {len(trackers)} tracker(s), page {job["page"]}')
        result = box.query_scenes(filters, caps)
        scenes = result['scenes']
        dates = [timestamp(s.get('updated')) for s in scenes]
        if dates != sorted(dates, reverse=True) or (dates and dates[0] > extra.get('oldest', float('inf'))):
            raise ValueError('Unstable update ordering. Retry the check later.')
        last = job['page'] * 100 >= result['count']
        expected = min(100, max(0, result['count'] - (job['page'] - 1) * 100))
        if len(scenes) != expected:
            raise ValueError('Incomplete remote page. Retry the check later.')
        finished = last or bool(dates and dates[-1] < since)
        if dates:
            extra['oldest'] = dates[-1]
    with store.db:
        store.db.execute('BEGIN IMMEDIATE')
        if not store.one(
            "SELECT 1 FROM jobs WHERE id=? AND token=? AND status='running'", (job['id'], job['token'])
        ):
            return True
        for t in trackers:
            if not store.one('SELECT 1 FROM trackers WHERE id=?', (t['id'],)):
                continue
            store.ingest(t, job['id'], [s for s in scenes if in_scope(s, t)])
            if finished:
                # Anchor the next scan to the start, covering arrivals while paging.
                watermark = datetime.fromtimestamp(job['started'], timezone.utc).isoformat()
                store.set_meta('check:' + t['id'], time.time())
                store.db.execute(
                    'UPDATE trackers SET refreshed=?,watermark=? WHERE id=?',
                    (job['started'], watermark, t['id']),
                )
        if finished:
            groups.pop(0)
            extra.pop('oldest', None)
        exhausted = not finished and job['page'] % 5 == 0
        checkpoint(
            store,
            job,
            extra=encode(extra),
            processed=job['processed'] + len(scenes),
            page=1 if finished else job['page'] + 1,
            status='done' if not groups else ('paused' if exhausted else 'running'),
            error='Reached the 500-scene check limit. Resume to continue.' if exhausted else None,
        )
    return not groups or exhausted
