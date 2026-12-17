"""Plugin-owned persistence. Never opens Stash's database."""
import hashlib
import json
import sqlite3
import time
import uuid
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit


def endpoint(value):
    u = urlsplit(value.strip())
    if u.scheme not in ('http', 'https') or not u.hostname or u.username or u.password:
        raise ValueError('Invalid StashBox endpoint')
    return urlunsplit((u.scheme.lower(), u.netloc.lower(), u.path.rstrip('/'), '', ''))


def source_key(url):
    return hashlib.sha256(endpoint(url).encode()).hexdigest()[:20]


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


SCHEMA = """
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, endpoint TEXT UNIQUE NOT NULL, name TEXT NOT NULL, capabilities TEXT);
CREATE TABLE IF NOT EXISTS trackers(id TEXT PRIMARY KEY, source TEXT NOT NULL REFERENCES sources(id), kind TEXT NOT NULL, remote_id TEXT NOT NULL, local_id TEXT NOT NULL, name TEXT NOT NULL, descendants INTEGER NOT NULL DEFAULT 1, complete INTEGER DEFAULT 0, watermark TEXT, refreshed REAL, UNIQUE(source,kind,remote_id,descendants));
CREATE TABLE IF NOT EXISTS scenes(source TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, date TEXT, updated TEXT, metadata TEXT NOT NULL, preference TEXT NOT NULL DEFAULT 'unreviewed', thumbnail TEXT, image_url TEXT, image_error TEXT, PRIMARY KEY(source,id));
CREATE TABLE IF NOT EXISTS entities(source TEXT NOT NULL, scene TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, gender TEXT, PRIMARY KEY(source,scene,kind,id), FOREIGN KEY(source,scene) REFERENCES scenes(source,id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS entities_filter ON entities(source,kind,id,scene);
CREATE TABLE IF NOT EXISTS memberships(tracker TEXT NOT NULL REFERENCES trackers(id) ON DELETE CASCADE, source TEXT NOT NULL, scene TEXT NOT NULL, seen TEXT, PRIMARY KEY(tracker,scene), FOREIGN KEY(source,scene) REFERENCES scenes(source,id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS views(id TEXT PRIMARY KEY, tracker TEXT NOT NULL REFERENCES trackers(id) ON DELETE CASCADE, name TEXT NOT NULL, filters TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS availability(source TEXT NOT NULL, scene TEXT NOT NULL, local_id TEXT NOT NULL, PRIMARY KEY(source,scene,local_id));
CREATE TABLE IF NOT EXISTS sync_stage(job TEXT NOT NULL, source TEXT NOT NULL, scene TEXT NOT NULL, local_id TEXT NOT NULL, PRIMARY KEY(job,source,scene,local_id));
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, token TEXT NOT NULL, kind TEXT NOT NULL, tracker TEXT, source TEXT, status TEXT NOT NULL, page INTEGER DEFAULT 1, processed INTEGER DEFAULT 0, total INTEGER DEFAULT 0, started REAL NOT NULL, touched REAL NOT NULL, watermark TEXT, error TEXT, stash_job TEXT, extra TEXT NOT NULL DEFAULT '{}');
CREATE INDEX IF NOT EXISTS jobs_active ON jobs(status,tracker);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_catalog ON jobs(tracker) WHERE kind IN ('full','new') AND status IN ('queued','running','paused','error');
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_sync ON jobs(kind) WHERE kind='sync' AND status IN ('queued','running','paused','error');
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_images ON jobs(tracker) WHERE kind='thumbnails' AND status IN ('queued','running','paused','error');
CREATE INDEX IF NOT EXISTS membership_scene ON memberships(source,scene);
PRAGMA user_version=1;
"""


class Store:
    def __init__(self, root, create=True):
        self.root = Path(root)
        self.data = self.root / 'data'
        path = self.data / 'completionist.sqlite3'
        if not create and not path.exists():
            raise FileNotFoundError('Plugin data is absent')
        self.data.mkdir(parents=True, exist_ok=True)
        (self.data / 'thumbnails').mkdir(exist_ok=True)
        (self.data / 'tmp').mkdir(exist_ok=True)
        for temporary in (self.data / 'tmp').glob('*.part'):
            try:
                if temporary.stat().st_mtime < time.time()-3600:
                    temporary.unlink(missing_ok=True)
            except FileNotFoundError:
                pass
        self.db = sqlite3.connect(path, timeout=15)
        self.db.row_factory = sqlite3.Row
        self.db.execute('PRAGMA foreign_keys=ON')
        self.db.execute('PRAGMA journal_mode=WAL')
        version = self.db.execute('PRAGMA user_version').fetchone()[0]
        if version > 1:
            raise RuntimeError('Database is newer than this plugin; restore matching code')
        if version == 0:
            self.db.executescript(SCHEMA)
        self.db.commit()

    def rows(self, sql, args=()):
        return [dict(r) for r in self.db.execute(sql, args)]

    def one(self, sql, args=()):
        r = self.db.execute(sql, args).fetchone()
        return dict(r) if r else None

    def meta(self, key, default=None):
        row = self.one('SELECT value FROM meta WHERE key=?', (key,))
        return json.loads(row['value']) if row else default

    def set_meta(self, key, value):
        self.db.execute('INSERT OR REPLACE INTO meta VALUES (?,?)', (key, encode(value)))

    def tracker(self, ident):
        r = self.one('SELECT * FROM trackers WHERE id=?', (ident,))
        if not r:
            raise ValueError('Tracker no longer exists')
        return r

    def filters(self, f):
        f = f or {}
        clean = {}
        for kind in ('performer', 'studio', 'tag'):
            ids = f.get(kind, [])
            if not isinstance(ids, list) or len(ids) > 100:
                raise ValueError('Invalid filter selection')
            clean[kind] = list(dict.fromkeys(str(x) for x in ids))
        clean.update({k: f.get(k, 'any') if f.get(k) in ('any', 'all') else 'any' for k in ('performer_mode', 'tag_mode')})
        clean['studio_descendants'] = bool(f.get('studio_descendants', True))
        clean['hide_ignored'] = bool(f.get('hide_ignored', False))
        clean['search'] = str(f.get('search', ''))[:300]
        clean['status'] = f.get('status', '') if f.get('status') in ('available', 'wishlisted', 'ignored', 'unreviewed', 'missing') else ''
        if 'statuses' in f:
            statuses = f['statuses']
            if not isinstance(statuses, list) or any(x not in ('available','wishlisted','ignored','unreviewed') for x in statuses):
                raise ValueError('Invalid statuses')
            clean['statuses'] = list(dict.fromkeys(statuses))
        return clean

    def where(self, tracker, filters=None, include_status=True):
        source = self.tracker(tracker)['source'] if tracker != '@wishlist' else None
        f = self.filters(filters)
        clauses = ['m.tracker=?']
        args = [tracker]
        if tracker == '@wishlist':
            clauses = ["s.preference='wishlisted'", 'NOT EXISTS(SELECT 1 FROM availability a WHERE a.source=s.source AND a.scene=s.id)']
            args = []
        for kind in ('performer', 'studio', 'tag'):
            ids = f[kind]
            if not ids:
                continue
            ek = 'studio_tree' if kind == 'studio' and f['studio_descendants'] else kind
            marks = ','.join('?' for _ in ids)
            count = len(ids) if f.get(kind + '_mode') == 'all' else 1
            if source is not None:
                # Use entities_filter to read the selected IDs once per view instead of
                # looking up every scene's entities separately on a cold database.
                matches = f'SELECT source,scene FROM entities WHERE source=? AND kind=? AND id IN ({marks})'
                args.extend([source, ek, *ids])
                if count > 1:
                    matches += ' GROUP BY source,scene HAVING COUNT(*)=?'
                    args.append(count)
                clauses.append(f'(s.source,s.id) IN ({matches})')
            else:
                clauses.append(f'(SELECT COUNT(DISTINCT e.id) FROM entities e WHERE e.source=s.source AND e.scene=s.id AND e.kind=? AND e.id IN ({marks}))>=?')
                args.extend([ek, *ids, count])
        if f['search']:
            clauses.append("s.title LIKE ? ESCAPE '\\'")
            term = f['search'].replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
            args.append('%' + term + '%')
        owned = 'EXISTS(SELECT 1 FROM availability a WHERE a.source=s.source AND a.scene=s.id)'
        if include_status and 'statuses' in f:
            statuses = f['statuses']
            if statuses:
                marks = ','.join('?' for _ in statuses)
                clauses.append(f"(CASE WHEN {owned} THEN 'available' ELSE s.preference END) IN ({marks})")
                args.extend(statuses)
            else:
                clauses.append('0')
        if include_status and 'statuses' not in f and f['hide_ignored']:
            clauses.append(f"({owned} OR s.preference!='ignored')")
        if include_status and 'statuses' not in f and f['status']:
            status = f['status']
            clauses.append(owned if status == 'available' else 'NOT ' + owned)
            if status not in ('available', 'missing'):
                clauses.append('s.preference=?')
                args.append(status)
        return ' AND '.join(clauses), args, owned

    def scene_scope(self, tracker):
        # Global wishlist includes retained history and never duplicates overlapping trackers.
        return 'scenes s' if tracker == '@wishlist' else 'scenes s JOIN memberships m ON m.source=s.source AND m.scene=s.id'

    def review_items(self, items, preference):
        if preference not in ('unreviewed','wishlisted','ignored') or not isinstance(items,list) or len(items)>500:
            raise ValueError('Invalid review selection')
        changed=0
        with self.db:
            for item in items:
                changed += self.db.execute("UPDATE scenes SET preference=? WHERE source=? AND id=? AND NOT EXISTS(SELECT 1 FROM availability a WHERE a.source=scenes.source AND a.scene=scenes.id)", (preference,str(item['source']),str(item['id']))).rowcount
        return changed

    def counters(self, tracker, filters=None):
        where, args, owned = self.where(tracker, filters, False)
        return self.one(f'''SELECT COALESCE(SUM({owned}),0) k,
            COALESCE(SUM(NOT {owned} AND s.preference='wishlisted'),0) m,
            COALESCE(SUM({owned} OR s.preference!='ignored'),0) n,
            COUNT(*) total FROM {self.scene_scope(tracker)} WHERE {where}''', args)

    def list_scenes(self, tracker, filters=None, page=1, sort='date', page_size=25, direction=None):
        page_size = max(1, min(1000, int(page_size)))
        where, args, owned = self.where(tracker, filters)
        fields = {'date': "NULLIF(s.date,'')", 'oldest': "NULLIF(s.date,'')", 'title': 's.title COLLATE NOCASE',
                  'created': "julianday(json_extract(s.metadata,'$.created'))", 'updated': "julianday(s.updated)",
                  'duration': "CAST(json_extract(s.metadata,'$.duration') AS REAL)"}
        ranking_args = []
        field = fields.get(sort, fields['date'])
        if sort in ('popularity','trending'):
            if tracker == '@wishlist':
                raise ValueError('Rankings are only available within a tracker')
            snapshot = self.meta('rankings:'+tracker, {})
            self.db.execute('CREATE TEMP TABLE IF NOT EXISTS ranking_sort(scene TEXT PRIMARY KEY, score INTEGER)')
            self.db.execute('DELETE FROM ranking_sort')
            self.db.executemany('INSERT INTO ranking_sort VALUES (?,?)', snapshot.get('ranks', {}).get(sort, {}).items())
            field = '(SELECT score FROM ranking_sort WHERE scene=s.id)'
        default = 'ASC' if sort in ('oldest','title') else 'DESC'
        direction = str(direction or default).upper()
        if direction not in ('ASC','DESC'):
            raise ValueError('Invalid sort direction')
        order = f'{field} {direction} NULLS LAST,s.source,s.id'

        total = self.one(f'SELECT COUNT(*) n FROM {self.scene_scope(tracker)} WHERE {where}', args)['n']
        rows = self.rows(f'SELECT s.*, {owned} available FROM {self.scene_scope(tracker)} WHERE {where} ORDER BY {order} LIMIT ? OFFSET ?', [*args, *ranking_args, page_size, (max(1, int(page))-1)*page_size])
        for row in rows:
            row['available'] = bool(row['available'])
            row['metadata'] = json.loads(row['metadata'])
            row['local_ids'] = [r['local_id'] for r in self.rows('SELECT local_id FROM availability WHERE source=? AND scene=? ORDER BY CAST(local_id AS INTEGER)', (row['source'], row['id']))]
            row['status'] = 'available' if row['available'] else row['preference']
        return {'scenes': rows, 'total': total, 'counters': self.counters(tracker, filters)}

    def review_count(self, tracker, filters):
        where, args, owned = self.where(tracker, filters)
        return self.one(f'SELECT COUNT(*) n FROM scenes s JOIN memberships m ON m.source=s.source AND m.scene=s.id WHERE {where} AND NOT {owned}', args)['n']

    def review(self, tracker, filters, ids, preference, expected_count=None):
        if preference not in ('unreviewed', 'wishlisted', 'ignored'):
            raise ValueError('Invalid review choice')
        where, args, owned = self.where(tracker, filters)
        where += ' AND NOT ' + owned
        if ids is not None:
            if not ids:
                return 0
            if len(ids) > 500:
                raise ValueError('Too many selected scenes')
            where += ' AND s.id IN (' + ','.join('?' for _ in ids) + ')'
            args.extend(ids)
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            if ids is None and expected_count is not None and self.review_count(tracker, filters) != expected_count:
                raise ValueError('Matching scenes changed; preview and confirm the bulk action again')
            result = self.db.execute(f'UPDATE scenes SET preference=? WHERE (source,id) IN (SELECT s.source,s.id FROM scenes s JOIN memberships m ON m.source=s.source AND m.scene=s.id WHERE {where})', [preference, *args])
        return result.rowcount

    def facets(self, tracker, filters=None):
        where, args, owned = self.where(tracker, filters, False)
        rows = self.rows(f'''SELECT CASE WHEN e.kind='studio_tree' THEN 'studio' ELSE e.kind END kind,e.id,e.name,e.gender,COUNT(*) total,
            SUM({owned}) k,SUM(NOT {owned} AND s.preference='wishlisted') m,
            SUM({owned} OR s.preference!='ignored') n
            FROM scenes s JOIN memberships m ON m.source=s.source AND m.scene=s.id
            JOIN entities e ON e.source=s.source AND e.scene=s.id
            WHERE {where} AND e.kind IN ('performer','studio_tree','tag')
            GROUP BY e.kind,e.id ORDER BY e.kind,total DESC,e.name''', args)
        parents = {}
        for scene in self.rows('SELECT s.metadata FROM scenes s JOIN memberships m ON m.source=s.source AND m.scene=s.id WHERE m.tracker=?', (tracker,)):
            studio = json.loads(scene['metadata']).get('studio')
            seen = set()
            while studio and studio['id'] not in seen:
                seen.add(studio['id'])
                parent = studio.get('parent')
                parents[studio['id']] = parent['id'] if parent else None
                studio = parent
        for row in rows:
            if row['kind'] == 'studio':
                row['parent_id'] = parents.get(row['id'])
        return rows


    def ingest(self, tracker, job, scenes):
        source = tracker['source']
        for scene in scenes:
            ident = str(scene['id'])
            date = scene.get('release_date') or scene.get('date') or ''
            title = scene.get('title') or '(Untitled scene)'
            images = scene.get('images') or []
            image = (images[0].get('url') if images else None)
            self.db.execute('''INSERT INTO scenes(source,id,title,date,updated,metadata,image_url) VALUES (?,?,?,?,?,?,?)
                ON CONFLICT(source,id) DO UPDATE SET title=excluded.title,date=excluded.date,updated=excluded.updated,metadata=excluded.metadata,
                image_error=CASE WHEN scenes.image_url IS NOT excluded.image_url AND excluded.image_url IS NOT NULL THEN 'outdated' ELSE scenes.image_error END,
                image_url=excluded.image_url''', (source, ident, title, date, scene.get('updated'), encode(scene), image))
            self.db.execute('INSERT INTO memberships VALUES (?,?,?,?) ON CONFLICT(tracker,scene) DO UPDATE SET seen=excluded.seen', (tracker['id'], source, ident, job))
            self.db.execute('DELETE FROM entities WHERE source=? AND scene=?', (source, ident))
            entities = []
            for p in scene.get('performers') or []:
                p = p['performer']
                entities.append(('performer', p['id'], p.get('name', ''), p.get('gender') or 'UNKNOWN'))
            for tag in scene.get('tags') or []:
                entities.append(('tag', tag['id'], tag.get('name', ''), None))
            studio = scene.get('studio')
            if studio:
                entities.append(('studio', studio['id'], studio.get('name', ''), None))
            seen = set()
            while studio and studio['id'] not in seen:
                seen.add(studio['id'])
                entities.append(('studio_tree', studio['id'], studio.get('name', ''), None))
                studio = studio.get('parent')
            self.db.executemany('INSERT OR IGNORE INTO entities VALUES (?,?,?,?,?,?)', [(source, ident, *e) for e in entities])

    def new_job(self, kind, tracker=None, source=None):
        active = self.one("SELECT id FROM jobs WHERE status IN ('queued','running','paused','error') AND kind=? AND COALESCE(tracker,'')=COALESCE(?,'')", (kind, tracker))
        if active:
            raise ValueError('An unfinished job already exists. Resume or cancel it first.')
        if tracker and self.one("SELECT id FROM jobs WHERE tracker=? AND status IN ('queued','running','paused','error') AND kind IN ('full','new')", (tracker,)):
            raise ValueError('This tracker already has an unfinished catalog job')
        ident, token = str(uuid.uuid4()), str(uuid.uuid4())
        now = time.time()
        self.db.execute('INSERT INTO jobs(id,token,kind,tracker,source,status,started,touched) VALUES (?,?,?,?,?,?,?,?)', (ident, token, kind, tracker, source, 'queued', now, now))
        self.db.commit()
        return self.one('SELECT * FROM jobs WHERE id=?', (ident,))
