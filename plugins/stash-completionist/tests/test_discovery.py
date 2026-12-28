"""Entirely fictional catalogs, no outgoing network requests."""

from datetime import date, timedelta
from pathlib import Path
import sys
import json
import tempfile
import threading
import time
import unittest
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
import refresh
import remote
import scheduler
from clients import Box, HTTPFailure, Stash
from jobs import tick
from main import dispatch, run
from store import Store, source_key


URL = 'https://catalog.example/graphql'
SOURCE = source_key(URL)


def scene(key, *performers, released=(date.today() - timedelta(days=1)).isoformat(), created='2025-01-01T00:00:00Z'):
    return dict(
        id=key,
        title='Demo ' + key,
        release_date=released,
        created=created,
        updated='2025-02-01T12:00:00Z',
        images=[],
        tags=[],
        performers=[dict(performer=dict(id=p, name='Demo ' + p)) for p in performers],
        studio=dict(id='child', name='Example Studio', parent=dict(id='parent', name='Parent')),
    )


class Discovery(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name))
        self.addCleanup(self.store.db.close)
        self.db = self.store.db
        self.stash = Mock()
        self.stash.enqueue.return_value = 'queued'
        self.stash.gql.return_value = dict(matches=dict(count=0, rows=[]))
        self.stash.boxes.return_value = [{'name': 'Example', 'endpoint': URL}]
        self.call('sources')
        self.box = Mock()
        self.box.capabilities.return_value = {
            'fields': ['id', 'updated'],
            'sorts': ['DATE', 'TRENDING', 'UPDATED_AT', 'POPULARITY'],
            'inputs': ['performers', 'studios', 'parentStudio'],
            'profile': {'performer': ['id', 'name', 'aliases', 'birth_date'], 'studio': ['id', 'name']},
        }
        self.box.query_scenes.return_value = dict(count=2, scenes=[scene('a', 'p', 'q'), scene('b', 'q')])
        for path in ('explore', 'refresh', 'profiles', 'jobs'):
            mock = patch(path + '.box_for', return_value=self.box)
            mock.start()
            self.addCleanup(mock.stop)

    def call(self, operation, **args):
        return dispatch(self.store, self.stash, dict(op=operation, **args))

    def tracker(self, ident, kind='performer', source=SOURCE):
        with self.db:
            self.db.execute(
                """INSERT INTO trackers(id,source,kind,remote_id,local_id,name,complete,refreshed)
                             VALUES (?,?,?,?,'',?,1,?)""",
                (ident, source, kind, ident, ident, time.time() - 22000),
            )
        return self.store.tracker(ident)

    def recent(self, **args):
        return [s['id'] for s in self.call('browse', tracker='@recent', **args)['scenes']]

    def test_window_applies_to_the_selected_date_before_paging(self):
        def days_ago(n):
            return (date.today() - timedelta(days=n)).isoformat()

        p = self.tracker('p')
        with self.db:
            self.store.ingest(p, 'initial', [
                scene('edge', released=days_ago(29), created=None),
                scene('older', released=days_ago(30), created=None),
                scene('late', released='1991-04-04', created=days_ago(1)+'T12:00:00'),
                scene('upcoming', released=days_ago(-1), created=days_ago(1)+'T12:00:00'),
            ])
        self.assertEqual(self.recent(), ['edge', 'older', 'late'])
        self.assertEqual(self.recent(filters={'releases': '30'}), ['edge'])
        self.assertEqual(self.recent(sort='created', filters={'releases': '30'}), ['late'])
        self.assertEqual(self.recent(filters={'releases': '7'}), [])
        self.assertEqual(self.recent(filters={'releases': '90'}), ['edge', 'older'])
        self.assertEqual(self.recent(filters={'releases': 'released'}), ['edge', 'older', 'late'])
        self.assertEqual(self.recent(filters={'releases': 'upcoming'}), ['upcoming'])

    def test_recent_is_the_union_of_current_memberships(self):
        p = self.tracker('p')
        studio = self.tracker('parent', 'studio')
        other = self.tracker('second', source=self.add_source())
        with self.db:
            self.store.ingest(
                p,
                'initial',
                [
                    scene('today', released=date.today().isoformat(), created='2019-01-01T12:00:00Z'),
                    scene('later', released=(date.today() + timedelta(days=1)).isoformat()),
                    scene('unknown', released=None, created=None),
                    scene('a'),
                    scene('old', released='1991-04-04'),
                ],
            )
            self.store.ingest(studio, 'initial', [scene('a')])
            self.store.ingest(other, 'initial', [scene('a')])
            self.db.execute("UPDATE scenes SET updated='2040-01-01' WHERE id='today'")
        self.assertEqual(self.recent(), ['today', 'a', 'a', 'old'])
        self.assertEqual(self.recent(filters={'releases': 'released'}, page_size=2, page=2), ['a', 'old'])
        self.assertEqual(self.recent(sort='created', filters={'releases': 'all'})[-2:], ['today', 'unknown'])
        self.assertEqual(self.recent(filters={'releases': 'upcoming'}), ['later'])
        self.assertEqual([m['id'] for m in self.call('matches', source=SOURCE, id='a')], ['p', 'parent'])
        self.call('review_wishlist', items=[dict(source=SOURCE, id='a')], preference='wishlisted')
        self.assertEqual(self.recent().count('a'), 2)
        self.call('remove_tracker', id='p', confirmed=True)
        self.assertEqual(self.recent(), ['a', 'a'])
        self.call('remove_tracker', id='parent', confirmed=True)
        self.assertEqual(self.recent(), ['a'])
        self.assertEqual(self.call('browse', tracker='@wishlist')['total'], 1)
        self.box.query_scenes.assert_not_called()

    def add_source(self):
        url = 'https://other.example/graphql'
        with self.db:
            self.db.execute(
                "INSERT INTO sources(id,name,endpoint) VALUES (?,'Other',?)", (source_key(url), url)
            )
        return source_key(url)

    def test_review_persists_beyond_cache_and_sync_hides_owned_items(self):
        page = self.call('explore', source=SOURCE, mode='latest')
        for ident, pref in [('a', 'wishlisted'), ('b', 'ignored')]:
            self.call('review_explore', cache=page['cache'], ids=[ident], preference=pref)
        self.assertEqual(self.recent(), [])
        self.stash.enqueue.assert_not_called()
        self.call('cleanup', confirmed=True)
        self.assertEqual(self.call('browse', tracker='@wishlist')['total'], 1)
        page = self.call('explore', source=SOURCE, mode='latest')
        self.assertEqual([s['status'] for s in page['scenes']], ['wishlisted', 'ignored'])
        t = self.tracker('q')
        with self.db:
            self.store.ingest(t, 'job', self.box.query_scenes.return_value['scenes'])
        self.assertEqual(self.recent(), ['a'])
        self.stash.library_page.return_value = dict(
            count=1, scenes=[dict(id='100', files=[{}], stash_ids=[dict(endpoint=URL, stash_id='a')])]
        )
        job = self.store.new_job('sync')
        tick(self.store, self.stash, job['id'], job['token'])
        self.assertEqual(self.recent(), [])
        self.assertEqual(self.recent(filters={'statuses': ['available']}), ['a'])
        self.assertEqual(
            self.call('review_explore', cache=page['cache'], ids=['a'], preference='ignored')['changed'], 0
        )
        self.assertEqual(
            self.call('explore', source=SOURCE, mode='latest')['scenes'][0]['local_ids'], ['100']
        )

    def test_portraits_are_batched_in_the_sample_and_not_copied_into_every_card(self):
        caps = dict(fields=['date'], profile={'performer': ['images']}, gender=True)
        client = Box({'endpoint': URL})
        self.assertIn('gender images{url}', client.scene_fields(caps, portraits=True))
        self.assertNotIn('gender images{url}', client.scene_fields(caps))
        caps['profile']['performer'] = ['thumbnail']
        self.assertIn('gender thumbnail{url}', client.scene_fields(caps, portraits=True))
        sample = [scene(str(i), 'p') for i in range(100)]
        for row in sample:
            row['performers'][0]['performer'].update(
                images=[dict(url='https://catalog.example/portrait')], gender='NON_BINARY'
            )
        self.box.query_scenes.return_value = dict(count=174025, scenes=sample)
        first = self.call('explore', source=SOURCE, mode='trending')
        second = self.call('explore', source=SOURCE, mode='trending', page=2)
        people = self.call('explore', source=SOURCE, mode='people')
        self.assertEqual(self.box.query_scenes.call_count, 1)
        self.assertEqual(self.box.query_scenes.call_args.args[0]['per_page'], 100)
        self.assertEqual((len(first['scenes']), first['total']), (20, 174025))
        self.assertEqual(second['scenes'][0]['id'], '20')
        self.assertEqual(people['people'][0]['portrait'], 'https://catalog.example/portrait')
        self.assertEqual(people['people'][0]['gender'], 'NON_BINARY')
        self.assertNotIn('images', first['scenes'][0]['metadata']['performers'][0]['performer'])
        self.assertEqual(self.store.one('SELECT payload FROM browse_cache')['payload'].count('/portrait'), 1)

    def test_trending_reuses_sample_and_counts_distinct_scenes(self):
        self.box.query_scenes.return_value = dict(
            count=241, scenes=[scene('x', 'p', 'p', 'q'), scene('y', 'r', 'q'), scene('z', 'r')]
        )
        page = self.call('explore', source=SOURCE, mode='trending', size=20)
        people = self.call('explore', source=SOURCE, mode='people', size=50)
        self.assertEqual(page['cache'], people['cache'])
        self.assertEqual([p['id'] for p in people['people']], ['q', 'r', 'p'])
        self.assertEqual(people['people'][-1]['scenes'], ['x'])
        self.assertEqual(self.box.query_scenes.call_count, 1)
        self.assertEqual(self.box.query_scenes.call_args.args[0]['per_page'], 100)
        self.call('explore', source=SOURCE, mode='performer', id='p', page=2)
        self.assertEqual(self.box.query_scenes.call_args.args[0]['page'], 2)
        self.call('explore', source=SOURCE, mode='studio', id='s', descendants=True)
        self.assertEqual(self.box.query_scenes.call_args.args[0]['parentStudio'], 's')
        self.assertEqual(self.call('dashboard')['trackers'], [])
        with self.db:
            self.db.execute('UPDATE browse_cache SET fetched=0')
        self.box.query_scenes.side_effect = HTTPFailure(503)
        self.assertTrue(self.call('explore', source=SOURCE, mode='people')['warning'])

    def test_remote_search_matches_are_scoped_cached_and_trackable(self):
        self.box.gql.return_value = {'result':{'items':[{'id':'p', 'name':'Artist'}]}}
        args = dict(kind='performer', search='Artist', source=SOURCE)
        result = self.call('search_remote', **args)
        self.assertEqual(self.call('search_remote', **args), result)
        self.assertEqual(self.box.gql.call_count, 1)
        self.assertEqual(self.store.rows('SELECT id FROM trackers'), [])
        with self.assertRaises(ValueError):
            self.call('track_remote', cache=result['cache'], kind='studio', id='p')
        added = self.call('track_remote', cache=result['cache'], kind='performer', id='p')
        self.assertEqual(self.store.tracker(added['id'])['local_id'], '')
        self.assertEqual(self.store.tracker(added['id'])['name'], 'Artist')

    def test_remote_choice_links_only_an_exact_existing_profile_without_creating(self):
        page = self.call('explore', source=SOURCE, mode='latest')
        self.stash.gql.return_value = dict(matches=dict(count=2, rows=[
            dict(id='4', stash_ids=[dict(endpoint='https://elsewhere.test/graphql', stash_id='p')]),
            dict(id='5', stash_ids=[dict(endpoint=URL + '/', stash_id='p')]),
        ]))
        result = self.call('track_remote', cache=page['cache'], id='p', kind='performer', create=False)
        self.assertEqual(self.store.tracker(result['id'])['local_id'], '5')
        self.assertEqual(result['warning'], '')
        self.stash.gql.assert_called_once()
        self.assertNotIn('mutation', self.stash.gql.call_args.args[0])
        self.box.gql.assert_not_called()

    def test_library_sync_repairs_missing_profile_links_in_local_batches(self):
        for key in ('p', 'q', 'r'):
            self.tracker(key)
        self.tracker('studio', 'studio')
        self.stash.library_page.return_value = dict(count=0, scenes=[])
        def match(local, remote, url=URL):
            return dict(id=local, stash_ids=[dict(endpoint=url, stash_id=remote)])
        def profiles(query, args):
            if 'findStudios' in query:
                rows = [match('7', 'studio')]
            else:
                self.assertEqual(set(args['ids']), {'p', 'q', 'r'})
                rows = [match('1', 'p'), match('2', 'q'), match('3', 'q'),
                        match('4', 'r', 'https://other.test/graphql')]
            return dict(matches=dict(count=len(rows), rows=rows))
        self.stash.gql.side_effect = profiles
        job = self.store.new_job('sync')
        tick(self.store, self.stash, job['id'], job['token'])
        self.assertEqual(self.stash.gql.call_count, 2)
        self.assertEqual({t['id']:t['local_id'] for t in self.call('dashboard')['trackers']},
                         {'p':'1', 'q':'', 'r':'', 'studio':'7'})
        self.box.gql.assert_not_called()

    def test_profile_sync_limits_batches_and_checks_later_pages_for_ambiguity(self):
        for i in range(61):
            self.tracker('artist-' + str(i))
        self.stash.library_page.return_value = dict(count=0, scenes=[])
        def lookup(query, args):
            ids = args['ids']
            rows = [dict(id=i, stash_ids=[dict(endpoint=URL, stash_id=i)]) for i in ids]
            if len(ids) == 60:
                rows.extend(dict(id='other-' + str(i), stash_ids=[
                    dict(endpoint='https://other.example/graphql', stash_id=ids[0])
                ]) for i in range(40))
                rows.append(dict(id='duplicate', stash_ids=[dict(endpoint=URL, stash_id=ids[0])]))
            offset = 100 * (args['page'] - 1)
            return dict(matches=dict(count=len(rows), rows=rows[offset:offset+100]))
        self.stash.gql.side_effect = lookup
        job = self.store.new_job('sync')
        tick(self.store, self.stash, job['id'], job['token'])
        calls = [call.args[1] for call in self.stash.gql.call_args_list]
        self.assertEqual([(len(args['ids']), args['page']) for args in calls], [(60,1),(60,2),(1,1)])
        self.assertEqual(self.store.rows("SELECT id FROM trackers WHERE local_id=''"),
                         [{'id':calls[0]['ids'][0]}])

    def test_failed_or_ambiguous_lookup_keeps_tracker_and_scene_sync(self):
        page = self.call('explore', source=SOURCE, mode='latest')
        self.stash.gql.return_value = dict(matches=dict(count=2, rows=[
            dict(id=i, stash_ids=[dict(endpoint=URL, stash_id='p')]) for i in ('1', '2')
        ]))
        result = self.call('track_remote', cache=page['cache'], id='p', kind='performer', create=True)
        self.assertIn('Multiple possible links', result['warning'])
        self.stash.gql.side_effect = HTTPFailure(503)
        self.stash.library_page.return_value = dict(count=0, scenes=[])
        job = self.store.new_job('sync')
        tick(self.store, self.stash, job['id'], job['token'])
        self.assertTrue(self.store.meta('library_synced'))
        self.assertFalse(self.store.tracker(result['id'])['local_id'])
        status = next(j for j in self.call('jobs') if j['id']==job['id'])
        self.assertIn('Could not check tracker profiles', status['summary'])
        self.box.gql.assert_not_called()

    def test_remote_only_tracking_and_rechecking_after_uncertain_creation(self):
        page = self.call('explore', source=SOURCE, mode='latest')
        args = dict(cache=page['cache'], id='p', kind='performer')
        ident = self.call('track_remote', **args)['id']
        self.stash.gql.assert_called_once()
        self.assertNotIn('mutation', self.stash.gql.call_args.args[0])
        self.assertFalse(self.store.tracker(ident)['local_id'])
        self.box.gql.return_value = {
            'entity': dict(id='p', name='Demo p', birth_date='1994', aliases=['Demo P', 'Alias', 'alias'])
        }
        schema = dict(
            input=dict(
                inputFields=[dict(name=f) for f in ('name', 'birthdate', 'stash_ids', 'alias_list', 'urls')]
            )
        )
        none = dict(matches=dict(count=0, rows=[]))
        exact = dict(matches=dict(count=1, rows=[dict(id='5', stash_ids=[dict(endpoint=URL, stash_id='p')])]))
        self.stash.gql.side_effect = [none, schema, none, dict(matches=dict(count=1))]
        self.assertIn('name', self.call('track_remote', create=True, **args)['warning'])
        self.stash.gql.side_effect = [none, schema, none, none, HTTPFailure(0), exact]
        self.assertIn('incomplete', self.call('track_remote', create=True, **args)['warning'])
        values = self.stash.gql.call_args_list[-2].args[1]['input']
        self.assertEqual(values['birthdate'], '1994')
        self.assertEqual(values['alias_list'], ['Alias'])
        self.assertFalse({'rating100', 'favorite'} & values.keys())
        self.assertEqual(self.store.tracker(ident)['local_id'], '5')
        self.stash.enqueue.assert_called_once()

    def test_grouped_checks_share_work_and_respect_off(self):
        self.tracker('p')
        self.tracker('q')
        self.tracker('parent', 'studio')
        first = refresh.check(self.store, self.stash, automatic=True)
        self.assertEqual(self.call('start_job', kind='new', tracker='p')['id'], first['id'])
        manual = self.call('check_updates')
        self.assertEqual(len(manual['jobs']), 2)
        for job in self.store.rows('SELECT * FROM jobs ORDER BY started'):
            tick(self.store, self.stash, job['id'], job['token'])
        self.assertEqual(self.box.query_scenes.call_count, 2)
        self.assertEqual(len(self.call('matches', source=SOURCE, id='a')), 3)
        self.assertEqual(len(self.call('matches', source=SOURCE, id='b')), 2)
        self.assertEqual(refresh.check(self.store, self.stash, automatic=True)['jobs'], [])
        self.call('settings', refresh_hours=0)
        self.assertFalse(refresh.check(self.store, self.stash, automatic=True))
        self.assertTrue(self.call('check_updates')['jobs'])

    def test_bad_timestamps_do_not_advance_checkpoint(self):
        tracker = self.tracker('p')
        self.box.query_scenes.return_value['scenes'][0]['updated'] = None
        job = self.call('check_updates')
        token = self.store.one('SELECT token FROM jobs')['token']
        self.assertIn('update times', tick(self.store, self.stash, job['id'], token)['error'])
        self.assertEqual(self.store.tracker('p'), tracker)
        self.assertEqual(self.recent(), [])

    def test_single_rank_refresh_preserves_other_ranking(self):
        original = self.tracker('p')
        self.box.page.return_value = dict(count=1, scenes=[dict(id='x')])
        for mode in ('trending', 'popularity'):
            job = self.call('start_job', kind='rankings', mode=mode, tracker='p')
            for _ in range(2):
                token = self.store.one('SELECT token FROM jobs WHERE id=?', (job['id'],))['token']
                tick(self.store, self.stash, job['id'], token)
            self.assertTrue(self.call('start_job', kind='rankings', mode=mode, tracker='p')['cached'])
        self.assertEqual(self.box.page.call_count, 2)
        self.assertEqual(self.store.tracker('p'), original)
        self.assertEqual(set(self.store.meta('rankings:p')['ranks']), {'trending', 'popularity'})

    def test_pacing_and_cooldown_are_per_source_and_survive_reopen(self):
        clock = [1000.0]
        with (
            patch('remote.time.time', side_effect=lambda: clock[0]),
            patch('remote.time.sleep', side_effect=lambda delay: clock.__setitem__(0, clock[0] + delay)),
        ):
            remote.request(self.store, SOURCE, lambda: None)
            remote.request(self.store, SOURCE, lambda: None, interactive=True, limit=10)
            self.assertGreaterEqual(clock[0], 1006.0)
            with self.assertRaises(HTTPFailure):
                remote.request(self.store, SOURCE, Mock(side_effect=HTTPFailure(429, '90')))
            reopened = Store(self.store.root)
            self.addCleanup(reopened.db.close)
            call = Mock()
            with self.assertRaises(HTTPFailure):
                remote.request(reopened, SOURCE, call, interactive=True)
            call.assert_not_called()
            remote.request(reopened, 'different', call)
            call.assert_called_once()

    def test_authenticated_worker_drops_cookie_and_stops_on_disable(self):
        current = Stash({'server_connection': {'SessionCookie': {'Name': 'cookie', 'Value': 'test'}}})
        with patch.object(
            Stash,
            'gql',
            side_effect=[
                HTTPFailure(401),
                {'configuration': {'general': {'apiKey': 'fictional'}}},
                {'plugins': [dict(id='stash-completionist', enabled=True)]},
            ],
        ):
            client = scheduler.unattended(current)
        self.assertEqual(client.headers, {'ApiKey': 'fictional'})
        client.gql = Mock(return_value={'plugins': []})
        scheduler.poll(self.store.root, client, threading.Event())
        client.gql.assert_called_once()
        self.assertFalse(scheduler.active())

    def test_week_of_hourly_wakes_runs_only_due_groups(self):
        self.tracker('p')
        self.tracker('q')
        start = time.time()
        for hour in range(7 * 24):
            with patch('time.time', return_value=start + hour * 3600):
                result = refresh.check(self.store, self.stash, automatic=True)
                self.assertEqual(len(result['jobs']), int(hour % 6 == 0))
                # Additional visits cannot duplicate pending work.
                self.assertEqual(refresh.check(self.store, self.stash, automatic=True)['jobs'], result['jobs'])
                for ident in result['jobs']:
                    job = self.store.one('SELECT * FROM jobs WHERE id=?', (ident,))
                    tick(self.store, self.stash, ident, job['token'])
        self.assertEqual(self.box.query_scenes.call_count, 28)
        self.assertEqual(self.recent(), ['a','b'])

    def test_lost_background_access_stops_polling_and_preserves_offline_pages(self):
        cached = self.call('explore', source=SOURCE, mode='latest')
        with self.db:
            self.db.execute('UPDATE browse_cache SET fetched=0')
        self.box.query_scenes.side_effect = HTTPFailure(0)
        offline = self.call('explore', source=SOURCE, mode='latest')
        self.assertEqual(cached['scenes'], offline['scenes'])
        self.assertIn('last saved page', offline['warning'])
        self.stash.gql.side_effect = HTTPFailure(401)
        stopped = threading.Event()
        with patch.object(scheduler, '_session', stopped), patch.object(scheduler, '_visits', False):
            scheduler.poll(self.store.root, self.stash, stopped)
            self.assertEqual(scheduler.mode(), 'visits')
            self.stash.gql.assert_called_once()

    def test_interrupted_automatic_job_restarts_once_and_keeps_user_pauses(self):
        self.tracker('p')
        refresh.check(self.store, self.stash, automatic=True)
        job = self.stash.enqueue.call_args.args[0]
        with self.db:
            self.db.execute(
                """UPDATE jobs SET status='running',extra=json_set(extra,'$.worker','previous')"""
            )
        scheduler.resume_due(self.store, self.stash)
        scheduler.resume_due(self.store, self.stash)
        self.assertEqual(self.stash.enqueue.call_count, 2)
        self.assertTrue(tick(self.store, self.stash, job['id'], job['token'])['skipped'])
        self.call('control_job', id=job['id'], action='pause')
        scheduler.resume_due(self.store, self.stash)
        self.assertEqual(self.stash.enqueue.call_count, 2)
        self.call('settings', refresh_hours=0)
        self.assertEqual(self.store.one('SELECT status FROM jobs')['status'], 'cancelled')

    def test_explore_only_forwards_new_wishes_to_existing_sync_policy(self):
        page = self.call('explore', source=SOURCE, mode='latest')
        (self.store.data / 'whisparr.json').write_text('{}')
        with patch('whisparr_sync.enqueue') as enqueue:
            for preference in ('wishlisted', 'wishlisted', 'ignored'):
                self.call('review_explore', cache=page['cache'], ids=['a'], preference=preference)
            enqueue.assert_called_once_with(self.store, self.stash, [(SOURCE, 'a')])

    def test_recent_grouping_keeps_a_unique_total(self):
        with self.db:
            t = self.tracker('p')
            self.store.ingest(t, 'old', [scene('a', 'p', 'q'), scene('b', 'p')])
        result = self.call('browse', tracker='@recent', group_by='coappearance')
        self.assertEqual(result['scene_total'], 2)
        self.assertEqual(result['counters']['total'], 2)
        self.assertEqual(result['total'], 3)
        self.assertEqual(self.call('browse', tracker='@recent', group_by='studio')['total'], 2)

    def test_visit_only_access_catches_up_without_a_stored_cookie(self):
        self.tracker('p')
        self.addCleanup(scheduler.shutdown)
        with patch('scheduler.unattended', return_value=None), patch('scheduler.enabled', return_value=True):
            self.assertEqual(self.call('wake')['mode'], 'visits')
            self.call('wake')
        self.stash.enqueue.assert_called_once()
        self.assertFalse(scheduler.active())

    def test_page_budget_preserves_restart_point_and_old_watermark(self):
        tracker = self.tracker('p')
        job = self.call('check_updates')
        token = self.store.one('SELECT token FROM jobs')['token']
        self.box.query_scenes.return_value = dict(
            count=501, scenes=[dict(scene(str(i), 'p'), updated='2099-01-01T00:00:00Z') for i in range(100)]
        )
        for _ in range(5):
            tick(self.store, self.stash, job['id'], token)
        paused = self.store.one('SELECT * FROM jobs')
        self.assertEqual((paused['status'], paused['page']), ('paused', 6))
        self.assertEqual(json.loads(paused['extra'])['groups'], [['p']])
        self.assertEqual(self.store.tracker('p'), tracker)
        self.call('control_job', id=job['id'], action='resume')
        self.box.query_scenes.return_value = dict(count=501, scenes=[scene('last', 'p')])
        token = self.store.one('SELECT token FROM jobs')['token']
        tick(self.store, self.stash, job['id'], token)
        self.assertEqual(self.store.one('SELECT status FROM jobs')['status'], 'done')
        self.assertGreater(self.store.tracker('p')['refreshed'], tracker['refreshed'])

    def test_no_ranking_support_leaves_latest_available(self):
        self.box.capabilities.return_value['sorts'] = ['DATE']
        with self.assertRaisesRegex(ValueError, 'does not support'):
            self.call('explore', source=SOURCE, mode='trending')
        self.assertEqual(self.call('explore', source=SOURCE, mode='latest')['total'], 2)
        self.assertEqual(self.box.query_scenes.call_count, 1)

    def test_v1_store_reopens_with_reviews_and_saved_views(self):
        t = self.tracker('p')
        with self.db:
            self.store.ingest(t, 'old', [scene('a', 'p')])
            self.db.execute('DROP TABLE browse_cache')
            self.db.execute("UPDATE scenes SET preference='wishlisted'")
        view = self.call('save_view', tracker='p', name='Legacy')
        reopened = Store(self.store.root)
        self.addCleanup(reopened.db.close)
        self.assertEqual(reopened.tracker('p'), t)
        self.assertEqual(reopened.one('SELECT id FROM views')['id'], view['id'])
        self.assertEqual(reopened.list_scenes('@recent')['scenes'][0]['preference'], 'wishlisted')
        self.assertEqual(reopened.rows('SELECT * FROM browse_cache'), [])

    def test_wake_after_reset_does_not_create_new_data(self):
        self.call('reset', confirmed=True)
        self.assertEqual(run({'args': {'op': 'wake'}}, self.store.root), {'skipped': True})
        self.assertFalse(self.store.data.exists())
