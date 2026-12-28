"""Plugin-owned persistence. Never opens Stash's database."""
import hashlib
import json
import re
import sqlite3
import time
import uuid
from datetime import date, timedelta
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


STATUSES = ('available', 'wishlisted', 'ignored', 'unreviewed')
ENTITIES = ('performer', 'studio', 'tag')
PREDICATES = ('search', 'rules', *ENTITIES, *(kind + '_exclude' for kind in ENTITIES))
FIELDS = {
    'title': "NULLIF(json_extract(s.metadata,'$.title'),'') COLLATE NOCASE",
    'details': "NULLIF(json_extract(s.metadata,'$.details'),'') COLLATE NOCASE",
    'code': "NULLIF(json_extract(s.metadata,'$.code'),'') COLLATE NOCASE",
    'duration': "CAST(NULLIF(json_extract(s.metadata,'$.duration'),'') AS REAL)",
    'date': "NULLIF(s.date,'')",
}
COMPARISONS = {'EQUALS': '=', 'NOT_EQUALS': '!=', 'LESS_THAN': '<', 'GREATER_THAN': '>'}


def scene_grouping(value):
    """Keep view layout separate from the catalog filter rules."""
    if value is None:
        return None
    if not isinstance(value, dict) or value.get('kind') not in ('studio', 'coappearance'):
        raise ValueError('Invalid scene grouping')
    kind = value['kind']
    search = value.get('search') or ''
    if not isinstance(search, str):
        raise ValueError('Invalid group search')
    clean = dict(kind=kind, search=search.strip()[:300])
    only = value.get('only')
    if only is not None:
        if not isinstance(only, dict) or any(not isinstance(only.get(k), str) or not 0 < len(only[k]) <= 300
                                             for k in ('source', 'id')):
            raise ValueError(f'Invalid {kind} selection')
        clean['only'] = dict(source=only['source'], id=only['id'])
    genders = value.get('genders')
    if kind == 'coappearance' and genders is not None:
        if (not isinstance(genders, list) or len(genders) > 32 or
                any(not isinstance(g, str) or not re.fullmatch('[A-Z][A-Z_0-9]{0,47}', g) for g in genders)):
            raise ValueError('Invalid coappearance genders')
        if genders:
            clean['genders'] = sorted(set(genders))
    return clean


def restricts_groups(grouping):
    return bool(grouping and (grouping.get('only') or grouping.get('search') or grouping.get('genders')))


def catalog_rules(rules, legacy_title):
    if not isinstance(rules, list):
        raise ValueError('Invalid filter rules')
    seen = {'title'} if legacy_title else set()
    result = []
    for rule in rules:
        if not isinstance(rule, dict):
            raise ValueError('Invalid filter rule')
        field, op = rule.get('field'), rule.get('op')
        if not isinstance(field, str) or field not in FIELDS or field in seen:
            raise ValueError('Unknown or repeated filter field')
        seen.add(field)
        row = dict(field=field, op=op)
        result.append(row)
        if op in ('IS_NULL', 'NOT_NULL'):
            continue
        ordered = field in ('date', 'duration')
        if op not in ('EQUALS', 'NOT_EQUALS') and op not in (
                ('GREATER_THAN', 'LESS_THAN', 'BETWEEN') if ordered else ('INCLUDES', 'EXCLUDES')):
            raise ValueError('Invalid filter comparison')
        for key in ('value', 'value2') if op == 'BETWEEN' else ('value',):
            value = rule.get(key)
            if field == 'duration':
                if type(value) is not int or not 0 <= value <= 2147483647:
                    raise ValueError('Expected duration in seconds')
            elif not isinstance(value, str) or not value.strip() or len(value) > 300:
                raise ValueError('Invalid filter value')
            elif field == 'date' and date.fromisoformat(value).isoformat() != value:
                raise ValueError('Expected YYYY-MM-DD')
            row[key] = value
        if op == 'BETWEEN' and row['value2'] < row['value']:
            raise ValueError('Invalid filter range')
    return result


def scalar_predicate(rule, args):
    # Field expressions and operators are allowlisted. User input is always bound.
    column, op = FIELDS[rule['field']], rule['op']
    if op in ('IS_NULL', 'NOT_NULL'):
        return column + (' IS NULL' if op == 'IS_NULL' else ' IS NOT NULL')
    args.append(rule['value'])
    if op == 'BETWEEN':
        args.append(rule['value2'])
        return column + ' BETWEEN ? AND ?'
    if op in ('INCLUDES', 'EXCLUDES'):
        return f"instr(lower({column}),lower(?)) " + ('> 0' if op == 'INCLUDES' else '= 0')
    return f"{column} {COMPARISONS[op]} ?"


OWNED = 'EXISTS(SELECT 1 FROM availability a WHERE a.source=s.source AND a.scene=s.id)'
MEMBERS = 'JOIN memberships m ON m.source=s.source AND m.scene=s.id'
COUNTS = """COUNT(*) FILTER (WHERE status='available') k,
            COUNT(*) FILTER (WHERE status='wishlisted') m,
            COUNT(*) FILTER (WHERE status!='ignored') n, COUNT(*) total"""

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
        # Cover the common page and count queries without reading large metadata blobs.
        self.db.execute('CREATE INDEX IF NOT EXISTS scene_summary ON scenes(source,id,preference,date,title,updated)')
        # Recent can span the whole library. Keep date-added sorting off the metadata pages.
        self.db.execute("""CREATE INDEX IF NOT EXISTS scene_added
            ON scenes(source,id,preference,date,json_extract(metadata,'$.created'))""")
        # Cover both grouping joins. The general entity indexes mix in tags
        # and need a separate table read for each credited name on a cold page.
        self.db.execute("CREATE INDEX IF NOT EXISTS studio_by_scene ON entities(source,scene,id,name) WHERE kind='studio'")
        self.db.execute("CREATE INDEX IF NOT EXISTS performer_groups ON entities(source,scene,id,name,gender) WHERE kind='performer'")
        # This covering index supersedes the earlier one without gender.
        self.db.execute('DROP INDEX IF EXISTS performer_by_scene')
        self.db.execute("CREATE INDEX IF NOT EXISTS wishlist ON scenes(source,id,date) WHERE preference='wishlisted'")
        self.db.execute("CREATE INDEX IF NOT EXISTS image_errors ON scenes(image_error) WHERE image_error IS NOT NULL AND image_error!='outdated'")
        self.db.execute('CREATE INDEX IF NOT EXISTS jobs_recent ON jobs(started DESC)')
        # Disposable remote pages never contribute to membership or completion.
        self.db.execute("""CREATE TABLE IF NOT EXISTS browse_cache(
            key TEXT PRIMARY KEY, fetched REAL NOT NULL, payload TEXT NOT NULL)""")

    def rows(self, sql, args=()):
        return [dict(r) for r in self.db.execute(sql, args)]

    def one(self, sql, args=()):
        r = self.db.execute(sql, args).fetchone()
        return dict(r) if r else None

    def meta(self, key, default=None):
        row = self.one('SELECT value FROM meta WHERE key=?', (key,))
        return json.loads(row['value']) if row else default

    def set_meta(self, key, value):
        if key.startswith('rankings:'):
            # Dashboard reads only the timestamp and supported modes.
            self.set_meta('summary:' + key, {'updated': value.get('updated'), 'times': value.get('times', {}), 'ranks': list(value['ranks'])})
        self.db.execute('INSERT OR REPLACE INTO meta VALUES (?,?)', (key, encode(value)))

    def tracker(self, ident):
        r = self.one('SELECT * FROM trackers WHERE id=?', (ident,))
        if not r:
            raise ValueError('Tracker no longer exists')
        return r

    def filters(self, f):
        f = f or {}
        clean = {}
        for kind in ENTITIES:
            for key in (kind, kind + '_exclude'):
                ids = f.get(key, [])
                if not isinstance(ids, list) or len(ids) > 100:
                    raise ValueError('Invalid filter selection')
                if ids or key == kind:
                    clean[key] = list(dict.fromkeys(str(x) for x in ids))
            if set(clean[kind]).intersection(clean.get(kind + '_exclude', [])):
                raise ValueError('Cannot both include and exclude an item')
        clean.update({k: f.get(k, 'any') if f.get(k) in ('any', 'all') else 'any' for k in ('performer_mode', 'tag_mode')})
        clean['studio_descendants'] = bool(f.get('studio_descendants', True))
        clean['hide_ignored'] = bool(f.get('hide_ignored', False))
        clean['search'] = str(f.get('search', ''))[:300]
        rules = catalog_rules(f.get('rules', []), clean['search'])
        if rules:
            clean['rules'] = rules
        clean['status'] = f.get('status', '') if f.get('status') in (*STATUSES, 'missing') else ''
        if 'statuses' in f:
            statuses = f['statuses']
            if not isinstance(statuses, list) or any(x not in STATUSES for x in statuses):
                raise ValueError('Invalid statuses')
            clean['statuses'] = list(dict.fromkeys(statuses))
        return clean

    def matches(self, tracker, filters, field="NULL", by_added=False):
        source = None if tracker in ('@wishlist', '@recent') else self.tracker(tracker)['source']
        f = self.filters(filters)
        if tracker == '@recent':
            index = 'scene_added' if by_added else 'scene_summary'
            scope, args = f'scenes s INDEXED BY {index}', []
            clauses = ['EXISTS (SELECT 1 FROM memberships m WHERE m.source=s.source AND m.scene=s.id)']
            status = f"CASE WHEN {OWNED} THEN 'available' ELSE s.preference END"
            window = (filters or {}).get('releases', 'released')
            today = date.today()
            if window != 'all':
                clauses.append("s.date > ?" if window == 'upcoming' else "NULLIF(s.date,'') <= ?")
                args.append(today.isoformat())
            if window in ('7', '30', '90'):
                # Keep older releases newly listed by the source in the date-added feed.
                column = "date(json_extract(s.metadata,'$.created'), 'localtime')" if by_added else "s.date"
                clauses.append(f"{column} BETWEEN ? AND ?")
                args.extend([(today - timedelta(days=int(window) - 1)).isoformat(), today.isoformat()])
            if not any(k in (filters or {}) for k in ('statuses', 'status')):
                f['statuses'] = ['unreviewed', 'wishlisted']
        elif source is None:
            # Include retained history once, even for overlapping trackers.
            scope, clauses, args = 'scenes s', ["s.preference='wishlisted'", 'NOT ' + OWNED], []
            status = "'wishlisted'"
        else:
            index = '' if 'metadata' in field or f.get('rules') else 'INDEXED BY scene_summary'
            scope = f'scenes s {index} {MEMBERS}'
            clauses, args = ['m.tracker=?'], [tracker]
            status = f"CASE WHEN {OWNED} THEN 'available' ELSE s.preference END"
        for rule in f.get('rules', []):
            clauses.append(scalar_predicate(rule, args))
        for kind in ENTITIES:
            ek = 'studio_tree' if kind == 'studio' and f['studio_descendants'] else kind
            excluded = f.get(kind + '_exclude')
            if excluded:
                marks = ','.join('?' for _ in excluded)
                clauses.append(f'NOT EXISTS (SELECT 1 FROM entities e WHERE e.source=s.source '
                               f'AND e.scene=s.id AND e.kind=? AND e.id IN ({marks}))')
                args.extend([ek, *excluded])
            ids = f[kind]
            if not ids:
                continue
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
        sql = f"""SELECT s.rowid rid,s.source,s.id,{status} status,{field} sort_key
                  FROM {scope} WHERE {' AND '.join(clauses)}"""
        # Only constants from STATUSES enter SQL. Empty selection matches nothing.
        selected = [v for v in STATUSES if v in f['statuses']] if 'statuses' in f else [
            v for v in STATUSES if (not f['hide_ignored'] or v != 'ignored') and
            (not f['status'] or f['status'] == v or f['status'] == 'missing' and v != 'available')]
        visible = '1' if len(selected) == len(STATUSES) else f"status IN ({','.join(map(repr, selected))})"
        return sql, args, visible

    def update_reviews(self, preference, where, args, additions):
        # Capture transitions before the update changes the filter results. Keep
        # the review count unchanged, including on SQLite versions before RETURNING.
        if additions is not None:
            rows = self.db.execute(f"SELECT source,id FROM scenes WHERE {where} AND preference!='wishlisted'", args)
            additions.extend((row['source'], row['id']) for row in rows)
        return self.db.execute(f'UPDATE scenes SET preference=? WHERE {where}', [preference, *args]).rowcount

    def review_items(self, items, preference, additions=None):
        if preference not in ('unreviewed','wishlisted','ignored') or not isinstance(items,list) or len(items)>500:
            raise ValueError('Invalid review selection')
        changed=0
        with self.db:
            if not self.db.in_transaction:
                self.db.execute('BEGIN IMMEDIATE')
            for item in items:
                changed += self.update_reviews(preference, '''source=? AND id=? AND NOT EXISTS(
                    SELECT 1 FROM availability a WHERE a.source=scenes.source AND a.scene=scenes.id)''',
                    [str(item['source']), str(item['id'])], additions)
        return changed

    def counters(self, tracker, filters=None, grouping=None):
        sql, args, _ = self.matches(tracker, filters)
        if restricts_groups(grouping):
            # One matching credit is enough. Never count coappearances twice or
            # build the paged result and its window functions for a sidebar row.
            entities, credit, restriction = self.group_credit(args, tracker, grouping)
            sql = f"""SELECT m.status FROM ({sql} LIMIT -1) m
                      WHERE EXISTS(SELECT 1 FROM {entities} WHERE {credit} AND {restriction})"""
        return self.one(f'SELECT {COUNTS} FROM ({sql} LIMIT -1)', args)

    def group_credit(self, args, tracker, grouping):
        self.db.create_function('casefold', 1, lambda name: name.casefold() if name else None, deterministic=True)
        conditions = []
        credit = "e.source=m.source AND e.scene=m.id AND trim(e.name)!=''"
        if grouping['kind'] == 'studio':
            entities = 'entities e INDEXED BY studio_by_scene'
            credit += " AND e.kind='studio'"
        else:
            entities = 'entities e INDEXED BY performer_groups'
            credit += " AND e.kind='performer'"
            # Keep scenes without another credit when no group filter is set.
            if tracker not in ('@wishlist','@recent'):
                credit += " AND e.id IS NOT (SELECT remote_id FROM trackers WHERE id=? AND kind='performer')"
                args.append(tracker)
            genders = grouping.get('genders')
            if genders:
                marks = ','.join('?' for _ in genders)
                conditions.append(f"e.id IS NOT NULL AND COALESCE(NULLIF(e.gender,''),'UNKNOWN') IN ({marks})")
                args.extend(genders)
        only = grouping.get('only')
        if only:
            conditions.append('e.source=? AND e.id=?')
            args.extend([only['source'], only['id']])
        elif grouping['search']:
            conditions.append('instr(casefold(e.name), ?) > 0')
            args.append(grouping['search'].casefold())
        return entities, credit, ' AND '.join(conditions)

    def grouped_matches(self, sql, args, visible, tracker, grouping, folding):
        entities, credit, restriction = self.group_credit(args, tracker, grouping)
        where = 'WHERE ' + restriction if restriction else ''
        first = f'MIN(m.rid) FILTER (WHERE {visible}) OVER section group_first,' if folding else ''
        # Match the main meter: status toggles affect the visible count, while
        # the breakdown includes every matching scene across all pages.
        return f"""SELECT m.*, e.source group_source, e.id group_id,
                       {first}
                       MIN(trim(e.name)) OVER section group_name,
                       COUNT(*) FILTER (WHERE {visible}) OVER section group_shown,
                       COUNT(*) FILTER (WHERE status='available') OVER section group_k,
                       COUNT(*) FILTER (WHERE status='wishlisted') OVER section group_m,
                       COUNT(*) FILTER (WHERE status!='ignored') OVER section group_n,
                       COUNT(*) OVER section group_total
                   FROM ({sql} LIMIT -1) m LEFT JOIN {entities} ON {credit}
                   {where}
                   WINDOW section AS (PARTITION BY e.source,e.id)"""

    def list_scenes(self, tracker, filters=None, page=1, sort='date', page_size=25, direction=None,
                    group_by=None, studio_search='', studio_only=None,
                    coappearance_search='', coappearance_only=None, coappearance_genders=None, folds=None):
        page_size = max(1, min(1000, int(page_size)))
        fields = {'date': "NULLIF(s.date,'')", 'oldest': "NULLIF(s.date,'')", 'title': 's.title COLLATE NOCASE',
                  'created': "julianday(json_extract(s.metadata,'$.created'))", 'updated': "julianday(s.updated)",
                  'duration': "CAST(json_extract(s.metadata,'$.duration') AS REAL)"}
        field = fields.get(sort, fields['date'])
        if sort in ('popularity','trending'):
            if tracker in ('@wishlist', '@recent'):
                raise ValueError('Rankings are only available within a tracker')
            ranks = self.meta('rankings:'+tracker, {}).get('ranks', {}).get(sort, {})
            self.db.create_function('rank_score', 1, ranks.get)
            field = 'rank_score(s.id)'
        default = 'ASC' if sort in ('oldest','title') else 'DESC'
        direction = str(direction or default).upper()
        if direction not in ('ASC','DESC'):
            raise ValueError('Invalid sort direction')
        sql, args, visible = self.matches(tracker, filters, field, by_added=sort == 'created')
        order = f'page.sort_key {direction} NULLS LAST,page.source,page.id'
        group_fields = ''
        grouped = group_by in ('studio', 'coappearance')
        folding = grouped and folds is not None
        page_source = f'SELECT * FROM matches page WHERE {visible}'
        extra_ctes = join_condition = ''
        if grouped:
            search, only = ((studio_search, studio_only) if group_by == 'studio'
                            else (coappearance_search, coappearance_only))
            grouping = scene_grouping(dict(kind=group_by, search=search, only=only, genders=coappearance_genders))
            sql = self.grouped_matches(sql, args, visible, tracker, grouping, folding)
            order = 'casefold(page.group_name) NULLS LAST,page.group_source,page.group_id,' + order
            group_fields = ('page.group_source,page.group_id,page.group_name,page.group_shown,'
                            'page.group_k,page.group_m,page.group_n,page.group_total,')
        if folding:
            if (not isinstance(folds, dict) or not isinstance(folds.get('all'), bool)
                    or not isinstance(folds.get('exceptions'), list)
                    or not all(isinstance(key, str) for key in folds['exceptions'])):
                raise ValueError('Invalid collapsed groups')
            exceptions = set(folds['exceptions'])
            def folded(source, ident):
                return folds['all'] != (f"{source or ''}:{ident or ''}" in exceptions)
            self.db.create_function('folded', 2, folded, deterministic=True)
            # Keep one header per folded group in the scrolling order. Never fetch
            # its scene metadata, and keep the progress statistics independent.
            extra_ctes = f"""visible_rows AS (
                SELECT *, folded(group_source,group_id) closed FROM matches WHERE {visible} LIMIT -1
            ), display_rows AS (
                SELECT * FROM visible_rows WHERE NOT closed OR rid=group_first
            ),"""
            page_source = 'SELECT * FROM display_rows page'
            join_condition = 'AND NOT page.closed'
            group_fields += 'page.closed,(SELECT COUNT(*) FROM display_rows) row_total,'
        stats = f'SELECT {COUNTS}, COUNT(*) FILTER (WHERE {visible}) shown FROM matches'
        if group_by == 'coappearance':
            # Page by appearances, but each scene contributes to the overall
            # progress and visible scene count only once, even after a search.
            stats = f"""SELECT {COUNTS}, COUNT(*) FILTER (WHERE {visible}) scene_total,
                        COALESCE(SUM(appearances) FILTER (WHERE {visible}),0) shown
                        FROM (SELECT status, COUNT(*) appearances FROM matches GROUP BY rid)"""
        # Share one snapshot of matching IDs between counts and sorting. Only
        # fetch metadata and local copies for the requested page, even on deep pages.
        rows = self.rows(f"""WITH matches AS ({sql} LIMIT -1),
            stats AS ({stats}),
            {extra_ctes}
            page AS ({page_source} ORDER BY {order} LIMIT ? OFFSET ?)
            SELECT stats.*,s.*,page.status,{group_fields}
                (SELECT json_group_array(local_id) FROM
                    (SELECT local_id FROM availability a WHERE a.source=s.source AND a.scene=s.id
                     ORDER BY CAST(local_id AS INTEGER))) local_ids
            FROM stats LEFT JOIN page ON 1 LEFT JOIN scenes s ON s.rowid=page.rid {join_condition}
            ORDER BY {order}""",
            [*args, page_size, (max(1, int(page))-1)*page_size])
        counters = {key: rows[0][key] for key in ('k','m','n','total')}
        result = {'total': rows[0]['shown'], 'counters': counters}
        if group_by == 'coappearance':
            result['scene_total'] = rows[0]['scene_total']
        if folding:
            result.update(row_total=rows[0]['row_total'], groups=[])
        if rows[0]['id'] is None and not rows[0].get('closed'):
            rows = []
        scenes = []
        for row in rows:
            for key in (*counters, 'shown', 'scene_total'):
                row.pop(key, None)
            if grouped:
                group = dict(
                    source=row.pop('group_source') or '', id=row.pop('group_id') or '',
                    name=row.pop('group_name') or '', total=row.pop('group_shown'),
                    counters={key: row.pop('group_' + key) for key in counters})
                if folding:
                    row.pop('row_total')
                    if not result['groups'] or result['groups'][-1] != group:
                        result['groups'].append(group)
                    if row.pop('closed'):
                        continue
                row[group_by + '_group'] = group
            row['available'] = row['status'] == 'available'
            row['metadata'] = json.loads(row['metadata'])
            row['local_ids'] = json.loads(row['local_ids'])
            scenes.append(row)
        if folding:
            result['row_count'] = len(rows)
        return {**result, 'scenes': scenes}

    def match_count(self, tracker, filters):
        sql, args, visible = self.matches(tracker, filters)
        return self.one(f"SELECT COUNT(*) n FROM ({sql}) WHERE {visible}", args)['n']

    def review_count(self, tracker, filters):
        sql, args, visible = self.matches(tracker, filters)
        return self.one(f"SELECT COUNT(*) n FROM ({sql}) WHERE {visible} AND status!='available'", args)['n']

    def review(self, tracker, filters, ids, preference, expected_count=None, additions=None):
        if preference not in ('unreviewed', 'wishlisted', 'ignored'):
            raise ValueError('Invalid review choice')
        sql, args, visible = self.matches(tracker, filters)
        where = visible + " AND status!='available'"
        if ids is not None:
            if not ids:
                return 0
            if len(ids) > 500:
                raise ValueError('Too many selected scenes')
            where += ' AND id IN (' + ','.join('?' for _ in ids) + ')'
            args.extend(ids)
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            if ids is None and expected_count is not None and self.review_count(tracker, filters) != expected_count:
                raise ValueError('Matching scenes changed; preview and confirm the bulk action again')
            return self.update_reviews(preference, f'rowid IN (SELECT rid FROM ({sql}) WHERE {where})', args, additions)

    def facets(self, tracker, filters=None, kind=None):
        sql, args, _ = self.matches(tracker, filters)
        if kind is not None and kind not in ENTITIES:
            raise ValueError('Unknown picker')
        # A picker needs one kind. Restrict the indexed join before grouping to
        # avoid reading thousands of unrelated names and studio metadata blobs.
        types = "e.kind IN ('performer','studio_tree','tag')"
        if kind:
            types = 'e.kind=?'
            args.append('studio_tree' if kind == 'studio' else kind)
        # Resolve availability before the entity join. Group on the covering
        # index, then fetch names and studio chains once per group.
        rows = self.rows(f"""SELECT e.kind,e.id,e.name,e.gender,k,m,n,total,
            CASE WHEN e.kind='studio_tree' THEN
                (SELECT json_extract(metadata,'$.studio') FROM scenes WHERE rowid=g.rid) END studio
            FROM (SELECT e.rowid entity,m.rid,{COUNTS}
                  FROM ({sql} LIMIT -1) m JOIN entities e ON e.source=m.source AND e.scene=m.id
                  WHERE {types} GROUP BY e.kind,e.id) g
            JOIN entities e ON e.rowid=g.entity ORDER BY e.kind,total DESC,e.name""", args)
        for row in rows:
            studio = row.pop('studio')
            if row['kind'] == 'studio_tree':
                row['kind'] = 'studio'
                node = json.loads(studio) if studio else None
                while node and node['id'] != row['id']:
                    node = node.get('parent')
                row['parent_id'] = (node.get('parent') or {}).get('id') if node else None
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
            if tracker.get('id'):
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

    def new_job(self, kind, tracker=None, source=None, extra=None):
        with self.db:
            return self.insert_job(kind, tracker, source, extra)

    def insert_job(self, kind, tracker=None, source=None, extra=None):
        active = kind != 'updates' and self.one("SELECT id FROM jobs WHERE status IN ('queued','running','paused','error') AND kind=? AND COALESCE(tracker,'')=COALESCE(?,'') AND COALESCE(source,'')=COALESCE(?,'')", (kind, tracker, source))
        if active:
            raise ValueError('An unfinished job already exists. Resume or cancel it first.')
        if tracker and self.one("SELECT id FROM jobs WHERE tracker=? AND status IN ('queued','running','paused','error') AND kind IN ('full','new')", (tracker,)):
            raise ValueError('This tracker already has an unfinished catalog job')
        ident, token = str(uuid.uuid4()), str(uuid.uuid4())
        now = time.time()
        self.db.execute('INSERT INTO jobs(id,token,kind,tracker,source,status,started,touched,extra) VALUES (?,?,?,?,?,?,?,?,?)', (ident, token, kind, tracker, source, 'queued', now, now, encode(extra or {})))
        return self.one('SELECT * FROM jobs WHERE id=?', (ident,))
