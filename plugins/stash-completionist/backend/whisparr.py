"""Whisparr Eros v3. Only the worker reads the saved key."""
import http.client
import json
import os
import tempfile
import urllib.error
import urllib.request
from urllib.parse import urlsplit, urlunsplit

from clients import HTTPFailure


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def base_url(value):
    try:
        url = urlsplit(value.strip())
        if (url.scheme in ('http', 'https') and url.hostname and url.username is None
                and not url.query and not url.fragment and (url.port is None or url.port > 0)
                and not any(c.isspace() or c == '\\' for c in value.strip())):
            path = url.path.rstrip('/').removesuffix('/api/v3')
            return urlunsplit((url.scheme, url.netloc.lower(), path, '', ''))
    except (ValueError, AttributeError):
        pass
    raise ValueError('Enter an HTTP or HTTPS Whisparr URL without credentials, query or fragment.')


def read_config(store):
    try:
        return json.loads((store.data / 'whisparr.json').read_text(encoding='utf-8'))
    except FileNotFoundError:
        return None


def public_config(config):
    if not config:
        return None
    return {key: config[key] for key in ('url', 'root', 'profile', 'auto', 'search')}


def write_config(store, config):
    path = store.data / 'whisparr.json'
    if config is None:
        path.unlink(missing_ok=True)
        return
    # NamedTemporaryFile creates a private (0600) file even outside the launcher.
    with tempfile.NamedTemporaryFile(dir=store.data / 'tmp', suffix='.part', delete=False,
                                     mode='w', encoding='utf-8') as temp:
        json.dump(config, temp)
    os.replace(temp.name, path)


def connection(store, args):
    url = base_url(args.get('url'))
    key = args.get('api_key', '')
    if not key:
        saved = read_config(store)
        if not saved or saved['url'] != url:
            raise ValueError('Enter the API key for this Whisparr URL.')
        key = saved['api_key']
    if not isinstance(key, str) or not key or len(key) > 256 or not all('!' <= c <= '~' for c in key):
        raise ValueError('Invalid Whisparr API key.')
    return {'url': url, 'api_key': key}


def validated_config(store, args):
    config = connection(store, args)
    profile, root = args.get('profile'), args.get('root')
    saved = read_config(store)
    # Allow disabling automatic sync or search even when the server is offline.
    if saved and all(saved[k] == value for k, value in {**config, 'profile': profile, 'root': root}.items()):
        options = saved['options']
    else:
        options = Whisparr(config).options()
    if type(profile) is not int or not any(p['id'] == profile for p in options['profiles']) or root not in options['roots']:
        raise ValueError('Test the connection and select a Whisparr root folder and quality profile.')
    return dict(config, profile=profile, options=options, root=root,
                auto=args.get('auto') is True, search=args.get('search') is True)


class Whisparr:
    def __init__(self, config):
        self.config = config
        self.opener = urllib.request.build_opener(NoRedirects())

    def request(self, route, payload=None):
        data = json.dumps(payload).encode() if payload is not None else None
        request = urllib.request.Request(self.config['url'] + '/api/v3/' + route, data=data,
                                         headers={'Accept': 'application/json', 'Content-Type': 'application/json'})
        request.add_unredirected_header('X-Api-Key', self.config['api_key'])
        try:
            with self.opener.open(request, timeout=10) as response:
                return json.load(response)
        except urllib.error.HTTPError as exc:
            exc.close()
            if exc.code in (401, 403):
                raise ValueError('Whisparr rejected the API key.') from None
            if 300 <= exc.code < 400:
                raise ValueError('Whisparr redirected the request. Enter the final URL.') from None
            raise HTTPFailure(exc.code, exc.headers.get('Retry-After')) from None
        except (OSError, http.client.HTTPException):
            raise HTTPFailure(0, message='Cannot reach Whisparr from Stash') from None
        except ValueError:
            raise ValueError('Invalid Whisparr response. Check the URL and API version.') from None

    def options(self):
        try:
            status = self.request('system/status')
            if (not isinstance(status, dict) or not str(status.get('appName')).lower().startswith('whisparr')
                    or not str(status.get('version')).startswith('3.')):
                raise ValueError('This integration requires Whisparr Eros v3.')
            folders = self.request('rootfolder')
            profiles = self.request('qualityprofile')
        except HTTPFailure as exc:
            if not exc.status:
                raise ValueError('Cannot reach Whisparr from Stash. Check the URL and connection.') from None
            raise ValueError(f'Whisparr returned HTTP {exc.status}. Check the URL and API version.') from None
        if not isinstance(folders, list) or not isinstance(profiles, list):
            raise ValueError('Invalid Whisparr folders or quality profiles.')
        roots = [r['path'] for r in folders if isinstance(r, dict) and isinstance(r.get('path'), str) and r['path']]
        choices = [{'id': p['id'], 'name': p['name']} for p in profiles if isinstance(p, dict)
                   and type(p.get('id')) is int and isinstance(p.get('name'), str) and p['name']]
        if not roots or not choices:
            raise ValueError('Set up a root folder and a quality profile in Whisparr first.')
        return {'roots': roots, 'profiles': choices}

    def existing(self, ids):
        if len(ids) == 1:
            rows = self.request('movie?stashId=' + ids[0])
        else:
            try:
                rows = self.request('movie/list', ids)
            except HTTPFailure as exc:
                if exc.status not in (404, 405):
                    raise
                # Older Eros builds only support one StashDB ID per lookup.
                return set().union(*(self.existing([ident]) for ident in ids))
        if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
            raise ValueError('Invalid Whisparr scene lookup response.')
        return {str(row.get('stashId') or row.get('foreignId')).lower() for row in rows}

    def add(self, ident, title):
        try:
            result = self.request('movie', {
                'title': title, 'itemType': 'scene', 'foreignId': ident, 'stashId': ident,
                'rootFolderPath': self.config['root'], 'qualityProfileId': self.config['profile'],
                'monitored': True, 'addOptions': {'monitor': 'movieOnly', 'searchForMovie': self.config['search']},
            })
        except HTTPFailure as exc:
            # A second client could have added it since the batch lookup.
            if exc.status in (400, 409) and ident in self.existing([ident]):
                return 'existing'
            raise
        if not isinstance(result, dict) or not result.get('id'):
            raise ValueError('Whisparr did not confirm the scene addition.')
        return 'added'
