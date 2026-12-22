import importlib.util
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('rank_snapshot', Path(__file__).resolve().parents[1]/'backend/rank_snapshot.py')
ranks = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ranks)
spec = importlib.util.spec_from_file_location('tiers', Path(__file__).resolve().parents[1]/'backend/main.py')
tiers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tiers)


class LibraryFixture(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)/'stash #1.sqlite'
        db = sqlite3.connect(self.path)
        db.executescript("""
            CREATE TABLE schema_migrations(version INTEGER, dirty INTEGER);
            INSERT INTO schema_migrations VALUES(86,0);
            CREATE TABLE scenes(id INTEGER PRIMARY KEY, studio_id INTEGER, rating INTEGER);
            CREATE TABLE performers(id INTEGER PRIMARY KEY, gender TEXT, favorite INTEGER, rating INTEGER);
            CREATE TABLE studios(id INTEGER PRIMARY KEY, parent_id INTEGER, favorite INTEGER, organized INTEGER, rating INTEGER);
            CREATE TABLE studios_tags(studio_id INTEGER, tag_id INTEGER);
            INSERT INTO studios VALUES(8,NULL,1,0,80),(3,8,0,1,NULL),(7,8,0,1,40);
            INSERT INTO studios_tags VALUES(3,11);
            CREATE TABLE performers_scenes(performer_id INTEGER, scene_id INTEGER);
            CREATE TABLE images(id INTEGER PRIMARY KEY, studio_id INTEGER, o_counter INTEGER);
            CREATE TABLE galleries(id INTEGER PRIMARY KEY, studio_id INTEGER);
            CREATE TABLE performers_images(performer_id INTEGER, image_id INTEGER);
            CREATE TABLE performers_galleries(performer_id INTEGER, gallery_id INTEGER);
            CREATE TABLE scenes_tags(scene_id INTEGER, tag_id INTEGER);
            CREATE TABLE performers_tags(performer_id INTEGER, tag_id INTEGER);
            CREATE TABLE scenes_view_dates(scene_id INTEGER, view_date TEXT);
            CREATE TABLE scenes_o_dates(scene_id INTEGER, o_date TEXT);
            INSERT INTO scenes VALUES(4,8,90),(2,NULL,NULL),(1,3,95);
            INSERT INTO performers VALUES(9,'FEMALE',1,80),(7,NULL,0,NULL),(6,'MALE',0,NULL);
            INSERT INTO performers_scenes VALUES(9,4),(7,4),(9,2);
            INSERT INTO images VALUES(21,11,2);
            INSERT INTO galleries VALUES(31,13);
            INSERT INTO performers_images VALUES(6,21);
            INSERT INTO performers_galleries VALUES(9,31);
            INSERT INTO scenes_tags VALUES(4,3);
            INSERT INTO performers_tags VALUES(7,12);
            INSERT INTO scenes_view_dates VALUES(4,'a'),(4,'b');
            INSERT INTO scenes_o_dates VALUES(2,'a');
        """)
        db.close()


class SnapshotTest(LibraryFixture):
    def test_studio_snapshot_includes_direct_counts_and_omits_missing_studios(self):
        filters = dict(studios=[dict(id='8')], tags=[dict(id='11')], rating='no',
                       rules=[dict(field=k) for k in ('favorite', 'organized', 'child_count', 'scene_count')])
        ctx = dict(ids=['3', '5', '8', '7'], views=[dict(filters=filters)])
        result = ranks.snapshot(self.path, 'studios', ctx)
        self.assertEqual(result['ids'], ['3', '8', '7'])
        self.assertEqual(result['facts'], dict(parents=[8, None, 8], tags=['11', None, None],
                         favorite=[0, 1, 0], organized=[1, 0, 1], rating100=[None, 80, 40],
                         child_count=[0, 2, 0], scene_count=[1, 1, 0]))

    def test_bounded_id_only_lookup_preserves_order_and_omits_orphans(self):
        ids = [str(n) for n in range(1100, 0, -1)]
        context = dict(ids=ids, rev=3)
        before = self.path.read_bytes()
        result = ranks.snapshot(self.path, 'scenes', context)
        self.assertEqual(result, dict(ids=['4', '2', '1'], rev=3, facts={}))
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(len(context['ids']), 1100)

    def test_columns_are_aligned_with_verified_ids_and_only_requested_for_active_filters(self):
        f = dict(performers=[dict(id='7')], studio_exclude=[dict(id='3')], tags=[dict(id='3')],
                 o='yes', played='no', rating='yes')
        ctx = dict(ids=['2', '3', '4', '1'], views=[dict(filters=f)])
        result = ranks.snapshot(self.path, 'scenes', ctx)
        self.assertEqual(result['ids'], ['2', '4', '1'])
        self.assertEqual(result['facts']['studios'], [None, 8, 3])
        self.assertEqual(result['facts']['tags'], [None, '3', None])
        self.assertEqual(set(result['facts']['performers'][1].split(',')), {'7', '9'})
        self.assertEqual(result['facts']['play_count'], [0, 1, 0])
        self.assertEqual(result['facts']['o_counter'], [1, 0, 0])
        self.assertEqual(result['facts']['rating100'], [None, 90, 95])
        f = dict(genders=['UNSET'], played='yes', tags=[dict(id='12')], o='yes', studios=[dict(id='8')],
                 rules=[dict(field='filter_favorites', value=True)])
        ctx = dict(ids=['6', '7', '9'], views=[dict(filters=f)])
        result = ranks.snapshot(self.path, 'performers', ctx)
        self.assertEqual(result['facts'], dict(gender=['MALE', None, 'FEMALE'], tags=[None,'12',None],
                         filter_favorites=[0,0,1], play_count=[0,1,1], o_counter=[1,0,1],
                         studios=['11', '8', '8,13']))

    def test_unavailable_library_and_incompatible_schema_fall_back_without_creating_files(self):
        ctx = dict(ids=['1'], rev=3)
        self.assertIsNone(ranks.database_path(dict(Host='remote.example', Port=9999)))
        for error in (TimeoutError(), PermissionError()):
            with patch.object(ranks, 'database_path', side_effect=error):
                self.assertIs(ranks.verified_context({'Host':'localhost'}, 'scenes', ctx), ctx)
        missing = self.path.with_name('absent.sqlite')
        with patch.object(ranks, 'database_path', return_value=missing):
            self.assertIs(ranks.verified_context({'Host':'localhost'}, 'scenes', ctx), ctx)
        self.assertFalse(missing.exists())
        with sqlite3.connect(self.path) as db:
            db.execute("UPDATE schema_migrations SET version=87")
        db.close()
        self.assertIs(ranks.snapshot(self.path, 'scenes', ctx), ctx)
        with patch.object(ranks, 'database_path') as locate:
            ranks.verified_context({'Host':'localhost'}, 'scenes', {'ids':[]})
            locate.assert_not_called()


class ReconciliationTest(LibraryFixture):
    def setUp(self):
        super().setUp()
        self.store = tiers.Store(self.path.with_name('board.sqlite'))
        self.addCleanup(self.store.db.close)
        self.enterContext(patch.dict(sys.modules, rank_snapshot=ranks))
        self.enterContext(patch.object(tiers, '_instance', self.store))
        self.locate = self.enterContext(patch.object(ranks, 'database_path', return_value=self.path))
        self.kind = 'scenes'
        self.board = {}

    def call(self, op, **opts):
        args = dict(kind=self.kind, op=op, view='all', rev=self.board.get('rev'),
                    generation=self.board.get('generation'))
        args.update(opts)
        result = tiers.run(dict(args=args, server_connection={'Host': 'localhost'}))
        if 'generation' in result:
            self.board = result
        return result

    def populate(self, keys):
        self.call('open', ids=keys, signature='{}')
        for key in keys:
            self.call('move', item=key, tier='S')
        self.locate.assert_not_called()

    def edit_library(self, sql):
        with sqlite3.connect(self.path) as db:
            db.execute(sql)
        db.close()

    def refresh(self, keys):
        return self.call('open', ids=keys, signature='{}', resume=True, include_rows=False)

    def test_global_refresh_closes_a_deleted_rank_and_keeps_the_survivor_in_place(self):
        self.populate(['1', '2', '4'])
        self.edit_library('DELETE FROM scenes WHERE id=2')
        before = self.path.read_bytes()
        rev = self.board['rev']
        result = self.refresh(['1', '4'])
        self.assertEqual(self.store.ordered('scenes', 'S'), ['1', '4'])
        self.assertEqual(result['rows']['S'], ['1', '4'])
        self.assertEqual(result['rev'], rev + 1)
        self.assertEqual(self.call('library', snapshot=True)['snapshot']['rows'], result['rows'])
        self.assertEqual(self.call('rankContext', item='4')['ids'], ['1', '4'])
        self.assertEqual(self.call('rankContext', item='2', includeLists=True)['ids'], [])
        self.assertEqual(self.call('cardTiers', ids=['2'])['tiers'], [])
        self.assertEqual(self.call('cardTiers', ids=['4'])['tiers'][0]['ids'], ['4'])
        self.assertEqual(self.call('open', view='draft', ids=['4'], signature='filtered')['rows'], result['rows'])
        self.assertEqual(self.call('setTier', item='5', tier='S')['count'], 3)
        self.assertEqual(self.path.read_bytes(), before)
        self.locate.assert_called_once()

    def test_performers_are_checked_together_and_restore_only_the_same_ids(self):
        self.kind = 'performers'
        self.populate(['6', '7', '9'])
        self.edit_library('DELETE FROM performers WHERE id IN (6,7)')
        with patch.object(ranks, 'snapshot', wraps=ranks.snapshot) as snapshot:
            result = self.refresh(['9', '10'])
            self.assertEqual(result['rows']['S'], ['9'])
            self.assertEqual(result['hand'], ['10'])
            self.assertEqual(set(snapshot.call_args.args[2]['ids']), {'6', '7'})
            snapshot.assert_called_once()
        before = self.store.db.total_changes
        self.assertNotIn('rows', self.refresh(['9', '10']))
        self.assertEqual(self.store.db.total_changes, before)
        self.locate.assert_called_once()
        stale = self.refresh(['6', '9', '10'])
        self.assertNotIn('rows', stale)
        self.assertEqual(stale['hand'], ['10'])
        self.assertEqual(stale['remaining'], 0)
        self.edit_library('INSERT INTO performers(id) VALUES(7)')
        result = self.refresh(['7', '9', '10'])
        self.assertEqual(result['rows']['S'], ['7', '9'])
        self.assertEqual(result['hand'], ['10'])
        self.assertEqual(self.call('revision', kind='scenes')['rev'], 0)

    def test_inactive_slot_survives_restart_and_insertions_in_the_same_gap(self):
        self.populate(['1', '2', '4'])
        self.edit_library('DELETE FROM scenes WHERE id=2')
        self.refresh(['1', '4'])
        self.store.db.close()
        store = tiers.Store(self.path.with_name('board.sqlite'))
        self.addCleanup(store.db.close)
        self.enterContext(patch.object(tiers, '_instance', store))
        self.assertEqual(self.call('library', snapshot=True)['snapshot']['rows']['S'], ['1', '4'])
        for index in range(40):
            key = str(index + 10)
            self.call('open', ids=[key], view='draft', signature='filtered')
            self.call('move', item=key, tier='S', anchor='4', view='draft')
        self.edit_library('INSERT INTO scenes(id) VALUES(2)')
        ids = ['1', '2', '4', *map(str, range(10, 50))]
        rows = self.call('open', ids=ids, signature='{}')['rows']
        self.assertEqual(rows['S'], ['1', '2', *ids[3:], '4'])

    def test_no_check_for_matching_board_filtered_views_or_candidate_draws(self):
        self.populate(['1', '2'])
        self.assertNotIn('rows', self.refresh(['2', '1']))
        self.call('library', snapshot=True)
        self.call('rankContext', item='1')
        self.call('cardTiers', ids=['2'])
        for op in ('next', 'sort', 'unskip'):
            self.call(op, ids=[], signature='{}')
        saved = self.call('saveView', filters={}, name='Test')['id']
        for view, signature in [('draft', '{}'), (saved, '{}'), ('all', '{"q":"filtered"}')]:
            self.call('open', ids=[], view=view, signature=signature)
        self.locate.assert_not_called()
        self.assertEqual(self.board['rev'], 2)

    def test_incomplete_search_or_failed_check_cannot_deactivate_live_ids(self):
        self.populate(['1', '2', '4'])
        self.assertNotIn('rows', self.refresh([]))
        self.edit_library('DELETE FROM scenes WHERE id=2')
        self.locate.side_effect = TimeoutError
        self.assertNotIn('rows', self.refresh(['1', '4']))
        self.locate.side_effect = None
        self.edit_library('UPDATE schema_migrations SET dirty=1')
        self.assertNotIn('rows', self.refresh(['1', '4']))
        self.assertEqual(self.board['rev'], 3)
        self.assertEqual(self.store.ordered('scenes', 'S'), ['1', '2', '4'])

    def test_concurrent_edit_during_verification_invalidates_a_resumed_check(self):
        self.populate(['1', '2'])
        self.edit_library('DELETE FROM scenes WHERE id=2')
        def edit(_):
            self.assertFalse(self.store.lock.locked())
            self.assertFalse(self.store.db.in_transaction)
            self.call('setTier', item='1', tier='A')
            return self.path
        self.locate.side_effect = edit
        with self.assertRaisesRegex(ValueError, 'another tab'):
            self.refresh(['1'])
        self.assertEqual(self.store.ordered('scenes', 'S'), ['2'])
        self.assertEqual(self.store.ordered('scenes', 'A'), ['1'])

    def test_undo_uses_the_next_live_neighbor_and_skips_deleted_moves(self):
        self.populate(['1', '2', '4'])
        self.call('move', item='1', tier='A')
        self.call('move', item='2', tier='B')
        self.edit_library('DELETE FROM scenes WHERE id=2')
        result = self.refresh(['1', '4'])
        self.assertEqual(result['undo']['anchor'], '4')
        self.call('undo')
        self.assertEqual(self.store.ordered('scenes', 'S'), ['1', '4'])
        self.call('undo')
        self.call('undo')
        self.assertIsNone(self.board['undo'])
        self.assertNotIn('2', self.board['hand'])

    def test_deletion_after_unplacement_cannot_be_undone(self):
        self.populate(['1'])
        self.call('move', item='1', tier=None)
        self.edit_library('DELETE FROM scenes WHERE id=1')
        result = self.refresh([])
        self.assertIsNone(result['undo'])
        self.assertEqual(result['hand'], [])
        self.assertEqual(result['rows']['S'], [])

    def test_tier_edits_move_dormant_slots_and_allow_removing_an_empty_tier(self):
        self.populate(['1', '2'])
        self.edit_library('DELETE FROM scenes WHERE id=1')
        result = self.refresh(['2'])
        self.call('configure', tiers=result['tiers'][1:], destinations={'S': 'A'})
        self.edit_library('INSERT INTO scenes(id) VALUES(1)')
        self.assertEqual(self.refresh(['1', '2'])['rows']['A'], ['1', '2'])
        self.edit_library('DELETE FROM scenes')
        self.refresh([])
        self.call('configure', tiers=result['tiers'][2:])
        self.edit_library('INSERT INTO scenes(id) VALUES(2)')
        self.assertEqual(self.refresh(['2'])['hand'], ['2'])
