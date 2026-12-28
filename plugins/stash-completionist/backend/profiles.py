"""Subscribe from a previously browsed scene, optionally create a local record."""

from collections import defaultdict
from hashlib import sha256
import json
import time
import threading
import uuid

from remote import box_for, capabilities
from store import encode, endpoint

_creating = threading.Lock()
_search_lock = threading.Lock()
COMMON = 'id name deleted aliases urls{url} images{url}'
FIELDS = {
    'studio': COMMON + ' parent{id}',
    'performer': COMMON + ' disambiguation gender birth_date death_date ethnicity country eye_color '
    'hair_color height cup_size band_size waist_size hip_size breast_type career_start_year '
    'career_end_year tattoos{location,description} piercings{location,description}',
}


def search(store, stash, args):
    kind, term, source = args.get('kind'), str(args.get('search') or '').strip(), args.get('source')
    if kind not in FIELDS or not 2 <= len(term) <= 120 or not isinstance(source, str):
        raise ValueError('Enter at least two characters and choose a source.')
    key = sha256(encode(['profile', source, kind, term.casefold()]).encode()).hexdigest()
    with _search_lock:
        row = store.one('SELECT * FROM browse_cache WHERE key=?', (key,))
        if row and row['fetched'] > time.time() - 600:
            items = json.loads(row['payload'])['profiles']
        else:
            box = box_for(store, stash, source, interactive=True)
            query = """query($q:String!){result:query%ss(input:{names:$q,per_page:20}){
                       items:%ss{id name}}}""" % (kind.title(), kind)
            items = box.gql(query, {'q': term})['result']['items']
            data = dict(source=source, kind=kind, profiles=items, scenes=[])
            with store.db:
                store.db.execute('INSERT OR REPLACE INTO browse_cache VALUES (?,?,?)',
                                 (key, time.time(), encode(data)))
                store.db.execute("""DELETE FROM browse_cache WHERE key IN
                    (SELECT key FROM browse_cache ORDER BY fetched DESC LIMIT -1 OFFSET 100)""")
    return dict(cache=key, items=items)


def subject(store, args):
    kind, ident = args['kind'], args['id']
    if kind not in FIELDS:
        raise ValueError('Choose a performer or studio.')
    row = store.one('SELECT payload FROM browse_cache WHERE key=?', (args['cache'],))
    if row:
        data = json.loads(row['payload'])
        if data.get('kind') == kind:
            for profile in data['profiles']:
                if profile['id'] == ident:
                    return data['source'], profile['name']
        for scene in data['scenes']:
            items = (
                [scene.get('studio')] if kind == 'studio' else [p['performer'] for p in scene['performers']]
            )
            for entity in items:
                if entity and entity['id'] == ident:
                    return data['source'], entity['name']
    raise ValueError('Reload the original page to track this profile.')


def local_matches(stash, kind, ids):
    """Stash filters by remote ID. Verify the endpoint separately for every match."""
    query = """query($ids:[String!]!,$page:Int!){matches:find%ss(filter:{page:$page,per_page:100,sort:"id",direction:ASC},
        %s_filter:{stash_ids_endpoint:{modifier:EQUALS,stash_ids:$ids}}){
        count rows:%ss{id stash_ids{endpoint stash_id}}}}""" % (kind.title(), kind, kind)
    matches = defaultdict(set)
    page = 1
    while True:
        result = stash.gql(query, {'ids': ids, 'page': page})['matches']
        rows = result['rows']
        if len(rows) != min(100, result['count'] - (page - 1) * 100):
            raise ValueError('Incomplete Stash profile lookup.')
        for item in rows:
            for sid in item['stash_ids']:
                if sid['stash_id'] in ids:
                    matches[endpoint(sid['endpoint']), sid['stash_id']].add(item['id'])
        if page * 100 >= result['count']:
            return matches
        page += 1


def exact(stash, kind, url, ident):
    linked = local_matches(stash, kind, [ident])[url, ident]
    if len(linked) > 1:
        raise ValueError('Multiple possible links. Review the Stash records first.')
    return next(iter(linked), None)


def missing_links(store, stash):
    """Resolve unlinked trackers in local batches, including both studio scopes."""
    updates = []
    for kind in FIELDS:
        pending = defaultdict(list)
        for row in store.rows("""SELECT t.id,t.remote_id,s.endpoint FROM trackers t
                                JOIN sources s ON s.id=t.source WHERE t.kind=? AND t.local_id=''""", (kind,)):
            pending[row['remote_id']].append(row)
        ids = list(pending)
        for start in range(0, len(ids), 60):
            batch = ids[start:start + 60]
            matches = local_matches(stash, kind, batch)
            for remote in batch:
                for row in pending[remote]:
                    linked = matches[row['endpoint'], remote]
                    if len(linked) == 1:
                        updates.append((next(iter(linked)), row['id']))
    return updates


def profile_input(kind, profile, url):
    values = {
        'name': profile['name'],
        'stash_ids': [{'endpoint': url, 'stash_id': profile['id']}],
        'urls': list(dict.fromkeys(u['url'] for u in profile.get('urls', []))),
    }
    aliases = {profile['name'].casefold(): profile['name']}
    for alias in profile.get('aliases', []):
        aliases.setdefault(alias.casefold(), alias)
    values['aliases' if kind == 'studio' else 'alias_list'] = list(aliases.values())[1:]
    if profile.get('images'):
        image = profile['images'][0]['url']
        if image.startswith(('http://', 'https://')):
            values['image'] = image
    if kind == 'studio':
        return values
    for field in ('disambiguation', 'gender', 'death_date', 'country'):
        values[field] = profile.get(field)
    values['birthdate'] = profile.get('birth_date')
    if (profile.get('height') or 0) > 0:
        values['height_cm'] = profile['height']
    for field in ('ethnicity', 'eye_color', 'hair_color', 'breast_type'):
        if profile.get(field):
            values['fake_tits' if field == 'breast_type' else field] = (
                profile[field].replace('_', ' ').title()
            )
    for field in ('career_start', 'career_end'):
        if profile.get(field + '_year'):
            values[field] = str(profile[field + '_year'])
    for field in ('tattoos', 'piercings'):
        values[field] = '; '.join(
            item['location'] + (', ' + item['description'] if item.get('description') else '')
            for item in profile.get(field) or []
        )
    sizes = [str(profile.get(field) or '') for field in ('band_size', 'cup_size', 'waist_size', 'hip_size')]
    if all(sizes):
        values['measurements'] = '-'.join([sizes[0] + sizes[1], *sizes[2:]]).strip('-')
    return {k: v for k, v in values.items() if v is not None and v != ''}


def link_local(store, stash, tracker, create):
    source, kind, ident = tracker['source'], tracker['kind'], tracker['remote_id']
    url = store.one('SELECT endpoint FROM sources WHERE id=?', (source,))['endpoint']
    linked = exact(stash, kind, url, ident)
    if linked or not create:
        return linked, ''
    box = box_for(store, stash, source, interactive=True)
    fields = capabilities(store, source, box)['profile'][kind]
    selection = ' '.join(f for f in FIELDS[kind].split() if f.split('{')[0] in fields)
    query = 'query($id:ID!){entity:find%s(id:$id){%s}}' % (kind.title(), selection)
    profile = box.gql(query, {'id': ident})['entity']
    if not profile or profile.get('deleted') or profile['id'] != ident:
        raise ValueError('The remote profile moved or was removed.')
    values = profile_input(kind, profile, url)
    if kind == 'studio' and profile.get('parent'):
        parent = exact(stash, kind, url, profile['parent']['id'])
        if parent:
            values['parent_id'] = parent
    schema = stash.gql(
        'query($type:String!){input:__type(name:$type){inputFields{name}}}',
        {'type': kind.title() + 'CreateInput'},
    )['input']
    supported = {f['name'] for f in schema['inputFields']}
    if not {'name', 'stash_ids'} <= supported:
        raise ValueError('This Stash version cannot link a new profile.')
    supported_values = {k: v for k, v in values.items() if k in supported}
    warning = 'Stash does not support some profile fields.' if len(supported_values) < len(values) else ''
    if profile.get('images') and 'image' not in supported_values:
        warning = 'The profile was saved without artwork.'
    # Serialize the final check and mutation across tabs and both studio scopes.
    with _creating:
        linked = exact(stash, kind, url, ident)
        if linked:
            return linked, ''
        name_query = """query($name:String!){matches:find%ss(filter:{per_page:1},
            %s_filter:{name:{modifier:EQUALS,value:$name}}){count}}""" % (kind.title(), kind)
        if stash.gql(name_query, {'name': profile['name'].strip()})['matches']['count']:
            raise ValueError('A Stash record has this name. Review its source link before retrying.')
        store.tracker(tracker['id'])
        query = 'mutation($input:%sCreateInput!){saved:%sCreate(input:$input){id}}' % (kind.title(), kind)
        try:
            return stash.gql(query, {'input': supported_values})['saved']['id'], warning
        except Exception:
            linked = exact(stash, kind, url, ident)
            if linked:
                return linked, 'Check the saved Stash profile and artwork. The response was incomplete.'
            raise ValueError(
                'Could not confirm profile creation. Check Stash and retry from this catalog.'
            ) from None


def track(store, stash, args):
    from jobs import schedule

    source, name = subject(store, args)
    kind, remote = args['kind'], args['id']
    children = int(kind == 'performer' or bool(args.get('descendants')))
    job = None
    with store.db:
        store.db.execute('BEGIN IMMEDIATE')
        existing = store.one(
            'SELECT id FROM trackers WHERE source=? AND kind=? AND remote_id=? AND descendants=?',
            (source, kind, remote, children),
        )
        ident = existing['id'] if existing else str(uuid.uuid4())
        if not existing:
            store.db.execute(
                'INSERT INTO trackers(id,source,kind,remote_id,local_id,name,descendants) VALUES (?,?,?,?,?,?,?)',
                (ident, source, kind, remote, '', name, children),
            )
            job = store.insert_job('full', ident, source, {'size': 100})
    if job:
        schedule(store, stash, job)
    tracker = store.tracker(ident)
    warning = ''
    if not tracker['local_id']:
        try:
            linked, warning = link_local(store, stash, tracker, args.get('create') is True)
            if linked:
                with store.db:
                    store.db.execute(
                        "UPDATE trackers SET local_id=? WHERE id=? AND local_id=''", (linked, ident)
                    )
        except Exception as exc:
            warning = 'Tracker saved. ' + str(exc)[:300]
    return {'id': ident, 'warning': warning}
