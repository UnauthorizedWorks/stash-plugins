"""On-demand fallback artwork for direct StashDB studio credits."""
import base64
import email.utils
import fcntl
import hashlib
import os
import re
import time
import urllib.error
import urllib.request
import uuid

from clients import HTTPFailure
from jobs import box_for, pace
from store import source_key


STASHDB = 'https://stashdb.org/graphql'
SOURCE = source_key(STASHDB)
ID = re.compile(r'[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}')
MAX_BYTES = 4 * 1024 * 1024
SVG_PREFIX = 'data:image/svg+xml;base64,'


def lookup(box, ids):
    # StashDB provides findStudio(id:), so use aliases to fetch a batch in one request.
    variables = {f's{i}': ident for i, ident in enumerate(ids)}
    params = ','.join('$' + key + ':ID!' for key in variables)
    fields = ' '.join(key + ':findStudio(id:$' + key + '){id deleted images{id url}}' for key in variables)
    rows = box.gql('query(' + params + '){' + fields + '}', variables)
    result = {}
    for key, ident in variables.items():
        row = rows.get(key)
        if not row or row.get('deleted') or row.get('id') != ident:
            continue
        for image in row.get('images') or []:
            image_id = image.get('id') or ''
            if ID.fullmatch(image_id) and image.get('url') == 'https://stashdb.org/images/' + image_id:
                result[ident] = image_id
                break
    return result


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(image_id):
    # No browser URLs, cookies or API keys on image downloads.
    request = urllib.request.Request('https://stashdb.org/images/' + image_id,
                                     headers={'User-Agent': 'stash-completionist/0.2.0'})
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=6) as response:
            kind = response.headers.get_content_type()
            raw = response.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as exc:
        raise HTTPFailure(exc.code, exc.headers.get('Retry-After')) from None
    if not raw or len(raw) > MAX_BYTES:
        raise ValueError('Invalid logo size')
    if kind == 'image/svg+xml' and len(raw) <= 512 * 1024 and b'<svg' in raw:
        # Never serve active XML on Stash's origin. Keep only encoded text on disk
        # and return a data URL for the browser's isolated image renderer.
        return 'txt', base64.b64encode(raw)
    for mime, ext, signature in (
        ('image/png', 'png', b'\x89PNG\r\n\x1a\n'), ('image/jpeg', 'jpg', b'\xff\xd8\xff'),
        ('image/gif', 'gif', b'GIF8'), ('image/webp', 'webp', b'RIFF'),
    ):
        if kind == mime and raw.startswith(signature) and (ext != 'webp' or raw[8:12] == b'WEBP'):
            return ext, raw
    raise ValueError('Unsupported logo format')


def logo_path(ident, extension):
    name = hashlib.sha256((SOURCE + ':' + ident).encode()).hexdigest()
    return 'studio-logos/' + name + '.' + extension


def save(store, ident, image_id):
    extension, data = download(image_id)
    relative = logo_path(ident, extension)
    target = store.data / 'thumbnails' / relative
    target.parent.mkdir(exist_ok=True)
    temporary = store.data / 'tmp' / (uuid.uuid4().hex + '.part')
    try:
        temporary.write_bytes(data)
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)
    with store.db:
        store.set_meta('studio-logo:' + ident, extension)
    return SVG_PREFIX + data.decode('ascii') if extension == 'txt' else relative


def studio_logos(store, stash, source, ids):
    if source != SOURCE or not isinstance(ids, list) or not 1 <= len(ids) <= 8:
        raise ValueError('Invalid studio logo batch')
    if any(not isinstance(ident, str) or not ID.fullmatch(ident) for ident in ids):
        raise ValueError('Invalid studio ID')
    # Only accept studios already credited in this plugin's StashDB catalog.
    marks = ','.join('?' for _ in ids)
    rows = store.rows(f"""SELECT DISTINCT id FROM entities INDEXED BY entities_filter
                          WHERE source=? AND kind='studio' AND id IN ({marks})""", [SOURCE, *ids])
    logos = {}
    with (store.data / 'tmp' / 'studio-logos.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        missing = []
        for row in rows:
            ident = row['id']
            value = store.meta('studio-logo:' + ident)
            if value in ('png', 'jpg', 'webp', 'gif', 'txt'):
                relative = logo_path(ident, value)
                path = store.data / 'thumbnails' / relative
                try:
                    if path.is_file() and 0 < path.stat().st_size <= MAX_BYTES:
                        logos[ident] = SVG_PREFIX + path.read_text('ascii') if value == 'txt' else relative
                        continue
                except (OSError, UnicodeError):
                    pass
            elif isinstance(value, (int, float)) and value > time.time():
                continue
            missing.append(ident)
        if missing and not store.meta('quiesced') and store.meta('studio-logo:retry', 0) <= time.time():
            fetch_missing(store, stash, missing, logos)
    return {'logos': logos}


def fetch_missing(store, stash, missing, logos):
    try:
        box = box_for(store, stash, SOURCE)
        if box.url != STASHDB:
            return
        pace(store, SOURCE, store.meta('request_interval', 1))
        images = lookup(box, missing)
    except (RuntimeError, ValueError, OSError) as exc:
        backoff(store, exc)
        return
    for ident in missing:
        if ident in images:
            pace(store, 'images', 0.25)
            try:
                logos[ident] = save(store, ident, images[ident])
                continue
            except HTTPFailure as exc:
                if exc.status == 429 or exc.status >= 500:
                    backoff(store, exc)
                    return
            except (urllib.error.URLError, TimeoutError) as exc:
                backoff(store, exc)
                return
            except ValueError:
                pass
        # Missing or unusable artwork can change at the source.
        with store.db:
            store.set_meta('studio-logo:' + ident, time.time() + 86400)


def backoff(store, error):
    retry = getattr(error, 'retry_after', '') or ''
    until = time.time() + 60
    if retry:
        try:
            deadline = time.time() + int(retry) if retry.isdigit() else email.utils.parsedate_to_datetime(retry).timestamp()
            until = max(until, deadline)
        except (ValueError, OverflowError, TypeError):
            pass
    with store.db:
        store.set_meta('studio-logo:retry', until)
