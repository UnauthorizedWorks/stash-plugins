"""Small HTTP clients; all credentials remain in the worker process."""
import json
from pathlib import Path
import re
import urllib.error
import urllib.request
from store import endpoint


def plugin_version():
    manifest = Path(__file__).resolve().parents[1] / 'stash-completionist.yml'
    if manifest.is_file():
        match = re.search(r'^version: ([0-9.]+(?:-beta[.0-9]*)?)$', manifest.read_text(), re.MULTILINE)
        if match:
            return match.group(1)
    return 'dev'


VERSION = plugin_version()
USER_AGENT = 'stash-completionist/' + VERSION


class HTTPFailure(RuntimeError):
    def __init__(self, status, retry_after=None, message=None):
        super().__init__(message or 'Remote HTTP %s' % status)
        self.status = status
        self.retry_after = retry_after


def graphql(url, query, variables=None, headers=None):
    request = urllib.request.Request(url, data=json.dumps({'query': query, 'variables': variables or {}}).encode(), headers={'Content-Type': 'application/json', 'User-Agent': USER_AGENT, **(headers or {})})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            body = json.load(response)
    except urllib.error.HTTPError as exc:
        raise HTTPFailure(exc.code, exc.headers.get('Retry-After')) from None
    except (urllib.error.URLError, TimeoutError):
        raise HTTPFailure(0) from None
    if body.get('errors'):
        # GraphQL messages are useful schema diagnostics; never include query variables/keys.
        raise RuntimeError('; '.join(str(e.get('message', 'GraphQL error'))[:300] for e in body['errors']))
    return body.get('data') or {}


class Stash:
    def __init__(self, fragment):
        conn = fragment.get('server_connection') or {}
        scheme = conn.get('Scheme', 'http')
        host = conn.get('Host') or '127.0.0.1'
        if host in ('0.0.0.0', '::', '[::]'):
            host = '127.0.0.1'
        if ':' in host and not host.startswith('['):
            host = '[' + host + ']'
        self.url = '%s://%s:%s/graphql' % (scheme, host, conn.get('Port', 9999))
        self.headers = {}
        cookie = conn.get('SessionCookie') or {}
        if cookie.get('Name') and cookie.get('Value'):
            self.headers['Cookie'] = cookie['Name'] + '=' + cookie['Value']
        if conn.get('ApiKey'):
            self.headers['ApiKey'] = conn['ApiKey']

    def gql(self, query, variables=None):
        return graphql(self.url, query, variables, self.headers)

    def boxes(self):
        try:
            return self.gql('{configuration{general{stashBoxes{name endpoint api_key max_requests_per_minute}}}}')['configuration']['general']['stashBoxes']
        except RuntimeError as exc:
            if 'max_requests_per_minute' not in str(exc):
                raise
            return self.gql('{configuration{general{stashBoxes{name endpoint api_key}}}}')['configuration']['general']['stashBoxes']

    def enqueue(self, job):
        return self.gql('mutation($args:Map!,$description:String!){runPluginTask(plugin_id:"stash-completionist",description:$description,args_map:$args)}', {'args': {'op': 'tick', 'job': job['id'], 'token': job['token']}, 'description': 'Completionist: ' + job['kind']})['runPluginTask']

    def entity(self, kind, ident):
        name = 'findPerformer' if kind == 'performer' else 'findStudio'
        return self.gql('query($id:ID!){%s(id:$id){id name stash_ids{endpoint stash_id}}}' % name, {'id': ident})[name]

    def search(self, kind, text):
        field, plural = ('findPerformers', 'performers') if kind == 'performer' else ('findStudios', 'studios')
        result = self.gql('query($q:String!){%s(filter:{q:$q,per_page:30,sort:"name",direction:ASC}){count %s{id name stash_ids{endpoint stash_id}}}}' % (field, plural), {'q': text})[field]
        return result[plural]

    def library_page(self, page):
        return self.gql('query($page:Int!){findScenes(filter:{page:$page,per_page:500,sort:"id",direction:ASC}){count scenes{id updated_at files{id} stash_ids{endpoint stash_id}}}}', {'page': page})['findScenes']


class Box:
    def __init__(self, config, admit=lambda call: call()):
        self.admit = admit
        self.url = endpoint(config['endpoint'])
        self.headers = {'ApiKey': config.get('api_key', '')}

    def gql(self, query, variables=None):
        return self.admit(lambda: graphql(self.url, query, variables, self.headers))

    def capabilities(self):
        result = self.gql('''{scene:__type(name:"Scene"){fields{name}} input:__type(name:"SceneQueryInput"){inputFields{name}} sorts:__type(name:"SceneSortEnum"){enumValues{name}} performer:__type(name:"Performer"){fields{name}} studio:__type(name:"Studio"){fields{name}}}''')
        fields = [f['name'] for f in (result.get('scene') or {}).get('fields', [])]
        inputs = [f['name'] for f in (result.get('input') or {}).get('inputFields', [])]
        sorts = [f['name'] for f in (result.get('sorts') or {}).get('enumValues', [])]
        if not all(f in fields for f in ('id', 'title', 'performers', 'studio', 'tags', 'images')) or 'performers' not in inputs:
            raise ValueError('This source does not expose a compatible StashBox catalog schema')
        return {'fields': fields, 'inputs': inputs, 'sorts': sorts,
                'profile': {kind: [f['name'] for f in (result.get(kind) or {}).get('fields', [])]
                            for kind in ('performer','studio')},
                'gender': 'gender' in [f['name'] for f in (result.get('performer') or {}).get('fields', [])]}

    def scene_fields(self, capabilities, portraits=False):
        fields = capabilities['fields']
        date = 'release_date' if 'release_date' in fields else 'date'
        extra = ' '.join(f for f in ('details', 'duration', 'updated', 'created', 'deleted', 'code') if f in fields)
        parent = 'id name'
        for _ in range(8):
            parent = 'id name parent{' + parent + '}'
        performer = 'id name' + (' gender' if capabilities['gender'] else '')
        if portraits:
            profile = capabilities.get('profile', {}).get('performer', [])
            if 'images' in profile:
                performer += ' images{url}'
            elif 'thumbnail' in profile:
                performer += ' thumbnail{url}'
        return 'id title ' + date + ' ' + extra + ' urls{url} images{id url} studio{' + parent + '} tags{id name} performers{performer{' + performer + '}}'

    def by_ids(self, ids, capabilities):
        return self.gql('query($ids:[ID!]!){findScenes(ids:$ids){' + self.scene_fields(capabilities) + '}}', {'ids': ids})['findScenes']

    def query_scenes(self, filters, capabilities):
        sample = filters.get('sort') == 'TRENDING' and filters.get('page') == 1
        fields = self.scene_fields(capabilities, portraits=sample)
        query = 'query($input:SceneQueryInput!){queryScenes(input:$input){count scenes{' + fields + '}}}'
        return self.gql(query, {'input': filters})['queryScenes']

    def page(self, tracker, page, capabilities, ranking=None):
        query = 'query($input:SceneQueryInput!){queryScenes(input:$input){count scenes{' + ('id' if ranking else self.scene_fields(capabilities)) + '}}}'
        filters = {'page': page, 'per_page': capabilities.get('page_size',25), 'direction': 'DESC', 'sort': 'UPDATED_AT' if 'UPDATED_AT' in capabilities['sorts'] else 'DATE'}
        if ranking:
            filters['sort'] = ranking
        if tracker['kind'] == 'performer':
            filters['performers'] = {'value': [tracker['remote_id']], 'modifier': 'INCLUDES'}
        elif tracker['descendants']:
            if 'parentStudio' not in capabilities['inputs']:
                raise ValueError('Source lacks descendant-studio queries; use an exact-studio tracker')
            filters['parentStudio'] = tracker['remote_id']
        else:
            filters['studios'] = {'value': [tracker['remote_id']], 'modifier': 'INCLUDES'}
        return self.gql(query, {'input': filters})['queryScenes']
