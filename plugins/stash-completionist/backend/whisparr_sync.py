"""One-way wishlist jobs. Never send another StashBox's IDs to Whisparr."""
import re
import time
import uuid

from clients import HTTPFailure
from jobs import activity, checkpoint, schedule
from store import OWNED, source_key
from whisparr import Whisparr, connection, public_config, read_config, validated_config, write_config

STASHDB = source_key('https://stashdb.org/graphql')
SCENE_ID = re.compile(r'[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}')
ACTIVE = "kind='whisparr' AND status IN ('queued','running','paused','error')"
BATCH = 10


def ensure_queue(store):
    # Keep dashboard and settings reads free of integration schema changes.
    store.db.execute("""CREATE TABLE IF NOT EXISTS whisparr_queue(
        source TEXT NOT NULL, scene TEXT NOT NULL, PRIMARY KEY(source,scene))""")


def wishlist(store):
    sql, args, _ = store.matches('@wishlist', {})
    return store.db.execute(f'SELECT source,id FROM ({sql}) WHERE source=?', [*args, STASHDB])


def settings(store):
    count = sum(1 for row in wishlist(store) if SCENE_ID.fullmatch(row['id'])) if store.meta('library_synced') else 0
    config = read_config(store)
    return {'config': public_config(config), 'options': config and config['options'], 'eligible': count}


def configure(store, args):
    op = args['op']
    if op == 'whisparr_settings':
        return settings(store)
    if op == 'whisparr_test':
        return Whisparr(connection(store, args)).options()
    if op == 'whisparr_disconnect':
        if not args.get('confirmed'):
            raise ValueError('Confirm disconnection first.')
        config = None
    else:
        config = validated_config(store, args)
    with store.db:
        store.db.execute('BEGIN IMMEDIATE')
        if config and store.meta('quiesced', False):
            raise ValueError('Plugin is prepared for removal.')
        # Pending work must never switch destinations or start searching unexpectedly.
        store.db.execute(f"UPDATE jobs SET status='cancelled',token=?,touched=? WHERE {ACTIVE}",
                         (str(uuid.uuid4()), time.time()))
        ensure_queue(store)
        store.db.execute('DELETE FROM whisparr_queue')
        write_config(store, config)
    return settings(store)


def enqueue(store, stash, additions=None):
    manual = additions is None
    with store.db:
        store.db.execute('BEGIN IMMEDIATE')
        config = read_config(store)
        if not config or store.meta('quiesced', False):
            if manual:
                raise ValueError('Connect Whisparr in Completionist settings first.')
            return
        # No availability rows before the first sync means unknown, not missing.
        if not store.meta('library_synced'):
            if manual:
                raise ValueError('Sync your Stash library before sending the wishlist to Whisparr.')
            return
        if not manual and not config['auto']:
            return
        job = store.one(f'SELECT id FROM jobs WHERE {ACTIVE}')
        if job and manual:
            raise ValueError('A Whisparr sync is pending. Resume or cancel it in Library activity.')
        ensure_queue(store)
        scenes = wishlist(store) if manual else additions
        inserted = store.db.executemany('INSERT OR IGNORE INTO whisparr_queue VALUES (?,?)',
            ((source, ident) for source, ident in scenes if source == STASHDB and SCENE_ID.fullmatch(ident)))
        if not inserted.rowcount:
            if manual:
                raise ValueError('No missing StashDB scenes on the wishlist.')
            return
        if job:
            store.db.execute('UPDATE jobs SET total=total+? WHERE id=?', (inserted.rowcount, job['id']))
            return
        job = store.insert_job('whisparr', source='whisparr')
        store.db.execute('UPDATE jobs SET total=? WHERE id=?', (inserted.rowcount, job['id']))
    schedule(store, stash, job)
    return {'id': job['id']}


def sync_wishlist(store, stash, job):
    if not store.meta('library_synced'):
        raise ValueError('Sync your Stash library before sending the wishlist to Whisparr.')
    config = read_config(store)
    if not config:
        raise ValueError('Reconnect Whisparr in Completionist settings.')
    client = Whisparr(config)
    activity(store, job, 'Checking the wishlist in Whisparr')
    key = 'activity:' + job['id']
    stats = store.meta(key)
    rows = store.rows(f"""SELECT q.source,q.scene,s.id IS NOT NULL AND NOT {OWNED} eligible
        FROM whisparr_queue q LEFT JOIN scenes s
        ON s.source=q.source AND s.id=q.scene AND s.preference='wishlisted' LIMIT ?""", (BATCH,))
    ids = [row['scene'].lower() for row in rows if row['eligible']]
    existing = client.existing(ids) if ids else set()
    for index, row in enumerate(rows):
        if not store.one("SELECT 1 FROM jobs WHERE id=? AND token=? AND status='running'", (job['id'], job['token'])):
            return True
        # A review or library sync may have changed the scene during the lookup.
        params = (row['source'], row['scene'])
        scene = store.one(f"""SELECT title FROM scenes s WHERE source=? AND id=?
                              AND preference='wishlisted' AND NOT {OWNED}""", params)
        ident = row['scene'].lower()
        if not scene:
            outcome = 'skipped'
        elif ident in existing:
            outcome = 'existing'
        else:
            try:
                outcome = client.add(ident, scene['title'])
                existing.add(ident)
            except HTTPFailure as exc:
                if exc.status not in (400, 404, 409, 422):
                    raise
                # A rejected scene shouldn't prevent the rest of the batch from syncing.
                outcome = 'failed'
                stats['failure'] = f'Whisparr rejected {ident} (HTTP {exc.status}).'
        stats[outcome] = stats.get(outcome, 0) + 1
        stats['summary'] = ', '.join(f'{stats[k]} {k}' for k in ('added','existing','skipped','failed') if stats.get(k))
        with store.db:
            checkpoint(store, job, processed=job['processed'] + index + 1)
            store.db.execute('DELETE FROM whisparr_queue WHERE source=? AND scene=?', params)
            store.set_meta(key, stats)
    # Serialize completion with auto-enqueue so a late addition cannot be stranded.
    with store.db:
        store.db.execute('BEGIN IMMEDIATE')
        if store.one('SELECT 1 FROM whisparr_queue LIMIT 1'):
            return False
        checkpoint(store, job, status='done', error=stats.get('failure'))
    return True
