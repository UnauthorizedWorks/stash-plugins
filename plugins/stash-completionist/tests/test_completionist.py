import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
from store import Store, encode, source_key
from main import dispatch, run
from jobs import tick, activity, progress_rate
from clients import HTTPFailure

URL = 'https://stashdb.org/graphql'
SOURCE = source_key(URL)


def scene(ident, performers=('p1',), tags=('t1',), studio='child', updated='2026-11-09T12:00:00Z'):
    return {'id': ident, 'title': 'Scene '+ident, 'release_date': '2020-01-01', 'updated': updated,
            'performers': [{'performer': {'id': p, 'name': p, 'gender': 'MALE' if p == 'p2' else 'FEMALE'}} for p in performers],
            'tags': [{'id': t, 'name': t} for t in tags], 'images': [], 'urls': [],
            'studio': {'id': studio, 'name': studio, 'parent': {'id': 'parent', 'name': 'Parent', 'parent': None}}}


class FakeStash:
    def __init__(self):
        self.queued = []
        self.pages = {}
    def enqueue(self, job):
        self.queued.append(dict(job))
        return str(len(self.queued))
    def boxes(self):
        return [{'name': 'StashDB', 'endpoint': URL, 'api_key': 'not-returned'}]
    def library_page(self, page):
        result = self.pages[page]
        if isinstance(result, Exception):
            raise result
        return result


class CompletionistTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.s = Store(self.root)
        self.stash = FakeStash()
        self.s.db.execute('INSERT INTO sources VALUES (?,?,?,?)', (SOURCE, URL, 'StashDB', encode({'fields':['id','updated'],'inputs':['performers','parentStudio'],'sorts':['UPDATED_AT'],'gender':True})))
        self.s.db.execute('INSERT INTO trackers(id,source,kind,remote_id,local_id,name) VALUES (?,?,?,?,?,?)', ('tracker', SOURCE, 'performer', 'p1', '1', 'Performer'))
        self.s.db.commit()
        self.tracker = self.s.tracker('tracker')
    def tearDown(self):
        self.s.db.close()
        self.tmp.cleanup()
    def seed(self, records=None):
        with self.s.db:
            self.s.ingest(self.tracker, 'seed', records or [scene('a'), scene('b', ('p1','p2')), scene('c', tags=('t1','t2'))])
    def own(self, ident, local='42'):
        with self.s.db:
            self.s.db.execute('INSERT OR IGNORE INTO availability VALUES (?,?,?)', (SOURCE, ident, local))
    def counts(self):
        return self.s.counters('tracker')
    def test_rule_preview_browse_review_and_saved_counters_agree(self):
        self.seed([dict(scene('a'), duration=0), dict(scene('b'), duration=30),
                   dict(scene('c'), duration=31), dict(scene('d'), duration=None)])
        with self.s.db:
            self.s.db.execute("INSERT INTO availability VALUES (?,?,?)", (SOURCE, 'a', '9'))
        f = dict(rules=[dict(field='duration', op='BETWEEN', value=0, value2=30),
                        dict(field='date', op='BETWEEN', value='2020-01-01', value2='2020-01-01')])
        def shown(filters):
            page = self.s.list_scenes('tracker', filters)
            preview = dispatch(self.s, None, dict(op='match_count', tracker='tracker', filters=filters))
            self.assertEqual(preview['count'], page['total'])
            return page
        self.assertEqual(shown(f)['total'], 2)
        self.assertEqual(self.s.review_count('tracker', f), 1)
        self.assertEqual(self.s.review('tracker', f, None, 'wishlisted', 1), 1)
        restricted = dict(f, statuses=['wishlisted'])
        self.assertEqual(shown(restricted)['total'], 1)
        self.assertEqual(shown(restricted)['counters'], dict(k=1, m=1, n=2, total=2))
        dispatch(self.s, None, dict(op='save_view', tracker='tracker', name='Short', filters=restricted))
        saved = dispatch(self.s, None, dict(op='dashboard'))['views'][0]
        self.assertEqual(saved['counters'], shown(restricted)['counters'])
        self.assertEqual(saved['filters']['rules'], f['rules'])
        self.assertEqual(shown(dict(rules=[dict(field='duration', op='IS_NULL')]))['total'], 1)
        self.assertEqual(shown(dict(rules=[dict(field='duration', op='NOT_EQUALS', value=0)]))['total'], 2)

    def test_cached_text_comparisons_and_exclusion_only_filters(self):
        self.seed([dict(scene('a'), title='A %_', code='abc', details='Sample'),
                   dict(scene('b', ('p1','p2')), title='B', code='def'), scene('c', tags=('t2',))])
        def ids(**filters):
            return {r['id'] for r in self.s.list_scenes('tracker', filters)['scenes']}
        self.assertEqual(ids(rules=[dict(field='title', op='INCLUDES', value='%_')]), {'a'})
        self.assertEqual(ids(rules=[dict(field='code', op='EQUALS', value='ABC')]), {'a'})
        self.assertEqual(ids(rules=[dict(field='details', op='NOT_NULL')]), {'a'})
        self.assertEqual(ids(rules=[dict(field='title', op='EXCLUDES', value='scene')]), {'a','b'})
        self.assertEqual(ids(performer=['p1'], performer_exclude=['p2'], tag_exclude=['t2']), {'a'})
        self.assertEqual(ids(studio_exclude=['parent']), set())
        self.assertEqual(ids(studio_exclude=['parent'], studio_descendants=False), {'a','b','c'})
        dispatch(self.s, None, dict(op='save_view', tracker='tracker', name='Exclusion', filters=dict(tag_exclude=['t2'])))
        self.assertEqual(dispatch(self.s, None, dict(op='dashboard'))['views'][0]['counters']['total'], 2)

    def test_reject_invalid_catalog_filters(self):
        rule = dict(field='duration', op='LESS_THAN', value=20)
        for invalid in [dict(performer=['p'], performer_exclude=['p']), dict(rules=[rule,rule]),
                        dict(rules=[dict(rule, field='o_counter')]), dict(rules=[dict(rule, op='REGEX')]),
                        dict(rules=[dict(rule, value=-1)]), dict(rules=[dict(rule, op='BETWEEN', value2=0)]),
                        dict(rules=[dict(field='date', op='EQUALS', value='2026-02-29')])]:
            with self.assertRaises(ValueError):
                self.s.filters(invalid)

    def test_status_combinations_override_legacy_filters_and_owned_preferences(self):
        self.seed([scene('a'),scene('b'),scene('c'),scene('d')])
        with self.s.db:
            self.s.db.execute("UPDATE scenes SET preference='wishlisted' WHERE id IN ('a','b')")
            self.s.db.execute("UPDATE scenes SET preference='ignored' WHERE id='c'")
        self.own('a')
        def ids(statuses):
            return {r['id'] for r in self.s.list_scenes('tracker', {'statuses':statuses,'hide_ignored':True,'status':'available'})['scenes']}
        self.assertEqual(ids(['wishlisted','ignored']), {'b','c'})
        self.assertEqual(ids(['available']), {'a'})
        self.assertEqual(ids(['unreviewed']), {'d'})
        self.assertEqual(ids([]), set())
        self.assertEqual(ids(['wishlisted','ignored','unreviewed']), {'b','c','d'})
        self.assertEqual(self.s.filters({'statuses':['ignored']})['statuses'], ['ignored'])

    def test_cached_rankings_sort_and_unknown_last(self):
        self.seed()
        with self.s.db:
            self.s.set_meta('rankings:tracker', {'ranks':{'popularity':{'b':0,'a':-1}},'updated':1})
        self.assertEqual([r['id'] for r in self.s.list_scenes('tracker',sort='popularity')['scenes']], ['b','a','c'])
        self.assertEqual([r['id'] for r in self.s.list_scenes('tracker',sort='popularity',direction='asc')['scenes']], ['a','b','c'])
        with self.assertRaises(ValueError):
            self.s.list_scenes('@wishlist',sort='popularity')

    def test_rankings_publish_only_after_both_passes(self):
        from jobs import rankings
        self.seed()
        job=self.s.new_job('rankings','tracker',SOURCE)
        class RankingBox:
            def capabilities(inner):
                return {'sorts':['POPULARITY','TRENDING']}
            def page(inner, tracker, page, capabilities, ranking=None):
                return {'count':3,'scenes':[{'id':i} for i in (['b','a','c'] if ranking=='POPULARITY' else ['c','b','a'])]}
        with patch('jobs.box_for', return_value=RankingBox()), patch('jobs.pace'):
            for step in range(3):
                with self.s.db:
                    self.s.db.execute("UPDATE jobs SET status='running' WHERE id=?",(job['id'],))
                job=self.s.one('SELECT * FROM jobs WHERE id=?',(job['id'],))
                done=rankings(self.s,self.stash,job)
                if step<2:
                    self.assertFalse(done)
                    self.assertIsNone(self.s.meta('rankings:tracker'))
            self.assertTrue(done)
            snapshot=self.s.meta('rankings:tracker')
            self.assertEqual(snapshot['ranks']['popularity']['b'],0)
            self.assertEqual(snapshot['ranks']['trending']['c'],0)

    def test_initial_catalog_does_not_scan_unused_rankings(self):
        from jobs import reconcile
        self.seed()
        job=self.s.new_job('full','tracker',SOURCE)
        with self.s.db:
            self.s.db.execute("UPDATE jobs SET status='running' WHERE id=?",(job['id'],))
            self.s.db.execute('UPDATE memberships SET seen=?',(job['id'],))
        self.assertTrue(reconcile(self.s,self.stash,job,self.tracker,None,{'sorts':['POPULARITY']}))
        updated=self.s.one('SELECT * FROM jobs WHERE id=?',(job['id'],))
        self.assertEqual(updated['kind'],'full')
        self.assertEqual(updated['status'],'done')
        self.assertTrue(self.s.tracker('tracker')['complete'])

    def test_cancelled_ranking_request_cannot_publish(self):
        from jobs import rankings
        job=self.s.new_job('rankings','tracker',SOURCE)
        extra={'modes':['POPULARITY'],'index':0,'ranks':{},'caps':{}}
        with self.s.db:
            self.s.db.execute("UPDATE jobs SET status='running',extra=? WHERE id=?",(encode(extra),job['id']))
        job=self.s.one('SELECT * FROM jobs WHERE id=?',(job['id'],))
        class CancelBox:
            def page(inner,*args,**kwargs):
                with self.s.db:
                    self.s.db.execute("UPDATE jobs SET status='cancelled',token='cancelled' WHERE id=?",(job['id'],))
                return {'count':1,'scenes':[{'id':'a'}]}
        with patch('jobs.box_for',return_value=CancelBox()),patch('jobs.pace'):
            self.assertTrue(rankings(self.s,self.stash,job))
        self.assertIsNone(self.s.meta('rankings:tracker'))

    def test_nested_folders_promote_children_and_moves_are_atomic(self):
        def call(op, **args):
            return dispatch(self.s, None, dict(op=op, **args))

        with self.s.db:
            self.s.set_meta('view_folders', [{'name': 'Legacy', 'id': 'root'}])
        parent = call('create_folder', name='Inner', folder='root')['id']
        child = call('create_folder', name='Nested', folder=parent)['id']
        a = call('save_view', tracker='tracker', name='A', folder=parent)['id']
        b = call('save_view', tracker='tracker', name='B', folder=child)['id']
        with self.assertRaisesRegex(ValueError, 'inside itself'):
            call('move_items', folders=['root'], folder=child)
        with self.assertRaisesRegex(ValueError, 'no longer exists'):
            call('move_items', folders=[child], views=[a, 'missing'])
        self.assertEqual(self.s.meta('view_locations'), {a: parent, b: child})
        self.assertEqual(self.s.meta('view_folders')[-1]['parent'], parent)
        promoted = call('delete_folder', id=parent)
        self.assertEqual(promoted['locations'], {a: 'root', b: child})
        self.assertEqual(promoted['folders'][-1]['parent'], 'root')
        moved = call('move_items', views=[a], folders=[child], folder='')
        self.assertEqual(moved['locations'], {b: child})
        self.assertIsNone(moved['folders'][-1]['parent'])
        call('remove_tracker', id='tracker', confirmed=True)
        self.assertEqual(self.s.meta('view_locations'), {})

    def test_library_filter_names_are_local_deduplicated_and_immediate(self):
        self.seed()
        for name in ('A', 'B'):
            dispatch(self.s, None, dict(op='save_view', tracker='tracker', name=name,
                     filters={'performer': ['p2'], 'studio': ['parent'], 'tag': ['t2']}))
        initial = dispatch(self.s, None, dict(op='dashboard', include_counts=False))['filter_names']
        labels = dispatch(self.s, None, dict(op='dashboard'))['filter_names']
        self.assertEqual(initial, labels)
        self.assertCountEqual(labels, [[SOURCE, 'performer', 'p2', 'p2'],
                                       [SOURCE, 'studio', 'parent', 'Parent'], [SOURCE, 'tag', 't2', 't2']])

    def test_folder_lifecycle_preserves_views_and_rejects_invalid_moves(self):
        view=dispatch(self.s,None,{'op':'save_view','tracker':'tracker','name':'View','filters':{}})['id']
        folder=dispatch(self.s,None,{'op':'create_folder','name':'Favorites'})['id']
        dispatch(self.s,None,{'op':'move_view','id':view,'folder':folder})
        dashboard=dispatch(self.s,None,{'op':'dashboard'})
        self.assertEqual(dashboard['views'][0]['folder'],folder)
        dispatch(self.s,None,{'op':'save_view','id':view,'tracker':'tracker','name':'Renamed view','filters':{}})
        self.assertEqual(self.s.meta('view_locations')[view],folder)
        with self.assertRaises(ValueError):
            dispatch(self.s,None,{'op':'move_view','id':view,'folder':'missing'})
        self.assertEqual(self.s.meta('view_locations')[view],folder)
        dispatch(self.s,None,{'op':'rename_folder','id':folder,'name':'Collection'})
        self.assertEqual(self.s.meta('view_folders')[0]['name'],'Collection')
        dispatch(self.s,None,{'op':'move_view','id':view,'folder':''})
        self.assertNotIn(view,self.s.meta('view_locations'))
        dispatch(self.s,None,{'op':'move_view','id':view,'folder':folder})
        dispatch(self.s,None,{'op':'delete_folder','id':folder})
        self.assertIsNotNone(self.s.one('SELECT * FROM views WHERE id=?',(view,)))
        self.assertEqual(self.s.meta('view_locations'),{})

    def test_cached_sort_fields_and_directions(self):
        a = dict(scene('a'), title='Alpha', duration=90, created='2024-01-01T00:00:00Z', updated='2025-02-01T00:00:00Z', release_date='2022-01-01')
        b = dict(scene('b'), title='Beta', duration=120, created='2023-01-01T00:00:00Z', updated='2025-01-01T00:00:00Z', release_date='2023-01-01')
        c = dict(scene('c'), title='Gamma', duration=None, created=None, updated=None, release_date=None)
        self.seed([a,b,c])
        for field, ascending in [('title',['a','b','c']), ('duration',['a','b','c']), ('created',['b','a','c']), ('updated',['b','a','c']), ('date',['a','b','c'])]:
            with self.subTest(field=field):
                rows = self.s.list_scenes('tracker', sort=field, direction='asc')['scenes']
                self.assertEqual([r['id'] for r in rows], ascending)
                descending = list(reversed(ascending)) if field == 'title' else [*reversed(ascending[:2]), 'c']
                rows = self.s.list_scenes('tracker', sort=field, direction='desc')['scenes']
                self.assertEqual([r['id'] for r in rows], descending)
        with self.assertRaises(ValueError):
            self.s.list_scenes('tracker', direction='invalid')

    def test_page_size_keeps_pages_disjoint_and_caps_requests(self):
        self.seed([scene(f'{i:03}') for i in range(1010)])
        first = self.s.list_scenes('tracker', page_size=48)
        second = self.s.list_scenes('tracker', page=2, page_size=48)
        self.assertEqual(len(first['scenes']), 48)
        self.assertFalse({s['id'] for s in first['scenes']} & {s['id'] for s in second['scenes']})
        self.assertEqual(first['total'], 1010)
        self.assertEqual(len(self.s.list_scenes('tracker', page_size=9999)['scenes']), 1000)
    def test_page_counts_and_local_copies_share_one_read_even_for_empty_pages(self):
        self.seed()
        self.own('a', '100')
        self.own('a', '11')
        self.s.review('tracker', {}, ['b'], 'ignored')
        statements = []
        self.s.db.set_trace_callback(statements.append)
        page = self.s.list_scenes('tracker', {'hide_ignored':True})
        self.s.db.set_trace_callback(None)
        self.assertEqual(len(statements), 2)  # Tracker lookup and one page query.
        self.assertEqual(page['scenes'][0]['local_ids'], ['11','100'])
        self.assertEqual(page['scenes'][1]['local_ids'], [])
        self.assertEqual(page['counters'], {'k':1, 'm':0, 'n':2, 'total':3})
        self.assertEqual(page['total'], 2)
        for filters,total in [({'statuses':[]},0), ({'status':'missing'},2),
                              ({'status':'ignored','hide_ignored':True},0), ({'statuses':['ignored']},1)]:
            result = self.s.list_scenes('tracker', filters, page=5)
            self.assertEqual(result, dict(scenes=[], counters=page['counters'], total=total))

    def test_ranking_summary_and_legacy_snapshot_have_the_same_dashboard(self):
        with self.s.db:
            self.s.set_meta('rankings:tracker', {'updated':4,'ranks':{'trending':{'a':0}}})
        current = dispatch(self.s, None, {'op':'dashboard','include_counts':False})
        self.assertEqual(current['trackers'][0]['ranking_modes'], ['trending'])
        self.assertEqual(current['trackers'][0]['rankings_updated'], 4)
        with self.s.db:
            self.s.db.execute("DELETE FROM meta WHERE key='summary:rankings:tracker'")
        self.assertEqual(dispatch(self.s, None, {'op':'dashboard','include_counts':False}),current)

    def test_poll_reads_activities_in_one_query(self):
        jobs = [self.s.new_job('rankings','tracker',SOURCE), self.s.new_job('sync')]
        for job in jobs:
            activity(self.s, job, 'Working')
        statements = []
        self.s.db.set_trace_callback(statements.append)
        rows = dispatch(self.s, None, {'op':'jobs'})
        self.s.db.set_trace_callback(None)
        self.assertEqual(len(rows),2)
        self.assertEqual(len(statements),1)
        self.assertNotIn('value',rows[0])

    def test_lazy_picker_counts_match_full_facets_and_validate_kind(self):
        self.seed()
        all_rows = self.s.facets('tracker')
        for kind in ['performer', 'studio', 'tag']:
            rows = dispatch(self.s, None, dict(op='facets', tracker='tracker', kind=kind))
            self.assertEqual(rows, [r for r in all_rows if r['kind'] == kind])
            self.assertTrue(rows)
        with self.assertRaisesRegex(ValueError, 'Unknown picker'):
            dispatch(self.s, None, dict(op='facets', tracker='tracker', kind="unknown"))

    def test_studio_facets_expose_cached_parent(self):
        self.seed()
        studios = {f['id']:f for f in self.s.facets('tracker') if f['kind']=='studio'}
        self.assertEqual(studios['child']['parent_id'], 'parent')
        self.assertIsNone(studios['parent']['parent_id'])
    def test_hide_ignored_keeps_owned_and_completion_denominator(self):
        self.seed()
        self.s.review('tracker', {}, ['a','b'], 'ignored')
        self.own('b')
        result = self.s.list_scenes('tracker', {'hide_ignored':True})
        self.assertEqual({r['id'] for r in result['scenes']}, {'b','c'})
        self.assertEqual(result['counters'], self.s.counters('tracker'))
        self.assertTrue(self.s.filters({'hide_ignored':True})['hide_ignored'])
    def test_job_activity_and_eta_are_cached_and_pause_hides_eta(self):
        job = self.s.new_job('full', 'tracker', SOURCE)
        with self.s.db:
            self.s.db.execute("UPDATE jobs SET status='running',total=100,processed=25 WHERE id=?", (job['id'],))
        activity(self.s, job, 'Requesting catalog page 2')
        with self.s.db:
            self.s.set_meta('activity:'+job['id'], {'message':'Requesting catalog page 2','seconds_per_item':2})
        result = dispatch(self.s, None, {'op':'jobs'})[0]
        self.assertEqual(result['activity'], 'Requesting catalog page 2')
        self.assertEqual(result['eta_seconds'], 150)
        with self.s.db:
            self.s.db.execute("UPDATE jobs SET status='paused' WHERE id=?", (job['id'],))
        self.assertIsNone(dispatch(self.s, None, {'op':'jobs'})[0]['eta_seconds'])
    def test_cached_dashboard_never_reads_stash_configuration(self):
        self.seed()
        result = dispatch(self.s, None, {'op':'dashboard'})
        self.assertEqual(result['trackers'][0]['counters']['n'], 3)
    def test_sidebar_only_looks_up_selected_entities_without_scanning_scenes(self):
        self.seed()
        dispatch(self.s,None,{'op':'save_view','name':'Example','tracker':'tracker','filters':{'tag':['t2']}})
        statements = []
        self.s.db.set_trace_callback(statements.append)
        try:
            result = dispatch(self.s,None,{'op':'dashboard','include_counts':False})
        finally:
            self.s.db.set_trace_callback(None)
        self.assertNotRegex(' '.join(statements).lower(), r'\b(scenes|memberships|availability)\b')
        lookups = [q for q in statements if 'from entities' in q.lower()]
        self.assertEqual(len(lookups), 1)
        plan = list(self.s.db.execute('EXPLAIN QUERY PLAN ' + lookups[0]))
        self.assertIn('entities_filter', ' '.join(r[3] for r in plan))
        self.assertTrue(result['counts_pending'])
        self.assertEqual(result['trackers'][0]['id'],'tracker')
        self.assertEqual(result['views'][0]['filters']['tag'],['t2'])
        self.assertNotIn('counters',result['views'][0])
        full = dispatch(self.s,None,{'op':'dashboard'})
        self.assertNotIn('counts_pending',full)
        self.assertEqual(full['views'][0]['counters']['n'],1)
    def test_dashboard_reuses_totals_for_status_only_views(self):
        self.seed()
        for status in ('available','ignored','wishlisted'):
            dispatch(self.s, None, {'op':'save_view','tracker':'tracker','name':status,'filters':{'statuses':[status]}})
        with patch.object(self.s, 'counters', wraps=self.s.counters) as counters:
            dashboard = dispatch(self.s, None, {'op':'dashboard'})
        self.assertEqual(counters.call_count, 1)
        for view in dashboard['views']:
            self.assertEqual(view['counters'], dashboard['trackers'][0]['counters'])

    def test_source_discovery_is_independent_of_dashboard(self):
        other = 'https://other.example/graphql'
        self.stash.boxes = lambda: [{'endpoint':other, 'name':'Other', 'api_key':'secret'}]
        with patch.object(self.s, 'counters', side_effect=AssertionError('Unnecessary dashboard read')):
            sources = dispatch(self.s, self.stash, {'op':'sources'})
        self.assertEqual(sources, [{'id':source_key(other),'name':'Other','endpoint':other}])
        dashboard = dispatch(self.s, None, {'op':'dashboard'})
        self.assertEqual([s['endpoint'] for s in dashboard['sources']], [URL,other])
    def test_dashboard_and_job_poll_omit_private_worker_state(self):
        job = self.s.new_job('rankings', 'tracker', SOURCE)
        with self.s.db:
            self.s.db.execute("UPDATE jobs SET extra=? WHERE id=?", (encode({'ranks':{'example':1}}), job['id']))
        for op in ('jobs','dashboard','bootstrap'):
            result = dispatch(self.s, self.stash, {'op':op})
            row = (result if op == 'jobs' else result['jobs'])[0]
            self.assertEqual(row['id'], job['id'])
            self.assertEqual(row['status'], 'queued')
            self.assertNotIn('token', row)
            self.assertNotIn('extra', row)
    def test_browse_bundles_facets_only_when_requested(self):
        self.seed()
        result=dispatch(self.s,None,{'op':'browse','tracker':'tracker','include_facets':True})
        self.assertEqual(len(result['scenes']),3)
        self.assertEqual(result['facets'],self.s.facets('tracker'))
        with patch.object(self.s,'facets',side_effect=AssertionError('Unnecessary facet query')):
            result=dispatch(self.s,None,{'op':'browse','tracker':'tracker','page':2})
        self.assertNotIn('facets',result)

    def test_saved_grouping_round_trip_includes_search_exact_credit_and_genders(self):
        self.seed([scene('a', ('p1','p2','p3'), studio='Sun'), scene('b', ('p1','p2'), studio='Sky'),
                   scene('c', ('p1','p3'), studio='Sun'), scene('d', studio='Sun')])
        self.own('a')
        self.s.review('tracker', {}, ['b'], 'wishlisted')
        self.s.review('tracker', {}, ['c'], 'ignored')
        save = dict(op='save_view', tracker='tracker', name='Grouped', filters={'hide_ignored':True})
        selected = dict(kind='coappearance', search='p2', only=dict(source=SOURCE,id='p2'), genders=['MALE'])
        save['id'] = dispatch(self.s, None, dict(save, grouping=selected))['id']
        def view(counts=True):
            return dispatch(self.s, None, dict(op='dashboard', include_counts=counts))['views'][0]
        self.assertEqual(view(False)['grouping'], selected)
        self.assertNotIn('grouping', view()['filters'])
        self.assertEqual(view()['counters'], dict(k=1,m=1,n=2,total=2))
        dispatch(self.s, None, dict(save, name='Legacy edit'))
        self.assertEqual(view()['grouping'], selected)
        for grouping, browse in [
                (dict(kind='studio',search='Su'), dict(studio_search='Su')),
                (dict(kind='coappearance',search='',genders=['FEMALE','MALE']), dict(coappearance_genders=['FEMALE','MALE'])),
                (dict(kind='coappearance',search='p3'), dict(coappearance_search='p3')),
                (dict(kind='coappearance',search='',genders=['NON_BINARY']), dict(coappearance_genders=['NON_BINARY']))]:
            dispatch(self.s, None, dict(save, grouping=grouping))
            self.assertEqual(view()['grouping'], grouping)
            result = self.s.list_scenes('tracker', save['filters'], group_by=grouping['kind'], **browse)
            self.assertEqual(view()['counters'], result['counters'])
        dispatch(self.s, None, dict(save, grouping=None))
        self.assertNotIn('grouping', view())
        self.assertEqual(view()['counters'], self.counts())

    def test_group_layout_alone_reuses_tracker_counts_and_invalid_settings_do_not_overwrite(self):
        self.seed()
        save = dict(op='save_view', tracker='tracker', name='Grouped', grouping=dict(kind='studio', search=''))
        save['id'] = dispatch(self.s, None, save)['id']
        for invalid in ['unknown', dict(kind='other'), dict(kind='coappearance',genders='MALE'),
                        dict(kind='studio',only={'id':'child'}), dict(kind='studio', search=42)]:
            with self.assertRaises(ValueError):
                dispatch(self.s, None, dict(save, grouping=invalid))
        with patch.object(self.s, 'counters', wraps=self.s.counters) as counters:
            view = dispatch(self.s, None, dict(op='dashboard'))['views'][0]
        self.assertEqual(counters.call_count, 1)
        self.assertEqual(view['grouping'], save['grouping'])
        self.assertEqual(view['counters'], self.counts())

    def test_grouped_browse_indexes_existing_credits_and_follows_reimports(self):
        self.seed()
        self.s.db.execute('DROP INDEX studio_by_scene')
        self.s.db.execute('DROP INDEX performer_groups')
        self.s.db.execute("CREATE INDEX performer_by_scene ON entities(source,scene,id,name) WHERE kind='performer'")
        self.s.db.close()
        self.s = Store(self.root, create=False)
        self.assertNotIn('performer_by_scene', [r['name'] for r in self.s.rows('PRAGMA index_list(entities)')])
        for kind, index, total in [('studio', 'studio_by_scene', 3), ('coappearance', 'performer_groups', 1)]:
            statements = []
            self.s.db.set_trace_callback(statements.append)
            try:
                result = self.s.list_scenes('tracker', group_by=kind)
            finally:
                self.s.db.set_trace_callback(None)
            self.assertEqual(result['scenes'][0][kind + '_group']['total'], total)
            query = next(sql for sql in statements if 'group_total' in sql)
            plan = [row[3] for row in self.s.db.execute('EXPLAIN QUERY PLAN ' + query)]
            self.assertTrue(any('SEARCH e USING' in step and index in step for step in plan), plan)
        self.seed([scene('a', studio='New studio'), dict(scene('b'), studio=None)])
        page = self.s.list_scenes('tracker', group_by='studio', studio_search='New')
        self.assertEqual([s['id'] for s in page['scenes']], ['a'])
        self.assertEqual(page['scenes'][0]['studio_group']['name'], 'New studio')
        self.assertEqual(self.s.list_scenes('tracker', group_by='studio', studio_search='child')['total'], 1)

    def test_studios_group_before_paging_and_sort_scenes_within_each_studio(self):
        self.seed([scene('a', studio='Beacon'), scene('b', studio='atlas'), scene('c', studio='Beacon'),
                   scene('d', studio='atlas'), scene('e', studio='atlas'), dict(scene('f'), studio=None)])
        args = dict(op='browse', tracker='tracker', group_by='studio', page_size=2, sort='title', direction='desc')
        pages = [dispatch(self.s, None, dict(args, page=i)) for i in (1, 2, 3)]
        self.assertEqual([p['total'] for p in pages], [6, 6, 6])
        rows = [row for page in pages for row in page['scenes']]
        self.assertEqual([row['id'] for row in rows], ['e', 'd', 'b', 'c', 'a', 'f'])
        self.assertEqual([{k:v for k,v in row['studio_group'].items() if k != 'counters'} for row in rows],
                         [dict(source=SOURCE, id='atlas', name='atlas', total=3)] * 3 +
                         [dict(source=SOURCE, id='Beacon', name='Beacon', total=2)] * 2 +
                         [dict(source='', id='', name='', total=1)])
        flat = self.s.list_scenes('tracker', sort='title', direction='desc')
        self.assertEqual([r['id'] for r in flat['scenes']], list('fedcba'))
        self.assertNotIn('studio_group', flat['scenes'][0])

    def test_collapsed_studios_take_one_row_with_no_hidden_scene_details(self):
        self.seed([scene(str(i), studio='Atlas') for i in range(90)] +
                  [scene('b', studio='Beacon'), dict(scene('c'), studio=None)])
        self.own('0')
        self.s.review('tracker', {}, ['1'], 'ignored')
        args = dict(op='browse', tracker='tracker', group_by='studio', page_size=2,
                    filters={'statuses':['unreviewed']}, folds=dict(all=True, exceptions=[]))
        first = dispatch(self.s, None, args)
        self.assertEqual((first['row_count'], first['row_total'], first['total']), (2, 3, 90))
        self.assertEqual(first['scenes'], [])
        self.assertEqual([g['id'] for g in first['groups']], ['Atlas','Beacon'])
        self.assertEqual(first['groups'][0]['counters'], dict(k=1, m=0, n=89, total=90))
        last = dispatch(self.s, None, dict(args, page=2))
        self.assertEqual([g['id'] for g in last['groups']], [''])
        self.assertEqual(last['row_count'], 1)
        self.assertEqual(dispatch(self.s, None, dict(args, page=3))['row_count'], 0)
        opened = dispatch(self.s, None, dict(args, folds=dict(all=False, exceptions=[SOURCE+':Atlas'])))
        self.assertEqual([s['id'] for s in opened['scenes']], ['b'])
        self.assertEqual(opened['counters'], first['counters'])
        self.assertEqual(opened['groups'], first['groups'])
        self.assertEqual(dispatch(self.s, None, dict(args, filters={'statuses':[]}))['groups'], [])
        with self.assertRaises(ValueError):
            dispatch(self.s, None, dict(args, folds={'exceptions':'bad'}))

    def test_collapsed_coappearances_preserve_shared_scenes_and_counters(self):
        self.seed([scene('a', ('p1','p2','p3')), scene('b', ('p1','p2')), scene('c', ('p1','p3'))])
        args = dict(op='browse', tracker='tracker', group_by='coappearance',
                    folds=dict(all=True, exceptions=[SOURCE+':p3']))
        result = dispatch(self.s, None, args)
        self.assertEqual([g['id'] for g in result['groups']], ['p2','p3'])
        self.assertEqual([s['id'] for s in result['scenes']], ['a','c'])
        self.assertEqual((result['total'], result['scene_total'], result['row_total']), (4,3,3))
        self.assertEqual(result['counters'], dict(k=0, m=0, n=3, total=3))

    def test_studio_search_is_literal_and_combines_with_saved_filters_and_statuses(self):
        self.seed([scene('a', studio='Étoile %_'), scene('b', studio='Étoile %_'),
                   scene('c', studio='Étoile %_'), scene('d', studio='Étoile 01'),
                   scene('e', tags=('t2',), studio='Étoile %_')])
        self.own('a')
        self.s.review('tracker', {}, ['b'], 'wishlisted')
        self.s.review('tracker', {}, ['c'], 'ignored')
        filters = dict(studio=['parent'], tag=['t1'], statuses=['wishlisted'])
        args = dict(op='browse', tracker='tracker', group_by='studio', filters=filters)
        page = dispatch(self.s, None, dict(args, studio_search='  étoILE %_ '))
        self.assertEqual(page['total'], 1)
        self.assertEqual(page['counters'], dict(k=1, m=1, n=2, total=3))
        self.assertEqual(page['scenes'][0]['id'], 'b')
        self.assertEqual(page['scenes'][0]['studio_group']['total'], 1)
        self.assertEqual(page['scenes'][0]['studio_group']['counters'], dict(k=1, m=1, n=2, total=3))
        self.assertEqual(dispatch(self.s, None, dict(args, studio_search='Parent'))['counters']['total'], 0)
        self.assertEqual(dispatch(self.s, None, args)['counters']['total'], 4)

    def test_studio_groups_distinguish_same_name_ids_and_wishlist_sources(self):
        second = scene('b', studio='second')
        second['studio']['name'] = 'child'
        self.seed([scene('a'), second])
        self.s.review('tracker', {}, ['a', 'b'], 'wishlisted')
        with self.s.db:
            self.s.db.execute("INSERT INTO sources VALUES ('other','https://other.example/graphql','Other',NULL)")
            self.s.db.execute("INSERT INTO scenes(source,id,title,metadata,preference) VALUES ('other','a','Other scene','{}','wishlisted')")
            self.s.db.execute("INSERT INTO entities VALUES ('other','a','studio','child','child',NULL)")
        rows = self.s.list_scenes('@wishlist', group_by='studio', studio_search='hil')['scenes']
        groups = [row['studio_group'] for row in rows]
        self.assertCountEqual([(g['source'], g['id'], g['total']) for g in groups],
                              [(SOURCE, 'child', 1), (SOURCE, 'second', 1), ('other', 'child', 1)])
        exact = dispatch(self.s, None, dict(op='browse', tracker='@wishlist', group_by='studio',
                                          studio_search='unrelated', studio_only=dict(source=SOURCE, id='child')))
        self.assertEqual([(r['source'], r['id']) for r in exact['scenes']], [(SOURCE, 'a')])
        self.assertEqual(exact['counters'], dict(k=0, m=1, n=1, total=1))

    def test_coappearances_group_before_paging_without_inflating_tracker_progress(self):
        self.seed([scene('a', ('p1','p2','p3','p2')), scene('b', ('p1','p2')),
                   scene('c', ('p3','p1')), scene('d'), scene('e', ())])
        self.own('a')
        self.s.review('tracker', {}, ['b'], 'wishlisted')
        self.s.review('tracker', {}, ['c'], 'ignored')
        args = dict(op='browse', tracker='tracker', group_by='coappearance', page_size=1, sort='title')
        pages = [dispatch(self.s, None, dict(args, page=i)) for i in range(1,8)]
        for page in pages:
            self.assertEqual((page['total'], page['scene_total']), (6, 5))
            self.assertEqual(page['counters'], dict(k=1, m=1, n=4, total=5))
        self.assertEqual(pages[-1]['scenes'], [])
        rows = [r for page in pages for r in page['scenes']]
        self.assertEqual([(r['coappearance_group']['id'], r['id']) for r in rows],
                         [('p2','a'), ('p2','b'), ('p3','a'), ('p3','c'), ('','d'), ('','e')])
        self.assertEqual(rows[1]['coappearance_group']['counters'], dict(k=1, m=1, n=2, total=2))
        self.assertEqual(rows[2]['coappearance_group']['counters'], dict(k=1, m=0, n=1, total=2))
        filtered = dispatch(self.s, None, dict(args, filters={'statuses':['available']}, page_size=20))
        self.assertEqual((filtered['total'], filtered['scene_total']), (2,1))
        self.assertEqual(filtered['counters'], pages[0]['counters'])
        group = filtered['scenes'][1]['coappearance_group']
        self.assertEqual(group['total'], 1)
        self.assertEqual(group['counters'], rows[2]['coappearance_group']['counters'])
        self.assertEqual(dispatch(self.s, None, dict(args, filters={'statuses':[]}))['total'], 0)

    def test_coappearance_genders_filter_heading_credits_before_counts_and_pagination(self):
        self.seed([scene('a', ('p1','p2','p3')), scene('b', ('p1','p2')),
                   scene('c', ('p1','p3')), scene('d', ('p1',))])
        self.own('a')
        self.s.review('tracker', {}, ['b'], 'wishlisted')
        self.s.review('tracker', {}, ['c'], 'ignored')
        args = dict(op='browse', tracker='tracker', group_by='coappearance', page_size=1, sort='title')
        def page(genders, **kwargs):
            return dispatch(self.s, None, dict(args, coappearance_genders=genders, **kwargs))
        male = page(['MALE'], page=2)
        self.assertEqual((male['total'], male['scene_total']), (2, 2))
        self.assertEqual(male['scenes'][0]['id'], 'b')
        self.assertEqual(male['counters'], dict(k=1, m=1, n=2, total=2))
        self.assertEqual(male['scenes'][0]['coappearance_group']['counters'], male['counters'])
        female = page(['FEMALE'], filters={'hide_ignored':True})
        self.assertEqual(female['total'], 1)
        self.assertEqual(female['scenes'][0]['coappearance_group']['id'], 'p3')
        self.assertEqual(female['counters'], dict(k=1, m=0, n=1, total=2))
        both = page(['FEMALE','MALE'])
        self.assertEqual((both['total'], both['scene_total']), (4,3))
        self.assertEqual(page([])['scene_total'], 4)
        self.assertEqual(page(['MALE'], coappearance_search='p3')['total'], 0)
        self.assertEqual(page(['FEMALE'], coappearance_only=dict(source=SOURCE,id='p2'))['total'], 0)
        self.assertEqual(page(['MALE'], coappearance_only=dict(source=SOURCE,id='p2'))['total'], 2)
        # The wishlist has no tracked performer to remove from the credits.
        for gender, ident in [('FEMALE', 'p1'), ('MALE', 'p2')]:
            wish = page([gender], tracker='@wishlist')
            self.assertEqual(wish['total'], 1)
            self.assertEqual(wish['scenes'][0]['coappearance_group']['id'], ident)
        self.assertEqual(page(['MALE'], group_by='studio')['total'], 4)
        self.assertEqual(page(['MALE'], group_by=None)['total'], 4)

    def test_coappearance_unknown_requires_a_credit_and_genders_support_stash_enum(self):
        record = scene('a', ('p1','one','two','three','four','five'))
        for p,gender in zip(record['performers'][1:], ['NON_BINARY', 'TRANSGENDER_MALE',
                                                      'TRANSGENDER_FEMALE', 'INTERSEX', None]):
            p['performer']['gender'] = gender
        self.seed([record,scene('solo')])
        def browse(genders):
            return self.s.list_scenes('tracker', group_by='coappearance', coappearance_genders=genders)
        for gender, ident in [('NON_BINARY','one'), ('TRANSGENDER_MALE','two'), ('TRANSGENDER_FEMALE','three'),
                              ('INTERSEX','four'), ('UNKNOWN','five')]:
            page = browse([gender])
            self.assertEqual([r['coappearance_group']['id'] for r in page['scenes']], [ident])
        self.assertEqual(browse(['MALE','FEMALE'])['total'], 0)
        for value in ['MALE', [None], ['t'], ['MALE']*33, ['a,b']]:
            with self.assertRaises(ValueError):
                browse(value)

    def test_coappearance_search_exact_selection_filters_and_reimports(self):
        first = scene('a', ('p1', 'one', 'two'))
        for p in first['performers'][1:]:
            p['performer']['name'] = 'Écho %_'
        self.seed([first, scene('b', ('p1', 'third'), tags=('t2',))])
        args = dict(op='browse', tracker='tracker', group_by='coappearance', filters={'tag':['t1']},
                    coappearance_search='  éCHO %_ ')
        page = dispatch(self.s, None, args)
        self.assertEqual([r['coappearance_group']['id'] for r in page['scenes']], ['one','two'])
        self.assertEqual(page['counters']['total'], 1)
        exact = dict(args, coappearance_only={'source':SOURCE, 'id':'two'}, coappearance_search='unused')
        self.assertEqual(dispatch(self.s, None, exact)['total'], 1)
        with self.assertRaises(ValueError):
            dispatch(self.s, None, dict(args, coappearance_only={'id':'one'}))
        self.seed([scene('a', ('p1', 'third'))])
        self.assertEqual(dispatch(self.s, None, exact)['total'], 0)
        page = dispatch(self.s, None, dict(args, coappearance_search='third'))
        self.assertEqual([r['id'] for r in page['scenes']], ['a'])

    def test_coappearance_wishlist_and_studio_trackers_include_all_performers_by_source(self):
        self.seed([scene('a', ('p1','p2'))])
        self.s.review('tracker', {}, ['a'], 'wishlisted')
        with self.s.db:
            self.s.db.execute("UPDATE trackers SET kind='studio' WHERE id='tracker'")
            self.s.db.execute("INSERT INTO sources VALUES ('other','https://other.example/graphql','Other',NULL)")
            self.s.db.execute("INSERT INTO scenes(source,id,title,metadata,preference) VALUES ('other','a','Other','{}','wishlisted')")
            self.s.db.execute("INSERT INTO entities VALUES ('other','a','performer','p1','p1',NULL)")
        page = self.s.list_scenes('tracker', group_by='coappearance')
        self.assertEqual([r['coappearance_group']['id'] for r in page['scenes']], ['p1','p2'])
        page = self.s.list_scenes('@wishlist', group_by='coappearance')
        self.assertEqual((page['total'], page['scene_total'], page['counters']['m']), (3,2,2))
        self.assertEqual([r['coappearance_group']['total'] for r in page['scenes']], [1,1,1])
        exact = self.s.list_scenes('@wishlist', group_by='coappearance', coappearance_only=dict(source='other', id='p1'))
        self.assertEqual([r['source'] for r in exact['scenes']], ['other'])

    def test_global_wishlist_deduplicates_trackers_and_keeps_orphan_history(self):
        self.seed()
        self.s.review('tracker',{},['a','b','c'],'wishlisted')
        self.own('b')
        with self.s.db:
            self.s.db.execute("INSERT INTO trackers(id,source,kind,remote_id,local_id,name) VALUES ('other',?,'performer','p2','2','Other')",(SOURCE,))
            self.s.db.execute("INSERT INTO memberships VALUES ('other',?,'a','test')",(SOURCE,))
            self.s.db.execute("DELETE FROM memberships WHERE scene='c'")
        result=dispatch(self.s,None,{'op':'browse','tracker':'@wishlist','include_facets':True})
        self.assertEqual({r['id'] for r in result['scenes']},{'a','c'})
        self.assertEqual(result['total'],2)
        self.assertNotIn('facets',result)
        dispatch(self.s,None,{'op':'review_wishlist','items':[{'source':SOURCE,'id':'a'}],'preference':'unreviewed'})
        self.assertEqual(self.s.list_scenes('@wishlist')['total'],1)

    def test_global_wishlist_review_uses_source_and_excludes_owned(self):
        self.seed()
        with self.s.db:
            self.s.db.execute("INSERT INTO sources VALUES ('other','https://other.example/graphql','Other',NULL)")
            self.s.db.execute("INSERT INTO scenes(source,id,title,metadata,preference) VALUES ('other','a','Other scene','{}','wishlisted')")
        self.s.review('tracker',{},['a','b'],'wishlisted')
        self.own('b')
        dispatch(self.s,None,{'op':'review_wishlist','items':[{'source':SOURCE,'id':'a'},{'source':SOURCE,'id':'b'}],'preference':'ignored'})
        result=self.s.list_scenes('@wishlist')
        self.assertEqual([(r['source'],r['id']) for r in result['scenes']],[('other','a')])
        self.assertEqual(self.s.one("SELECT preference FROM scenes WHERE source=? AND id='b'",(SOURCE,))['preference'],'wishlisted')

    def test_rename_saved_view_preserves_filters_and_save_updates_in_place(self):
        view=dispatch(self.s,None,{'op':'save_view','tracker':'tracker','name':'Original','filters':{'tag':['t1']}})
        dispatch(self.s,None,{'op':'rename_view','id':view['id'],'name':'Renamed'})
        row=self.s.one('SELECT * FROM views WHERE id=?',(view['id'],))
        self.assertEqual(row['name'],'Renamed')
        self.assertEqual(json.loads(row['filters'])['tag'],['t1'])
        dispatch(self.s,None,{'op':'save_view','id':view['id'],'tracker':'tracker','name':'Renamed','filters':{'tag':['t2']}})
        self.assertEqual(self.s.one('SELECT COUNT(*) n FROM views')['n'],1)
        self.assertEqual(json.loads(self.s.one('SELECT filters FROM views WHERE id=?',(view['id'],))['filters'])['tag'],['t2'])

    def test_blank_slate(self):
        self.assertEqual(self.counts(), {'k':0,'m':0,'n':0,'total':0})
    def test_unreviewed_counts_in_denominator(self):
        self.seed()
        self.assertEqual(self.counts()['n'], 3)
        self.assertEqual(self.counts()['m'], 0)
    def test_formula(self):
        self.seed(); self.own('a')
        self.s.review('tracker', {}, ['b'], 'wishlisted')
        self.s.review('tracker', {}, ['c'], 'ignored')
        self.assertEqual(self.counts(), {'k':1,'m':1,'n':2,'total':3})
    def test_available_cannot_be_ignored(self):
        self.seed(); self.own('a')
        self.assertEqual(self.s.review('tracker', {}, ['a'], 'ignored'), 0)
    def test_available_overrides_and_restores_preference(self):
        self.seed(); self.s.review('tracker', {}, ['a'], 'ignored'); self.own('a')
        self.assertEqual(self.counts()['n'], 3)
        with self.s.db: self.s.db.execute('DELETE FROM availability')
        self.assertEqual(self.counts()['n'], 2)
    def test_duplicate_copies_count_once(self):
        self.seed(); self.own('a'); self.own('a','43')
        self.assertEqual(self.counts()['k'], 1)
    def test_source_isolation(self):
        self.seed()
        with self.s.db: self.s.db.execute('INSERT INTO availability VALUES (?,?,?)', ('other', 'a', '5'))
        self.assertEqual(self.counts()['k'],0)
    def test_filters_combined_and_any_all(self):
        self.seed()
        self.assertEqual(self.s.list_scenes('tracker', {'performer':['p2'],'tag':['t1']})['total'],1)
        self.assertEqual(self.s.list_scenes('tracker', {'tag':['t1','t2'],'tag_mode':'all'})['total'],1)
        self.assertEqual(self.s.list_scenes('tracker', {'tag':['t1','t2'],'tag_mode':'any'})['total'],3)
    def test_studio_descendants(self):
        self.seed()
        self.assertEqual(self.s.list_scenes('tracker', {'studio':['parent']})['total'],3)
        self.assertEqual(self.s.list_scenes('tracker', {'studio':['parent'],'studio_descendants':False})['total'],0)
        parent=next(f for f in self.s.facets('tracker') if f['kind']=='studio' and f['id']=='parent')
        self.assertEqual(parent['n'],3)
    def test_literal_search_escaping(self):
        self.seed()
        self.assertEqual(self.s.list_scenes('tracker', {'search':'%'})['total'],0)
    def test_shared_status_and_metadata_upsert(self):
        self.seed(); self.s.review('tracker', {}, ['a'], 'wishlisted')
        with self.s.db:
            self.s.db.execute("INSERT INTO trackers(id,source,kind,remote_id,local_id,name) VALUES ('other',?,'studio','child','2','Studio')", (SOURCE,))
            self.s.ingest(self.s.tracker('other'), 'another', [scene('a')])
        self.assertEqual(self.s.counters('other')['m'],1)
    def test_facets_use_same_count_rules(self):
        self.seed(); self.own('b'); self.s.review('tracker', {}, ['a'], 'ignored')
        f = next(f for f in self.s.facets('tracker') if f['id']=='p1' and f['kind']=='performer')
        self.assertEqual((f['k'],f['n']),(1,2))
    def test_bulk_skips_owned(self):
        self.seed(); self.own('b')
        self.assertEqual(self.s.review('tracker', {}, None, 'wishlisted'),2)
    def test_bulk_rechecks_confirmation_count(self):
        self.seed()
        self.assertEqual(self.s.review_count('tracker',{}),3)
        self.own('b')
        with self.assertRaises(ValueError):self.s.review('tracker',{},None,'ignored',expected_count=3)
        self.assertEqual(self.counts()['n'],3)
    def test_changed_thumbnail_url_preserves_cached_image_until_replaced(self):
        self.seed()
        with self.s.db:
            self.s.db.execute("UPDATE scenes SET thumbnail='old.jpg',image_url='https://images.example/old.jpg' WHERE id='a'")
            replacement=scene('a');replacement['images']=[{'url':'https://images.example/new.jpg'}]
            self.s.ingest(self.tracker,'refresh',[replacement])
        row=self.s.one("SELECT thumbnail,image_error FROM scenes WHERE id='a'")
        self.assertEqual(row,{'thumbnail':'old.jpg','image_error':'outdated'})
    @patch('jobs.pace')
    @patch('jobs.download_thumbnail',side_effect=HTTPFailure(404))
    def test_bad_thumbnail_does_not_stop_remaining_images(self, download, pace):
        self.seed()
        with self.s.db:self.s.db.execute("UPDATE scenes SET image_url='https://images.example/a.jpg' WHERE id='a'")
        job=self.s.new_job('thumbnails','tracker',SOURCE)
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.s.one('SELECT status FROM jobs WHERE id=?',(job['id'],))['status'],'done')
        self.assertIn('404',self.s.one("SELECT image_error FROM scenes WHERE id='a'")['image_error'])
    def seed_thumbnails(self, count):
        self.seed([scene(str(i)) for i in range(count)])
        with self.s.db:
            self.s.db.execute("UPDATE scenes SET image_url='https://images.example/a.jpg'")
        return self.s.new_job('thumbnails','tracker',SOURCE)

    @patch('jobs.pace')
    @patch('jobs.download_thumbnail', return_value='cached.jpg')
    def test_thumbnail_batch_checkpoints_25_and_resumes_remaining(self, download, pace):
        job = self.seed_thumbnails(28)
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(download.call_count,25)
        self.assertEqual(pace.call_count,25)
        self.assertTrue(all(call.args[1:] == (SOURCE,None) for call in pace.call_args_list))
        row=self.s.one('SELECT processed,status FROM jobs WHERE id=?',(job['id'],))
        self.assertEqual(row,{'processed':25,'status':'queued'})
        self.assertEqual(len(self.stash.queued),1)
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(download.call_count,28)
        self.assertEqual(self.s.one('SELECT processed,status FROM jobs WHERE id=?',(job['id'],)),{'processed':28,'status':'done'})

    @patch('jobs.pace')
    def test_thumbnail_batch_stops_when_paused_between_downloads(self, pace):
        job=self.seed_thumbnails(28)
        def download(store, scene):
            if scene['id']=='1':
                dispatch(self.s,self.stash,{'op':'control_job','id':job['id'],'action':'pause'})
            return 'cached.jpg'
        with patch('jobs.download_thumbnail',side_effect=download) as mocked:
            tick(self.s,self.stash,job['id'],job['token'])
        self.assertLessEqual(mocked.call_count,2)
        self.assertEqual(self.s.one('SELECT status FROM jobs WHERE id=?',(job['id'],))['status'],'paused')
        self.assertEqual(self.stash.queued,[])

    @patch('jobs.pace')
    def test_thumbnail_rate_limit_preserves_completed_images(self, pace):
        job=self.seed_thumbnails(28)
        with patch('jobs.download_thumbnail',side_effect=['cached.jpg',HTTPFailure(429,'60')]):
            tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.s.one('SELECT processed,status FROM jobs WHERE id=?',(job['id'],)),{'processed':1,'status':'paused'})
        self.assertEqual(self.s.one('SELECT COUNT(*) n FROM scenes WHERE thumbnail IS NOT NULL')['n'],1)

    def test_cancel_thumbnail_jobs_invalidates_continuations_and_keeps_cache(self):
        job=self.seed_thumbnails(3)
        with self.s.db:
            self.s.db.execute("UPDATE scenes SET thumbnail='kept.jpg' WHERE id='0'")
        result=dispatch(self.s,None,{'op':'cancel_thumbnail_jobs'})
        self.assertEqual(result['cancelled'],1)
        self.assertEqual(tick(self.s,self.stash,job['id'],job['token']),{'skipped':True})
        self.assertEqual(self.s.one("SELECT thumbnail FROM scenes WHERE id='0'")['thumbnail'],'kept.jpg')

    def test_saved_view_cascades_and_history_retained(self):
        self.seed()
        dispatch(self.s,self.stash,{'op':'save_view','tracker':'tracker','name':'Pairing','filters':{'performer':['p2']}})
        dispatch(self.s,self.stash,{'op':'remove_tracker','id':'tracker','confirmed':True})
        self.assertEqual(self.s.rows('SELECT * FROM views'),[])
        self.assertEqual(self.s.one('SELECT COUNT(*) n FROM scenes')['n'],3)
    def test_cleanup_preserves_shared_data(self):
        self.seed()
        with self.s.db: self.s.db.execute("DELETE FROM memberships WHERE scene='a'")
        result=dispatch(self.s,self.stash,{'op':'cleanup','confirmed':True})
        self.assertEqual(result['removed'],1)
        self.assertEqual(self.s.one('SELECT COUNT(*) n FROM scenes')['n'],2)
    def test_bootstrap_redacts_credentials(self):
        result=dispatch(self.s,self.stash,{'op':'bootstrap'})
        self.assertNotIn('not-returned',encode(result))
        self.assertNotIn('api_key',encode(result))
    def test_offline_cached_operations(self):
        self.seed()
        class NoNetwork:
            def __getattr__(self,key): raise AssertionError('Network called: '+key)
        for op in ('scenes','facets'):
            dispatch(self.s,NoNetwork(),{'op':op,'tracker':'tracker'})
    def test_sync_atomic_on_failure(self):
        self.own('old')
        self.s.set_meta('library_scene_count', 13)
        self.stash.pages={1:{'count':501,'scenes':[{'id':'7','files':[{'id':'f'}],'stash_ids':[{'endpoint':URL,'stash_id':'new'}]}]},2:RuntimeError('offline')}
        job=self.s.new_job('sync')
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.s.rows('SELECT scene FROM availability'),[{'scene':'old'}])
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.s.rows('SELECT scene FROM availability'),[{'scene':'old'}])
        self.assertEqual(self.s.meta('library_scene_count'), 13)
    def test_ownership_needs_a_complete_library_snapshot(self):
        self.own('old')
        self.stash.pages={1:{'count':7,'scenes':[]}}
        job=self.s.new_job('sync')
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertIsNone(self.s.meta('library_synced'))
        self.assertEqual(self.s.rows('SELECT scene FROM availability'),[{'scene':'old'}])
        self.assertEqual(self.s.one('SELECT status FROM jobs WHERE id=?',(job['id'],))['status'],'error')

    def test_sync_replaces_and_ignores_fileless(self):
        self.own('old')
        self.stash.pages={1:{'count':2,'scenes':[{'id':'7','updated_at':'2026-01-02T00:00:00Z','files':[{'id':'f'}],'stash_ids':[{'endpoint':URL,'stash_id':'new'}]},{'id':'8','files':[],'stash_ids':[{'endpoint':URL,'stash_id':'fileless'}]}]}}
        job=self.s.new_job('sync'); tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.s.rows('SELECT scene FROM availability'),[{'scene':'new'}])
        self.assertEqual(self.s.meta('library_latest'),'2026-01-02T00:00:00Z')
        # Compare the library total, including unmatched and fileless scenes.
        self.assertEqual(dispatch(self.s,self.stash,{'op':'dashboard'})['library_scene_count'],2)
        self.s.db.execute("DELETE FROM meta WHERE key='library_scene_count'")
        self.assertEqual(dispatch(self.s,self.stash,{'op':'dashboard','include_counts':False})['library_scene_count'],2)
    def test_duplicate_tick_is_noop_after_completion(self):
        self.stash.pages={1:{'count':0,'scenes':[]}}
        job=self.s.new_job('sync'); tick(self.s,self.stash,job['id'],job['token'])
        self.assertTrue(tick(self.s,self.stash,job['id'],job['token'])['skipped'])
    def test_cancel_invalidates_queued_token(self):
        job=self.s.new_job('sync')
        dispatch(self.s,self.stash,{'op':'control_job','id':job['id'],'action':'cancel'})
        self.assertTrue(tick(self.s,self.stash,job['id'],job['token'])['skipped'])
    def test_quiesce_prevents_new_work(self):
        dispatch(self.s,self.stash,{'op':'quiesce','confirmed':True})
        with self.assertRaises(ValueError):dispatch(self.s,self.stash,{'op':'start_job','kind':'sync'})
    def test_reset_stale_job_cannot_recreate_data(self):
        job=self.s.new_job('sync')
        run({'args':{'op':'reset','confirmed':True}},self.root)
        self.assertFalse((self.root/'data').exists())
        self.assertTrue(run({'args':{'op':'tick','job':job['id'],'token':job['token']}},self.root)['skipped'])
        self.assertFalse((self.root/'data').exists())
    def test_clear_images_preserves_choices(self):
        self.seed(); self.s.review('tracker',{},['a'],'ignored')
        path=self.root/'data/thumbnails/image.jpg'; path.write_bytes(b'image')
        dispatch(self.s,self.stash,{'op':'clear_thumbnails','confirmed':True})
        self.assertFalse(path.exists())
        self.assertEqual(self.counts()['n'],2)
        self.assertTrue(self.s.meta('images_cleared'))
    @patch('jobs.pace')
    @patch('jobs.box_for')
    def test_full_refresh_reconciles_only_at_end(self, box, pace):
        self.seed()
        box.return_value.page.side_effect=[{'count':26,'scenes':[scene('a')]},{'count':26,'scenes':[scene('b')]}]
        job=self.s.new_job('full','tracker',SOURCE)
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.counts()['total'],3)
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.counts()['total'],3)
        box.return_value.by_ids.return_value=[None]
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.counts()['total'],3)
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.counts()['total'],2)
        self.assertTrue(self.s.tracker('tracker')['complete'])
    @patch('jobs.pace')
    @patch('jobs.box_for')
    def test_rate_limit_keeps_watermark_and_pauses(self, box, pace):
        box.return_value.page.side_effect=HTTPFailure(429,'120')
        job=self.s.new_job('full','tracker',SOURCE)
        tick(self.s,self.stash,job['id'],job['token'])
        j=self.s.one('SELECT * FROM jobs WHERE id=?',(job['id'],))
        self.assertEqual(j['status'],'paused')
        self.assertIsNone(self.s.tracker('tracker')['watermark'])
        self.assertGreater(json.loads(j['extra'])['retry_at'],time.time()+100)
    @patch('jobs.pace')
    @patch('jobs.box_for')
    def test_new_scan_overlap_stops_without_pruning(self, box, pace):
        self.seed()
        with self.s.db:self.s.db.execute("UPDATE trackers SET complete=1,watermark='2026-11-10T12:00:00Z'")
        box.return_value.page.return_value={'count':100,'scenes':[scene('new',updated='2026-11-09T12:00:00Z')]}
        job=self.s.new_job('new','tracker',SOURCE)
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.counts()['total'],4)
        self.assertEqual(self.s.one('SELECT status FROM jobs WHERE id=?',(job['id'],))['status'],'done')
        self.assertEqual(self.s.tracker('tracker')['watermark'],'2026-11-10T12:00:00Z')
    @patch('jobs.pace')
    @patch('jobs.box_for')
    def test_catalog_completion_never_automatically_downloads_images(self, box, pace):
        box.return_value.page.return_value={'count':1,'scenes':[scene('a')]}
        job=self.s.new_job('full','tracker',SOURCE)
        tick(self.s,self.stash,job['id'],job['token'])
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.s.rows("SELECT * FROM jobs WHERE kind='thumbnails'"),[])

    @patch('jobs.pace')
    @patch('jobs.box_for')
    def test_reconciliation_preserves_scene_moved_between_pages(self, box, pace):
        self.seed()
        box.return_value.page.return_value={'count':2,'scenes':[scene('a'),scene('b')]}
        box.return_value.by_ids.return_value=[scene('c')]
        job=self.s.new_job('full','tracker',SOURCE)
        for _ in range(3):tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.counts()['total'],3)
        self.assertTrue(self.s.tracker('tracker')['complete'])

    def test_sync_restarts_when_library_size_changes(self):
        self.own('old')
        self.stash.pages={1:{'count':501,'scenes':[]},2:{'count':502,'scenes':[]}}
        job=self.s.new_job('sync')
        with self.s.db:self.s.db.execute('UPDATE jobs SET page=2,total=501 WHERE id=?',(job['id'],))
        tick(self.s,self.stash,job['id'],job['token'])
        self.assertEqual(self.s.one('SELECT page FROM jobs WHERE id=?',(job['id'],))['page'],1)
        self.assertEqual(self.s.rows('SELECT scene FROM availability'),[{'scene':'old'}])


if __name__ == '__main__': unittest.main()
