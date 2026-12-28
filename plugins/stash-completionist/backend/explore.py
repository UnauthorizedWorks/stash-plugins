"""On-demand discovery. Temporary pages never enroll a scene in a tracker."""

from collections import defaultdict
from datetime import date, timedelta
from hashlib import sha256
import json
import threading
import time

from remote import box_for, capabilities, describe_delay
from store import encode

MODES = ('latest', 'trending', 'people', 'performer', 'studio')
PAGE_SIZES = (20, 50, 100)
_reads = defaultdict(threading.Lock)


def page_spec(args):
    mode = args.get('mode')
    size = int(args.get('size', 20))
    page = int(args.get('page', 1))
    if mode not in MODES or size not in PAGE_SIZES or not 1 <= page <= 1000000:
        raise ValueError('Invalid remote page')
    trends = mode in ('trending', 'people')
    filters = {
        'per_page': 100 if trends else size,
        'direction': 'DESC',
        'sort': 'TRENDING' if trends else 'DATE',
        'page': 1 if mode == 'people' else ((page - 1) * size // 100 + 1 if trends else page),
    }
    if mode == 'latest':
        filters['date'] = {'modifier': 'LESS_THAN', 'value': (date.today() + timedelta(days=1)).isoformat()}
    if mode in ('studio', 'performer'):
        ident = args.get('id')
        if not isinstance(ident, str) or not ident or len(ident) > 200:
            raise ValueError('Select a performer or studio')
        if mode == 'studio' and args.get('descendants'):
            filters['parentStudio'] = ident
        else:
            filters[mode + 's'] = {'value': [ident], 'modifier': 'INCLUDES'}
    return filters, page, size


def collect_portraits(scenes):
    # The same performer may have many images and appear in multiple scenes.
    # Cache only one URL per performer, separate from the scene metadata.
    portraits = {}
    for scene in scenes:
        for credit in scene.get('performers', []):
            person = credit['performer']
            images = person.pop('images', None) or []
            thumb = person.pop('thumbnail', None) or {}
            url = thumb.get('url') or next((i['url'] for i in images if i and i.get('url')), None)
            if url:
                portraits.setdefault(person['id'], url)
    return portraits


def page_data(store, stash, source, filters, force):
    key = sha256(encode([source, filters]).encode()).hexdigest()
    started = time.time()
    warning = ''
    # A second tab waiting on the same lookup can reuse the first response,
    # even when both explicitly clicked Refresh.
    with _reads[source]:
        row = store.one('SELECT * FROM browse_cache WHERE key=?', (key,))
        sample = filters['sort'] == 'TRENDING' and filters['page'] == 1
        data = json.loads(row['payload']) if row else None
        if not row or row['fetched'] < started - (2 if force else 3600) or (sample and 'portraits' not in data):
            try:
                box = box_for(store, stash, source, interactive=True)
                caps = capabilities(store, source, box)
                if filters['sort'] not in caps['sorts']:
                    raise ValueError('This source does not support this ranking.')
                if 'parentStudio' in filters and 'parentStudio' not in caps['inputs']:
                    raise ValueError('This source only supports exact studios.')
                result = box.query_scenes(filters, caps)
                if not isinstance(result.get('scenes'), list) or not isinstance(result.get('count'), int):
                    raise ValueError('Incomplete remote page')
                data = {
                    'scenes': [s for s in result['scenes'] if s and not s.get('deleted')],
                    'count': result['count'],
                    'source': source,
                    'children': 'parentStudio' in caps['inputs'],
                }
                if sample:
                    data['portraits'] = collect_portraits(data['scenes'])
                row = {'key': key, 'fetched': time.time(), 'payload': encode(data)}
                with store.db:
                    store.db.execute(
                        'INSERT OR REPLACE INTO browse_cache VALUES (:key,:fetched,:payload)', row
                    )
                    store.db.execute("""DELETE FROM browse_cache WHERE key IN
                        (SELECT key FROM browse_cache ORDER BY fetched DESC LIMIT -1 OFFSET 100)""")
            except (RuntimeError, ValueError, KeyError):
                deadline = store.meta('pause:' + source, 0)
                reason = (
                    'Source paused until ' + describe_delay(deadline) + '.' if deadline > time.time() else ''
                )
                if not row:
                    if reason:
                        raise ValueError(reason) from None
                    raise
                warning = (reason or 'Source unavailable.') + ' Showing the last saved page.'
                data = json.loads(row['payload'])
    return data, dict(cache=key, fetched=row['fetched'], warning=warning)


def trending_people(scenes, portraits):
    people = {}
    for position, scene in enumerate(scenes):
        for item in scene.get('performers', []):
            entity = item['performer']
            person = people.setdefault(
                entity['id'],
                dict(
                    id=entity['id'],
                    name=entity['name'],
                    gender=entity.get('gender') or 'UNKNOWN',
                    portrait=portraits.get(entity['id']) or (entity.get('thumbnail') or {}).get('url'),
                    scenes=[],
                    best=position,
                ),
            )
            if scene['id'] not in person['scenes']:
                person['scenes'].append(scene['id'])
    return sorted(people.values(), key=lambda p: (-len(p['scenes']), p['best'], p['name']))


def decorate(store, source, scenes):
    if not scenes:
        return []
    ids = [str(scene['id']) for scene in scenes]
    marks = ','.join('?' for _ in ids)
    args = [source, *ids]
    local = defaultdict(list)
    for row in store.rows(
        f'SELECT scene,local_id FROM availability WHERE source=? AND scene IN ({marks})', args
    ):
        local[row['scene']].append(row['local_id'])
    known = {
        row['id']: row
        for row in store.rows(
            f'SELECT id,preference,thumbnail FROM scenes WHERE source=? AND id IN ({marks})', args
        )
    }
    result = []
    for scene, ident in zip(scenes, ids):
        prior = known.get(ident, {})
        pref = prior.get('preference', 'unreviewed')
        status = 'available' if local[ident] else pref
        result.append(
            dict(
                id=ident,
                source=source,
                metadata=scene,
                title=scene.get('title') or '(Untitled scene)',
                date=scene.get('release_date') or scene.get('date'),
                available=bool(local[ident]),
                preference=pref,
                status=status,
                local_ids=local[ident],
                thumbnail=prior.get('thumbnail'),
                image_url=((scene.get('images') or [{}])[0]).get('url'),
            )
        )
    return result


def browse(store, stash, args):
    source = args['source']
    filters, page, size = page_spec(args)
    data, result = page_data(store, stash, source, filters, args.get('force'))
    scenes = data['scenes']
    if args['mode'] == 'people':
        result.update(people=trending_people(scenes, data.get('portraits', {})), sample=len(scenes))
    elif args['mode'] == 'trending':
        start = (page - 1) * size % 100
        scenes = scenes[start : start + size]
    result.update(scenes=decorate(store, source, scenes), total=data['count'], children=data['children'])
    return result


def review(store, args, additions=None):
    # Only trust metadata from a page fetched by this worker. Keep the chosen
    # scene independently of the cache so later cleanup cannot erase a decision.
    with store.db:
        store.db.execute('BEGIN IMMEDIATE')
        row = store.one('SELECT payload FROM browse_cache WHERE key=?', (args['cache'],))
        if not row:
            raise ValueError('That page has expired. Reload it to review scenes.')
        data = json.loads(row['payload'])
        source = data['source']
        ids = set(args['ids'])
        scenes = [s for s in data['scenes'] if s['id'] in ids]
        if len(scenes) != len(ids):
            raise ValueError('The page changed. Refresh before reviewing.')
        for scene in scenes:
            if not store.one('SELECT 1 FROM scenes WHERE source=? AND id=?', (source, scene['id'])):
                store.ingest({'source': source}, None, [scene])
        return store.review_items([dict(source=source, id=i) for i in ids], args['preference'], additions)
