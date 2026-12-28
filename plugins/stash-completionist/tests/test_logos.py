import base64
import json
import sys
import tempfile
import unittest
from email.message import Message
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
from logos import SOURCE, STASHDB
from main import dispatch
from store import Store


FIRST, SECOND, PARENT, UNKNOWN, RASTER, VECTOR = (str(UUID(int=i)) for i in range(1, 7))
IMAGES = 'https://stashdb.org/images/'
PNG = b'\x89PNG\r\n\x1a\n'
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"></svg>'


class StudioLogoTests(unittest.TestCase):
    def setUp(self):
        self.root = self.enterContext(tempfile.TemporaryDirectory())
        self.store = Store(self.root)
        self.addCleanup(self.store.db.close)
        with self.store.db:
            self.store.db.execute("INSERT INTO sources VALUES (?,?,'StashDB',NULL)", (SOURCE, STASHDB))
            self.store.db.execute("INSERT INTO trackers(id,source,kind,remote_id,local_id,name) "
                                  "VALUES ('t',?,'performer','p','1','Example')", (SOURCE,))
            self.store.ingest(self.store.tracker('t'), 'seed', [
                dict(id='a', studio=dict(id=FIRST, name='Moon', parent=dict(id=PARENT, name='Sky'))),
                dict(id='b', studio=dict(id=SECOND, name='Star'))])
        self.stash = Mock()
        self.stash.boxes.return_value = [dict(endpoint=STASHDB, api_key='fictional-key')]
        self.images = {FIRST: [dict(id=RASTER, url=IMAGES + RASTER)],
                       SECOND: [dict(id=VECTOR, url=IMAGES + VECTOR)]}
        self.enterContext(patch('logos.pace'))
        self.graphql = self.enterContext(patch('urllib.request.urlopen', side_effect=self.lookup))
        self.download = self.enterContext(patch('urllib.request.build_opener')).return_value.open
        self.download.side_effect = self.image

    def lookup(self, request, timeout):
        variables = json.loads(request.data)['variables']
        rows = {key: dict(id=ident, images=self.images[ident]) for key, ident in variables.items()}
        return BytesIO(json.dumps(dict(data=rows)).encode())

    def image(self, request, timeout):
        vector = request.full_url == IMAGES + VECTOR
        response = BytesIO(SVG if vector else PNG)
        response.headers = Message()
        response.headers['Content-Type'] = 'image/svg+xml' if vector else 'image/png'
        return response

    def logos(self, *ids, source=SOURCE, store=None):
        args = dict(op='studio_logos', source=source, ids=list(ids))
        return dispatch(store or self.store, self.stash, args)['logos']

    def test_one_lookup_for_direct_credits_and_persistent_encoded_artwork(self):
        result = self.logos(SECOND, FIRST, SECOND, PARENT, UNKNOWN)
        self.graphql.assert_called_once()
        request = self.graphql.call_args.args[0]
        self.assertEqual(request.full_url, STASHDB)
        self.assertEqual(request.get_header('Apikey'), 'fictional-key')
        body = json.loads(request.data)
        self.assertEqual(body['query'].count('findStudio('), 2)
        self.assertCountEqual(body['variables'].values(), [FIRST, SECOND])
        images = [call.args[0] for call in self.download.call_args_list]
        self.assertCountEqual([r.full_url for r in images], [IMAGES + RASTER, IMAGES + VECTOR])
        for image in images:
            self.assertEqual({key.lower() for key, _ in image.header_items()}, {'user-agent'})
        thumbnails = self.store.data / 'thumbnails'
        self.assertEqual((thumbnails / result[FIRST]).read_bytes(), PNG)
        encoded = base64.b64encode(SVG)
        self.assertEqual(result[SECOND], 'data:image/svg+xml;base64,' + encoded.decode('ascii'))
        self.assertEqual([p.read_bytes() for p in thumbnails.glob('studio-logos/*.txt')], [encoded])
        reopened = Store(self.root)
        self.addCleanup(reopened.db.close)
        self.assertEqual(self.logos(FIRST, SECOND, store=reopened), result)
        self.stash.boxes.assert_called_once()
        self.assertEqual(self.download.call_count, 2)

    def test_invalid_or_uncredited_studios_never_contact_source(self):
        for batch in ([], [FIRST] * 9, ['invalid'], [FIRST, None]):
            with self.assertRaises(ValueError):
                self.logos(*batch)
        with self.assertRaises(ValueError):
            self.logos(FIRST, source='other')
        self.assertEqual(self.logos(PARENT, UNKNOWN), {})
        self.stash.boxes.assert_not_called()

    def test_other_endpoint_cannot_impersonate_the_official_source(self):
        other = 'https://other.example/graphql'
        with self.store.db:
            self.store.db.execute('UPDATE sources SET endpoint=?', (other,))
        self.stash.boxes.return_value = [dict(endpoint=other)]
        self.assertEqual(self.logos(FIRST), {})
        self.graphql.assert_not_called()

    @patch('logos.time.time', return_value=100)
    def test_missing_and_offsite_artwork_are_cached_temporarily(self, clock):
        self.images = {FIRST: [], SECOND: [dict(id=VECTOR, url='https://other.example/images/' + VECTOR)]}
        self.assertEqual(self.logos(FIRST, SECOND), {})
        self.assertEqual(self.logos(FIRST, SECOND), {})
        self.graphql.assert_called_once()
        self.download.assert_not_called()
        clock.return_value += 86401
        self.logos(FIRST)
        self.assertEqual(self.graphql.call_count, 2)

    @patch('logos.time.time', return_value=100)
    def test_rate_limit_respects_retry_after_across_batches(self, clock):
        self.download.side_effect = HTTPError(IMAGES + RASTER, 429, 'Later', {'Retry-After': '120'}, None)
        self.assertEqual(self.logos(FIRST), {})
        clock.return_value += 90
        self.assertEqual(self.logos(SECOND), {})
        self.graphql.assert_called_once()
        clock.return_value += 31
        self.download.side_effect = self.image
        self.assertIn(FIRST, self.logos(FIRST))

    def test_lookup_error_preserves_cached_results_and_defers_retries(self):
        cached = self.logos(FIRST)
        self.graphql.side_effect = TimeoutError()
        self.assertEqual(self.logos(FIRST, SECOND), cached)
        self.assertEqual(self.logos(SECOND), {})
        self.assertEqual(self.graphql.call_count, 2)

    def test_clear_thumbnails_removes_files_and_cache_entries(self):
        self.images[SECOND] = []
        path = self.store.data / 'thumbnails' / self.logos(FIRST, SECOND)[FIRST]
        with self.store.db:
            self.store.set_meta('studio-logo:retry', 100)
        dispatch(self.store, self.stash, dict(op='clear_thumbnails', confirmed=True))
        self.assertFalse(path.exists())
        self.assertEqual(self.store.rows("SELECT key FROM meta WHERE key GLOB 'studio-logo:*'"), [])
        self.assertIn(FIRST, self.logos(FIRST))
