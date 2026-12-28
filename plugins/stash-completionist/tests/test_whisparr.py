import io
import json
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
from clients import HTTPFailure
from main import dispatch
from store import Store, source_key
from whisparr import Whisparr, read_config
from whisparr_sync import BATCH
from test_completionist import FakeStash, scene, SOURCE, URL

A, B, C = [f'00000000-0000-4000-8000-{i:012d}' for i in range(3)]
SERVER = 'https://whisparr.example/proxy'
CONFIG = dict(url=SERVER + '/', api_key='example-key', profile=4, root='/fictional')
OPTIONS = dict(roots=['/fictional'], profiles=[{'id': 4, 'name': 'Standard'}])


class WhisparrTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Store(tmp.name)
        self.addCleanup(self.store.db.close)
        self.stash = FakeStash()
        with self.store.db:
            self.store.set_meta('library_synced', 1)
        with self.store.db:
            self.store.db.execute('INSERT INTO sources VALUES (?,?,?,NULL)', (SOURCE, URL, 'StashDB'))
            self.store.db.execute("""INSERT INTO trackers(id,source,kind,remote_id,local_id,name)
                VALUES ('t',?,'performer','p1','1','Artist')""", (SOURCE,))
            self.store.ingest(self.store.tracker('t'), 'seed', [scene(i) for i in (A, B, C, 'bad-id')])
        self.requests = []
        self.remote = set()
        opener = patch('urllib.request.OpenerDirector.open', side_effect=self.respond)
        self.http = opener.start()
        self.addCleanup(opener.stop)

    def call(self, op, **args):
        return dispatch(self.store, self.stash, dict(op=op, **args))

    def respond(self, request, timeout):
        self.assertEqual(request.get_header('X-api-key'), CONFIG['api_key'])
        self.assertTrue(request.full_url.startswith(SERVER + '/api/v3/'))
        route = request.full_url.removeprefix(SERVER + '/api/v3/')
        body = json.loads(request.data) if request.data else None
        self.requests.append((route, body))
        self.assertTrue(0 < timeout <= 20)
        if route == 'system/status':
            result = {'appName': 'Whisparr', 'version': '3.5.0', 'apiKey': 'private'}
        elif route == 'rootfolder':
            result = [{'path': '/fictional', 'freeSpace': 12}]
        elif route == 'qualityprofile':
            result = OPTIONS['profiles']
        elif route == 'movie/list' or route.startswith('movie?stashId='):
            ids = body if route == 'movie/list' else [route.split('=')[1]]
            result = [{'foreignId': i} for i in ids if i in self.remote]
        elif route == 'movie':
            self.assertNotIn(body['foreignId'], self.remote)
            self.remote.add(body['foreignId'])
            result = {'id': len(self.remote)}
        else:
            self.fail(route)
        return io.BytesIO(json.dumps(result).encode())

    def save(self, **args):
        return self.call('whisparr_save', **{**CONFIG, **args})

    def review(self, ids, preference='wishlisted', **args):
        return self.call('review', tracker='t', ids=ids, preference=preference, **args)

    def tick(self):
        job = self.stash.queued.pop(0)
        return self.call('tick', job=job['id'], token=job['token'])

    def test_connection_and_private_config(self):
        self.assertEqual(self.call('whisparr_settings'), {'eligible': 0, 'config': None, 'options': None})
        self.assertEqual(self.call('whisparr_test', **CONFIG), OPTIONS)
        self.assertIsNone(read_config(self.store))
        self.assertIsNone(self.store.one("SELECT 1 FROM sqlite_master WHERE name='whisparr_queue'"))
        result = self.save()
        self.assertEqual(result['config'], dict(url=SERVER, profile=4,
                                               root='/fictional', auto=False, search=False))
        self.assertEqual((self.store.data / 'whisparr.json').stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.call('whisparr_test', url=SERVER), OPTIONS)
        self.assertTrue(self.save(api_key='', auto=True)['config']['auto'])
        for op in ('whisparr_settings', 'dashboard', 'jobs'):
            self.assertNotIn(CONFIG['api_key'], json.dumps(self.call(op)))
        self.assertNotIn(CONFIG['api_key'], ''.join(self.store.db.iterdump()))
        self.http.reset_mock()
        with self.assertRaisesRegex(ValueError, 'API key'):
            self.call('whisparr_test', url=SERVER + '/other')
        self.http.assert_not_called()
        self.call('whisparr_disconnect', confirmed=True)
        self.assertIsNone(read_config(self.store))

    def test_invalid_inputs_and_bad_responses_do_not_replace_settings_or_leak_keys(self):
        self.save()
        original = read_config(self.store)
        for url in ('file:///test', 'http://user:pass@host', 'https://host:99999', 'not-a-url',
                    'https://host/?key=value', 'http://example.test/#other', 'http://exam ple.test'):
            with self.assertRaises(ValueError):
                self.save(url=url)
        for kwargs in (dict(profile=7), dict(root='/unknown'), dict(api_key='bad\nheader')):
            with self.assertRaises(ValueError):
                self.save(**kwargs)
        for status in (301, 401, 403, 500):
            self.http.side_effect = urllib.error.HTTPError(SERVER, status, CONFIG['api_key'], {}, None)
            with self.assertRaises(ValueError) as failure:
                self.save(api_key='replacement')
            self.assertNotIn(CONFIG['api_key'], str(failure.exception))
        self.http.side_effect = lambda *a, **k: io.BytesIO(b'{"appName":"Whisparr","version":"2.0"}')
        with self.assertRaisesRegex(ValueError, 'v3'):
            self.save(api_key='replacement')
        self.assertEqual(read_config(self.store), original)

    def test_no_outgoing_wishes_until_first_library_sync(self):
        with self.store.db:
            self.store.db.execute("DELETE FROM meta WHERE key='library_synced'")
        self.save(auto=True)
        self.http.reset_mock()
        self.review([A])
        self.assertEqual(self.call('whisparr_settings')['eligible'], 0)
        self.assertEqual(self.store.list_scenes('@wishlist')['total'], 1)
        with self.assertRaisesRegex(ValueError, 'Sync your Stash library'):
            self.call('start_job', kind='whisparr')
        self.http.assert_not_called()
        self.assertFalse(self.stash.queued)
        with self.store.db:
            self.store.set_meta('library_synced', 1)
            self.store.db.execute('INSERT INTO availability VALUES (?,?,?)', (SOURCE, A, 'local'))
        self.review([B])
        self.tick()
        self.assertEqual(self.remote, {B})

    def test_auto_can_be_disabled_offline_and_cancels_pending_work(self):
        self.save(auto=True)
        self.review([A])
        self.http.reset_mock()
        self.save(auto=False, api_key='')
        self.assertTrue(self.tick()['skipped'])
        self.review([B])
        self.assertFalse(self.stash.queued)
        self.http.assert_not_called()

    def test_global_wishlist_removal_before_tick_never_contacts_whisparr(self):
        self.save(auto=True)
        self.review([A])
        self.call('review_wishlist', items=[{'source': SOURCE, 'id': A}], preference='unreviewed')
        self.http.reset_mock()
        self.tick()
        self.http.assert_not_called()
        self.assertEqual(self.call('jobs')[0]['summary'], '1 skipped')

    def test_older_v3_lookup_and_concurrent_addition(self):
        self.save(auto=True)
        self.review([A, B])
        self.remote.add(B)
        def fallback(request, timeout):
            if request.full_url.endswith('/movie/list'):
                raise urllib.error.HTTPError(SERVER, 405, 'Method not allowed', {}, None)
            if request.full_url.endswith('/movie'):
                self.remote.add(A)
                raise urllib.error.HTTPError(SERVER, 409, 'Duplicate', {}, None)
            return self.respond(request, timeout)
        self.http.side_effect = fallback
        self.tick()
        self.assertEqual(self.call('jobs')[0]['summary'], '2 existing')

    def test_manual_sync_only_sends_missing_stashdb_scenes_and_is_repeatable(self):
        self.review(None, confirmed=True)
        with self.store.db:
            self.store.db.execute('INSERT INTO availability VALUES (?,?,?)', (SOURCE, C, 'local'))
            self.store.db.execute("INSERT INTO scenes(source,id,title,metadata,preference) VALUES (?,?,?,'{}','wishlisted')",
                                  (source_key('https://other.example/graphql'), C, 'Other catalog'))
        with self.assertRaises(ValueError):
            self.call('start_job', kind='whisparr')
        self.assertEqual(self.save(search=True)['eligible'], 2)
        self.assertFalse(self.stash.queued)
        self.requests.clear()
        self.remote.add(B)
        for _ in range(2):
            self.call('start_job', kind='whisparr')
            with self.assertRaisesRegex(ValueError, 'pending'):
                self.call('start_job', kind='whisparr')
            self.assertEqual(self.tick(), {'ok': True})
        self.assertEqual([r[0] for r in self.requests], ['movie/list', 'movie', 'movie/list'])
        self.assertEqual(set(self.requests[0][1]), {A, B})
        self.assertEqual(self.requests[1][1], {
            'title': 'Scene ' + A, 'foreignId': A, 'stashId': A, 'itemType': 'scene',
            'rootFolderPath': '/fictional', 'qualityProfileId': 4, 'monitored': True,
            'addOptions': {'monitor': 'movieOnly', 'searchForMovie': True}})
        self.assertEqual(self.call('jobs')[0]['summary'], '2 existing')
        self.assertEqual(self.store.list_scenes('@wishlist')['total'], 4)

    def test_auto_merges_new_reviews_and_rechecks_availability_before_adding(self):
        self.save(auto=True)
        self.requests.clear()
        self.assertEqual(self.review([A])['changed'], 1)
        self.review([A])
        self.review([B])
        self.call('review_wishlist', items=[{'source': SOURCE, 'id': C}], preference='wishlisted')
        self.assertEqual(self.call('jobs')[0]['total'], 3)
        self.assertEqual(len(self.stash.queued), 1)
        self.assertFalse(self.requests)
        def changed(ids):
            self.review([B], 'ignored')
            with self.store.db:
                self.store.db.execute('INSERT INTO availability VALUES (?,?,?)', (SOURCE, C, 'local'))
            return set()
        with patch.object(Whisparr, 'existing', side_effect=changed):
            self.tick()
        self.assertEqual(self.remote, {A})
        self.assertFalse(self.requests[0][1]['addOptions']['searchForMovie'])
        self.assertEqual(self.call('jobs')[0]['summary'], '1 added, 2 skipped')
        self.review([A], 'unreviewed')
        self.assertFalse(self.stash.queued)
        self.assertEqual(len(self.requests), 1)

    def test_auto_does_not_backfill_or_send_unchanged_review(self):
        self.review([A])
        self.save(auto=True)
        self.review([A])
        self.assertFalse(self.stash.queued)
        self.review(None, confirmed=True, expected_count=4)
        self.tick()
        self.assertEqual(self.remote, {B, C})

    def test_cancel_disconnect_and_stale_tasks(self):
        self.save(auto=True)
        self.review([A])
        self.call('control_job', id=self.stash.queued[0]['id'], action='cancel')
        self.review([B])
        self.assertTrue(self.tick()['skipped'])
        self.tick()
        self.assertEqual(self.remote, {B})
        self.review([C])
        self.call('whisparr_disconnect', confirmed=True)
        self.assertTrue(self.tick()['skipped'])
        self.assertEqual(self.remote, {B})
        self.assertEqual(self.store.list_scenes('@wishlist')['total'], 3)

    def test_partial_batch_resumes_after_transient_error_without_duplicate_writes(self):
        self.save(auto=True)
        self.review([A, B, C])
        original = Whisparr.add
        def add(client, ident, title):
            if ident == B:
                raise HTTPFailure(429, '300')
            return original(client, ident, title)
        with patch.object(Whisparr, 'add', add):
            self.tick()
        job = self.call('jobs')[0]
        self.assertEqual((job['status'], job['processed']), ('paused', 1))
        with patch('time.time', return_value=job['touched'] + 301):
            self.call('control_job', id=job['id'], action='resume')
            self.tick()
        self.assertEqual(self.call('jobs')[0]['summary'], '3 added')
        self.assertEqual(self.remote, {A, B, C})

    def test_rejection_does_not_block_remaining_scenes(self):
        self.save(auto=True)
        self.review([A, B])
        with patch.object(Whisparr, 'add', side_effect=[HTTPFailure(400), 'added']):
            self.tick()
        job = self.call('jobs')[0]
        self.assertEqual(job['summary'], '1 added, 1 failed')
        self.assertIn('HTTP 400', job['error'])

    def test_limited_batches_and_late_additions(self):
        self.save(auto=True)
        ids = [f'11111111-0000-4000-8000-{i:012d}' for i in range(BATCH + 1)]
        with self.store.db:
            self.store.ingest(self.store.tracker('t'), 'seed', [scene(i) for i in ids])
        self.review(ids)
        self.tick()
        self.assertEqual(len(self.remote), BATCH)
        self.assertEqual(len(self.stash.queued), 1)
        with patch.object(Whisparr, 'existing', side_effect=lambda ids: self.review([A]) and set()):
            self.tick()
        self.tick()
        self.assertEqual(self.remote, {*ids, A})
        self.assertEqual(self.call('jobs')[0]['total'], len(self.remote))

    def test_review_survives_stash_queue_failure(self):
        self.save(auto=True)
        with patch.object(self.stash, 'enqueue', side_effect=RuntimeError('Queue unavailable')):
            self.assertEqual(self.review([A]), {'changed': 1})
        self.assertEqual(self.store.list_scenes('@wishlist')['total'], 1)
        job = self.call('jobs')[0]
        self.assertEqual(job['status'], 'error')
        self.call('control_job', id=job['id'], action='resume')
        self.tick()
        self.assertEqual(self.remote, {A})
