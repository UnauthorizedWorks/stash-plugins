import importlib.util
import sqlite3
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('tiers', Path(__file__).resolve().parents[1]/'backend/main.py')
tiers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tiers)


class BoardTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)/'tier-maker.sqlite3'
        self.store = tiers.Store(self.path)
        self.addCleanup(lambda: self.store.db.close())
        self.kind, self.view = 'scenes', 'all'
        self.board = {}

    def call(self, op, **args):
        data = dict(kind=self.kind, op=op, view=self.view, rev=self.board.get('rev'),
                    generation=self.board.get('generation'))
        data.update(args)
        result = self.store.request(data)
        if 'generation' in result:
            self.board = result
        return result

    def open(self, ids, view='all', kind='scenes', signature='{}'):
        self.kind, self.view = kind, view
        return self.call('open', ids=list(ids), signature=signature)

    def test_upgrading_adds_an_independent_studio_board_with_shared_saved_placements(self):
        for kind, tier in [('scenes', 'S'), ('performers', 'A')]:
            self.call('setTier', kind=kind, item=1, tier=tier, rev=0)
        with self.store.db:
            self.store.db.execute("DELETE FROM boards WHERE kind='studios'")
        self.store.db.close()
        self.store = tiers.Store(self.path)
        board = self.open([1, 2], kind='studios')
        self.assertEqual((board['rev'], board['rows']['S']), (0, []))
        folder = self.call('saveFolder', name='Networks')['id']
        saved = self.call('saveView', name='Studios', folder=folder, filters={'q': 'North'})['id']
        self.open([1], saved, 'studios', '{"q":"North"}')
        self.call('move', item=1, tier='B')
        self.assertEqual(self.open([1, 2], kind='studios')['rows']['B'], ['1'])
        self.assertEqual(self.call('rankContext', item=1, includeLists=True)['views'][0]['id'], saved)
        self.call('undo')
        self.assertEqual(self.store.ordered('studios', 'B'), [])
        self.assertEqual(self.store.ordered('scenes', 'S'), ['1'])
        self.assertEqual(self.store.ordered('performers', 'A'), ['1'])

    def test_rank_context_is_read_only_and_scoped_to_placed_items(self):
        self.call('saveView', kind='performers', name='People', filters={})
        folder = self.call('saveFolder', name='Favourites')['id']
        saved = self.call('saveView', name='Films', folder=folder, filters={'q': 'a'})['id']
        self.open([1, 2, 3, 4], saved)
        self.call('move', item='3', tier='A')
        self.call('move', item='2', tier='A', anchor='3')
        self.call('move', item='1', tier='S')
        self.call('skip', item='4')
        before = list(self.store.db.iterdump())
        self.store.db.execute('PRAGMA query_only=ON')
        try:
            short = self.call('rankContext', item=2)
            self.assertEqual(short, {'rev': self.board['rev'], 'ids': ['1', '2']})
            full = self.call('rankContext', item='2', includeLists=True)
            self.assertEqual(full['ids'], ['1', '2', '3'])
            self.assertEqual([v['id'] for v in full['views']], [saved])
            self.assertEqual(full['views'][0]['filters'], {'q': 'a'})
            self.assertEqual([f['id'] for f in full['folders']], [folder])
            for kind, key in [('performers', '2'), ('scenes', '4')]:
                result = self.call('rankContext', kind=kind, item=key, includeLists=True)
                self.assertEqual(result['ids'], [])
                self.assertNotIn('views', result)
            for key, order in [('4', ['1', '2', '3', '4']), ('2', ['1', '3', '2'])]:
                preview = self.call('rankContext', item=key, includeLists=True, preview=True)
                self.assertEqual(preview['ids'], order)
                self.assertEqual([v['id'] for v in preview['views']], [saved])
            with self.assertRaisesRegex(ValueError, 'Invalid library ID'):
                self.call('rankContext', item='123x')
        finally:
            self.store.db.execute('PRAGMA query_only=OFF')
        self.assertEqual(list(self.store.db.iterdump()), before)

    def test_inline_rank_context_includes_later_placements_on_large_boards(self):
        self.call('saveView', name='Films', filters={})
        self.open([1, 2, 3])
        self.call('move', item='1', tier='S')
        self.call('move', item='2', tier='A')
        def lookup(item):
            return self.call('rankContext', item=item, verify=True, includeLists=True)
        self.assertNotIn('views', lookup(3))
        self.assertEqual(lookup(1)['ids'], ['1', '2'])
        self.assertNotIn('views', self.call('rankContext', item=1, verify=True))
        with self.store.db:
            self.store.db.executemany("INSERT INTO placements VALUES ('scenes',?,'B',?)",
                                      [(str(i), i) for i in range(4, 503)])
        full = lookup(1)
        self.assertEqual(len(full['ids']), 501)
        self.assertEqual(full['ids'][:3], ['1', '2', '4'])
        self.assertEqual(len(full['views']), 1)
        self.assertNotIn('views', lookup(3))

    def test_rank_context_follows_custom_tiers_undo_and_unplacement(self):
        self.open([1, 2, 3], kind='performers')
        tiers = [dict(id='z', name='First', color='#112233', low=95),
                 dict(id='a', name='Rest', color='#abcdef', low=1)]
        self.call('configure', tiers=tiers)
        self.call('move', item='3', tier='a')
        self.call('move', item='1', tier='z')
        self.call('move', item='2', tier='z')
        def prefix():
            return self.call('rankContext', item='3')['ids']
        self.assertEqual(prefix(), ['1', '2', '3'])
        self.call('move', item='3', tier='z', anchor='1')
        self.assertEqual(prefix(), ['3'])
        self.call('undo')
        self.assertEqual(prefix(), ['1', '2', '3'])
        self.call('move', item='3', tier=None)
        self.assertEqual(prefix(), [])

    def test_card_tiers_share_the_detail_placement_and_never_change_a_board(self):
        self.open([1, 2, 3])
        self.call('move', item='1', tier='A')
        self.call('move', item='2', tier='A')
        self.open([1, 2], kind='performers')
        self.call('configure', tiers=[dict(id='top', name='Star performer', color='#223344', low=1)])
        self.call('move', item='1', tier='top')
        before = list(self.store.db.iterdump())
        self.store.db.execute('PRAGMA query_only=ON')
        try:
            batch = self.call('cardTiers', ids=['1', 1, 2, 44])
            self.assertEqual(batch['tiers'], [dict(name='Star performer', color='#223344', ids=['1'])])
            detail = self.call('rankContext', item='1', includeLists=True)
            self.assertEqual(detail['tier'], 'top')
            self.assertEqual(detail['tiers'][0]['name'], 'Star performer')
            unplaced = self.call('rankContext', item='2', includeLists=True)
            self.assertIsNone(unplaced['tier'])
            self.assertEqual(unplaced['tiers'], detail['tiers'])
            scenes = self.call('cardTiers', kind='scenes', ids=list(range(1, 501)))
            self.assertEqual(len(scenes['tiers']), 1)
            self.assertEqual(scenes['tiers'][0]['name'], 'A')
            self.assertCountEqual(scenes['tiers'][0]['ids'], ['1', '2'])
            for ids in [[], [0], ['2x'], '1', None, [1] * 501]:
                with self.assertRaises(ValueError):
                    self.call('cardTiers', ids=ids)
        finally:
            self.store.db.execute('PRAGMA query_only=OFF')
        self.assertEqual(list(self.store.db.iterdump()), before)
        self.call('undo')
        self.assertEqual(self.call('cardTiers', ids=['1']), dict(tiers=[]))

    def test_detail_placement_appends_without_a_session_and_undo_restores_order(self):
        for kind in ('scenes', 'performers', 'studios'):
            self.kind = kind
            for rev, key in enumerate([3, 1, 2]):
                result = self.call('setTier', item=key, tier='A', rev=rev)
                self.assertEqual(result, dict(rev=rev+1, tier='A', count=rev+1))
            self.assertEqual(self.call('setTier', item=1, tier='A', rev=3), dict(rev=3, tier='A'))
            self.assertEqual(self.store.ordered(kind, 'A'), ['3', '1', '2'])
            self.assertIsNone(self.store.one('SELECT 1 FROM sessions WHERE kind=?', kind))
            with self.assertRaisesRegex(ValueError, 'board changed'):
                self.call('setTier', item=1, tier='B', rev=2)
            with self.assertRaisesRegex(ValueError, 'Unknown tier'):
                self.call('setTier', item=1, tier='', rev=3)
            self.assertEqual(self.call('setTier', item=1, tier='B', rev=3)['count'], 1)
            self.assertEqual(self.call('setTier', item=1, tier=None, rev=4), dict(rev=5, tier=None))
            self.open([1, 2, 3], kind=kind)
            self.assertEqual(self.board['hand'], ['1'])
            self.assertEqual(self.call('undo')['hand'], [])
            self.assertEqual(self.store.ordered(kind, 'B'), ['1'])
            self.call('undo')
            self.assertEqual(self.store.ordered(kind, 'A'), ['3', '1', '2'])
            self.assertEqual(self.call('undo')['hand'], ['2'])

    def test_guided_details_insert_and_reorder_without_a_candidate_session(self):
        for kind in ('scenes', 'performers', 'studios'):
            self.kind = kind
            for rev, key in enumerate([1, 2, 3]):
                self.call('setTier', rev=rev, item=key, tier='B')
            place = self.call('placeAt', rev=3, item=4, tier='B', anchor='2')
            self.assertEqual(place, dict(rev=4, tier='B', index=1, count=4))
            self.assertEqual(self.store.ordered(kind, 'B'), ['1', '4', '2', '3'])
            self.assertEqual(self.call('placeAt', rev=4, item=4, tier='B', anchor='2'),
                             dict(rev=4, tier='B'))
            self.assertEqual(self.call('placeAt', rev=4, item=1, tier='B', anchor=None),
                             dict(rev=5, tier='B', index=3, count=4))
            self.assertEqual(self.store.ordered(kind, 'B'), ['4', '2', '3', '1'])
            self.assertIsNone(self.store.one('SELECT 1 FROM sessions WHERE kind=?', kind))
            self.open(range(1, 5), kind=kind)
            self.call('undo')
            self.assertEqual(self.store.ordered(kind, 'B'), ['1', '4', '2', '3'])
            self.call('undo')
            self.assertEqual(self.store.ordered(kind, 'B'), ['1', '2', '3'])

    def test_guided_detail_rejects_stale_or_invalid_destinations_without_losing_the_item(self):
        self.call('setTier', item=1, rev=0, tier='A')
        self.call('setTier', item=2, rev=1, tier='B')
        before = list(self.store.db.iterdump())
        for rev, anchor in [(1, '2'), (2, '1'), (2, '3'), (2, '')]:
            with self.assertRaises(ValueError):
                self.call('placeAt', rev=rev, item=1, tier='B', anchor=anchor)
        with self.assertRaises(ValueError):
            self.call('placeAt', rev=2, item=1, tier='B')
        self.assertEqual(list(self.store.db.iterdump()), before)

    def test_guided_detail_checks_the_selected_list_without_opening_its_board(self):
        self.call('setTier', item=1, rev=0, tier='A')
        saved = self.call('saveView', name='Selection', filters={'q': 'Sea'})['id']
        move = dict(view=saved, signature='{"q":"Sea"}', item=2, tier='A', anchor='1', rev=1)
        self.call('saveView', id=saved, name='Selection', filters={'q': 'Air'})
        with self.assertRaisesRegex(ValueError, 'tier list changed'):
            self.call('placeAt', **move)
        self.assertEqual(self.store.ordered(self.kind, 'A'), ['1'])
        self.call('saveView', id=saved, name='Renamed', filters={'q': 'Sea'})
        self.assertEqual(self.call('placeAt', **move), dict(rev=2, tier='A', index=0, count=2))
        self.assertIsNone(self.store.one('SELECT 1 FROM sessions'))
        self.call('deleteView', id=saved)
        with self.assertRaisesRegex(ValueError, 'tier list changed'):
            self.call('placeAt', **dict(move, rev=2, item=3))
        self.assertEqual(self.store.ordered(self.kind, 'A'), ['2', '1'])

    def test_guided_board_uses_the_original_filter_batch_and_revision(self):
        saved = self.call('saveView', name='Selection', filters={'q': 'Sea'})['id']
        signature = '{"q":"Sea"}'
        start = self.open([1, 2, 3], view=saved, signature=signature)
        move = dict(item=1, tier='A', anchor=None, guided=True, signature=signature)
        with self.assertRaisesRegex(ValueError, 'board changed'):
            self.call('move', **move, generation=start['generation']-1)
        self.call('saveView', name='Selection', id=saved, filters={'q': 'Air'})
        with self.assertRaisesRegex(ValueError, 'tier list changed'):
            self.call('move', **move)
        self.assertEqual(self.store.ordered(self.kind, 'A'), [])
        self.call('saveView', name='Selection', id=saved, filters={'q': 'Sea'})
        result = self.call('move', **move)
        self.assertNotIn('1', result['hand'])
        self.assertIn('1', self.call('undo')['hand'])

    def test_detail_placement_respects_the_current_hand_and_skipped_cards_on_reopen(self):
        ids = range(1, 51)
        self.open(ids)
        current, skipped, keep, *rest = self.board['hand']
        self.call('skip', item=skipped)
        self.call('skip', item=keep)
        before = tuple(self.store.one("SELECT * FROM sessions"))
        place = self.call('setTier', item=current, tier='S')
        self.call('setTier', item=skipped, tier='S', rev=place['rev'])
        self.assertEqual(tuple(self.store.one("SELECT * FROM sessions")), before)
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.call('move', item=current, tier='F')
        reopened = self.open(ids)
        self.assertEqual(reopened['rows']['S'], [current, skipped])
        self.assertEqual(reopened['hand'], rest)
        self.assertEqual(reopened['skipped'], 1)
        self.assertEqual(reopened['remaining'], 25)

    def test_rank_link_cannot_overwrite_a_list_edited_while_matching(self):
        saved = self.call('saveView', name='Films', filters={'q': 'new', 'played': 'yes'})['id']
        self.view = saved
        signature = '{"played":"yes","q":"new"}'
        self.call('open', ids=[2, 3], signature=signature, fromRank=True)
        self.call('move', item='2', tier='A')
        self.call('skip', item='3')
        for deleted in (False, True):
            if deleted:
                self.call('deleteView', id=saved)
            before = list(self.store.db.iterdump())
            result = self.call('open', ids=[1, 2], signature='{"q":"old"}', fromRank=True)
            self.assertEqual(result, {'staleView': True})
            self.assertEqual(list(self.store.db.iterdump()), before)

    def test_editing_inherits_sort_without_touching_saved_hand_and_skips(self):
        ids = list(range(1, 50))
        saved = self.call('saveView', name='Saved', filters={})['id']
        self.open(ids, saved)
        current = dict(ids=ids, order='title', signature='{}')
        self.call('sort', **current)
        original = self.call('skip', item='1')
        self.open(ids, 'draft', signature='old')
        self.call('sort', ids=ids, order='-rating', signature='old')
        edited = self.call('open', ids=ids[1:], orderFrom=saved, order='title', signature='edited')
        self.assertEqual(edited['hand'][0], '2')
        self.assertEqual(edited['order'], 'title')
        self.call('skip', item='2')
        self.view = saved
        restored = self.call('open', **current)
        self.assertEqual(restored['hand'], original['hand'])
        self.assertEqual(restored['skipped'], 1)
        self.assertEqual(self.call('unskip', **current)['hand'][0], '1')

    def test_sizes_and_resume(self):
        for kind,n in [('scenes',11310),('performers',3776),('studios',1600),('scenes',50000)]:
            ids = range(1,n+1)
            view='draft' if n==50000 else 'all'
            board = self.open(ids,view,kind)
            self.assertEqual(len(board['hand']),25)
            self.assertEqual(board['remaining'],n-25)
            self.assertEqual(self.open(ids,view,kind)['hand'],board['hand'])
            next_page = self.call('next',ids=list(ids),signature='{}')
            self.assertFalse(set(board['hand']) & set(next_page['hand']))
            self.assertEqual(next_page['skipped'],25)
            self.assertEqual(next_page['remaining'],n-50)

    def test_upcoming_is_a_peek_and_survives_moves_skips_and_back(self):
        ids = list(range(1, 58))
        for kind in ('scenes', 'performers', 'studios'):
            for view, order in [('all', ''), ('draft', '-rating')]:
                args = dict(ids=ids, signature='{}', order=order)
                board = self.open(ids, view, kind)
                if order:
                    board = self.call('sort', **args)
                self.assertEqual(len(board['upcoming']), 25)
                self.assertFalse(set(board['hand']) & set(board['upcoming']))
                self.assertEqual(board, self.call('open', **args))
                self.call('move', item=board['hand'][0], tier='S')
                self.call('skip', item=board['hand'][1])
                second = self.call('next', **args)
                self.assertEqual(second['hand'], board['upcoming'])
                self.assertEqual(second['skipped'], 24)
                self.assertEqual(len(second['upcoming']), second['remaining'])
                previous = self.call('unskip', **args)
                self.assertEqual(previous['upcoming'], second['hand'])
                self.assertEqual(self.call('next', **args)['hand'], second['hand'])
                last = self.call('next', **args)
                self.assertEqual(last['hand'], second['upcoming'])
                self.assertEqual(last['upcoming'], [])

    def test_upcoming_never_overrides_changed_matches(self):
        ids = list(range(1, 61))
        self.open(ids)
        first = self.call('sort', ids=ids, signature='{}', order='title')
        self.assertEqual(first['upcoming'][0], '26')
        ids.remove(26)
        second = self.call('next', ids=ids, signature='{}', order='title')
        self.assertEqual(second['hand'][0], '27')
        self.assertNotIn('26', second['hand'])

    def test_library_snapshot_is_read_only_scoped_and_excludes_other_view_placements(self):
        first = self.call('library', snapshot=True)['snapshot']
        self.assertNotIn('generation', first)
        self.assertEqual(first['hand'], [])
        self.assertFalse(self.store.one('SELECT 1 FROM sessions'))
        ids = list(range(1, 10001))
        for kind in ('scenes', 'performers', 'studios'):
            self.open(ids, kind=kind)
            opts = dict(ids=ids, signature='{}', order='-rating')
            self.call('sort', **opts)
            self.call('skip', item='1')
            self.open([2], view='draft', kind=kind)
            self.call('move', item='2', tier='A')
            self.assertNotIn('snapshot', self.call('library', snapshot=True))
            self.view = 'all'
            changes = self.store.db.total_changes
            self.assertNotIn('snapshot', self.call('library'))
            snap = self.call('library', snapshot=True)['snapshot']
            self.assertEqual(self.store.db.total_changes, changes)
            self.assertEqual(snap['rows']['A'], ['2'])
            self.assertEqual(snap['order'], '-rating')
            self.assertEqual(snap['hand'], list(map(str, range(3, 26))))
            self.assertNotIn('bag', snap)
            self.board = snap
            move = self.call('move', item='3', tier='S')
            with self.assertRaisesRegex(ValueError, 'another tab'):
                self.call('open', **opts, resume=True, include_rows=False, generation=snap['generation'])
            resumed = self.call('open', **opts, resume=True, include_rows=False)
            self.assertNotIn('rows', resumed)
            self.assertEqual(resumed['rev'], move['rev'])
            self.assertEqual(resumed['skipped'], 1)
            self.assertEqual(resumed['back'], 'single')
            self.assertEqual(resumed['remaining'], 9975)
            full = self.call('open', **opts)
            self.assertEqual(full['rows']['S'], ['3'])
            self.assertEqual(resumed, {k: v for k, v in full.items() if k not in ('tiers', 'rows')})

    def test_sort_redraws_from_full_pool_preserving_ranks_and_skips(self):
        ids = [str(n) for n in range(60, 0, -1)]
        first = self.open(ids)
        ranked, skipped = first['hand'][:2]
        self.call('move', item=ranked, tier='A')
        self.call('skip', item=skipped)
        waiting = [k for k in ids if k not in (ranked, skipped)]
        args = dict(order='-o_counter', ids=ids, signature='{}')
        ordered = self.call('sort', **args)
        self.assertEqual(ordered['hand'], waiting[:25])
        self.assertEqual(ordered['remaining'], len(waiting)-25)
        self.assertEqual(ordered['skipped'], 1)
        self.assertEqual(ordered['rows']['A'], [ranked])
        self.assertEqual(ordered['undo']['item'], ranked)
        self.assertEqual(self.call('library')['orders'], {'all': '-o_counter'})
        self.assertEqual(self.call('library', kind='performers')['orders'], {})
        with self.assertRaisesRegex(ValueError, 'Candidate order changed'):
            self.open(ids)
        with self.assertRaisesRegex(ValueError, 'Invalid candidate order'):
            self.call('sort', order='scenes_count', ids=ids, signature='{}')
        self.assertEqual(self.call('open', **args), ordered)
        second = self.call('next', **args)
        self.assertEqual(second['hand'], waiting[25:50])
        self.assertEqual(second['skipped'], 26)
        self.assertEqual(self.call('open', **args), second)
        ascending = self.call('sort', order='o_counter', ids=ids[::-1], signature='{}')
        self.assertEqual(ascending['hand'], waiting[::-1][:25])
        shuffled = self.call('sort', order='', ids=ids, signature='{}')
        self.assertEqual(shuffled['skipped'], 26)
        self.assertTrue(set(shuffled['hand']).issubset(waiting[25:]))
        self.assertEqual(self.open(ids), shuffled)

    def test_play_time_order_persists_on_scene_and_performer_boards(self):
        ids = ['2', '3', '1']
        for kind in ('scenes', 'performers'):
            self.open(ids, kind=kind)
            for order, expected in [('-play_duration', ids), ('play_duration', ids[::-1])]:
                args = dict(ids=expected, order=order, signature='{}')
                self.assertEqual(self.call('sort', **args)['hand'], expected)
                self.assertEqual(self.call('library')['orders']['all'], order)
                self.assertEqual(self.call('open', **args)['hand'], expected)

    def test_sorted_revisit_respects_order_after_individual_skips(self):
        ids = ['4', '3', '2', '1']
        self.open(ids)
        args = dict(ids=ids, order='-play_count', signature='{}')
        self.call('sort', **args)
        self.call('skip', item=2)
        gen = self.call('skip', item=3)['generation']
        self.assertEqual(self.call('open', **args)['generation'], gen)
        self.assertEqual(self.call('next', **args)['skipped'], len(ids))
        self.assertEqual(self.call('next', **args)['hand'], ids)

    def test_legacy_folder_upgrade_and_nested_move_boundaries(self):
        path = self.path.with_name('old.sqlite3')
        db = sqlite3.connect(path)
        with db:
            db.execute("CREATE TABLE folders(id TEXT PRIMARY KEY, kind TEXT, name TEXT)")
            db.execute("INSERT INTO folders VALUES('old','scenes','Legacy')")
            db.execute("PRAGMA user_version=1")
        db.close()
        store = tiers.Store(path)
        self.addCleanup(store.db.close)

        def call(op, kind='scenes', **args):
            return store.request(dict(op=op, kind=kind, **args))

        self.assertIsNone(call('library')['folders'][0]['parent'])
        parent = call('saveFolder', name='Collection', folder='old')['id']
        child = call('saveFolder', name='Nested', folder=parent)['id']
        other = call('saveFolder', kind='performers', name='Other')['id']
        a = call('saveView', name='A', filters={}, folder=parent)['id']
        b = call('saveView', name='B', filters={}, folder=child)['id']
        c = call('saveView', kind='performers', name='C', filters={}, folder=other)['id']
        with self.assertRaisesRegex(ValueError, 'inside itself'):
            call('moveItems', folders=['old'], folder=child)
        with self.assertRaisesRegex(ValueError, 'Unknown folder'):
            call('moveItems', folders=[parent], folder=other)
        with self.assertRaisesRegex(ValueError, 'Unknown tier list'):
            call('moveItems', folders=[child], views=[a, c])
        before = call('library')
        self.assertEqual([x['folder'] for x in before['views']], [parent, child, other])
        self.assertEqual(next(x for x in before['folders'] if x['id']==child)['parent'], parent)
        promoted = call('deleteFolder', id=parent)
        self.assertEqual([x['folder'] for x in promoted['views']], ['old', child, other])
        self.assertEqual(next(x for x in promoted['folders'] if x['id']==child)['parent'], 'old')
        moved = call('moveItems', folders=[child], views=[a], folder='')
        self.assertIsNone(next(x for x in moved['folders'] if x['id']==child)['parent'])
        self.assertEqual({x['id']:x['folder'] for x in moved['views']}, {a:None, b:child, c:other})

    def test_folder_move_and_inline_rename_keep_filters_and_ordered_batch(self):
        ids = list(range(1, 41))
        self.open(ids, view='draft', kind='performers')
        args = dict(ids=ids, signature='{"q":"Alex"}', order='-scenes_count')
        ordered = self.call('sort', **args)
        self.view = self.call('saveView', name='Test', filters={'q': 'Alex'}, fromView='draft',
                              signature=args['signature'])['id']
        folder = self.call('saveFolder', name='Folder')['id']
        wrong = self.call('saveFolder', kind='scenes', name='Other')['id']
        self.assertEqual(self.call('open', **args)['hand'], ordered['hand'])
        self.call('skip', item=1)
        before = self.call('open', **args)
        self.call('moveView', id=self.view, folder=folder)
        result = self.call('renameView', id=self.view, name='  Renamed  ')
        self.assertEqual(result['views'], [dict(id=self.view, name='Renamed', kind='performers',
                                                filters={'q': 'Alex'}, folder=folder)])
        self.assertEqual(result['orders'][self.view], args['order'])
        with self.assertRaisesRegex(ValueError, 'Unknown folder'):
            self.call('moveView', id=self.view, folder=wrong)
        with self.assertRaisesRegex(ValueError, 'Use a name'):
            self.call('renameView', id=self.view, name=' ')
        root = self.call('moveView', id=self.view, folder=None)
        self.assertIsNone(root['views'][0]['folder'])
        self.store.db.close()
        self.store = tiers.Store(self.path)
        self.assertEqual(self.call('open', **args), before)
        self.assertNotIn(self.view, self.call('deleteView', id=self.view)['orders'])

    def test_undo_skip_and_previous_batch_survive_restart(self):
        ids = list(range(1, 81))
        args = dict(ids=ids, signature='{}')
        first = self.open(ids)['hand']
        self.call('move', item=first[0], tier='S')
        self.assertEqual(self.call('skip', item=first[5])['back'], 'single')
        self.assertEqual(self.call('unskip', **args)['hand'], first[1:])
        self.call('skip', item=first[5])
        second = self.call('next', **args)
        third = self.call('next', **args)
        self.assertEqual(third['back'], 'batch')
        self.store.db.close()
        self.store = tiers.Store(self.path)
        self.assertEqual(self.open(ids)['hand'], third['hand'])
        self.assertEqual(self.call('unskip', **args)['hand'], second['hand'])
        back = self.call('unskip', **args)
        self.assertEqual(back['back'], 'single')
        self.assertEqual(back['hand'], first[1:5]+first[6:])
        restored = self.call('unskip', **args)
        self.assertEqual(restored['hand'], first[1:])
        self.assertEqual(restored['skipped'], 0)
        self.assertEqual(restored['rows']['S'], first[:1])
        self.assertEqual(self.call('next', **args)['hand'], second['hand'])
        self.assertEqual(self.call('next', **args)['hand'], third['hand'])

    def test_unskip_rechecks_matches_generation_and_global_placements(self):
        ids = [str(n) for n in range(1, 60)]
        args = dict(ids=ids, signature='{}', order='title')
        self.open(ids)
        self.call('sort', **args)
        self.call('skip', item='5')
        second = self.call('next', **args)
        other = self.call('saveView', name='Other', filters={})['id']
        self.open(['1'], view=other)
        self.call('move', item='1', tier='A')
        self.view = 'all'
        self.call('open', **args)
        with self.assertRaisesRegex(ValueError, 'another tab'):
            self.call('unskip', generation=second['generation']-1, **args)
        args['ids'] = ids[2:]
        first = self.call('unskip', **args)
        self.assertEqual(first['hand'], ids[2:4]+ids[5:25])
        self.assertEqual(first['skipped'], 1)
        self.assertEqual(self.call('unskip', **args)['hand'], ids[2:25])
        self.assertEqual(self.call('next', **args)['hand'], ids[25:50])

    def test_unskip_on_legacy_sessions_copy_and_filter_change(self):
        ids = list(range(1, 40))
        first = self.open(ids, 'draft')['hand']
        args = dict(ids=ids, signature='{}')
        self.call('next', **args)
        self.store.db.execute('DELETE FROM skip_history')
        self.store.db.commit()
        legacy = self.call('open', **args)
        self.assertEqual(legacy['back'], 'batch')
        copy = self.call('saveView', name='Copy', filters={}, fromView='draft', signature='{}')['id']
        self.open(ids, view=copy)
        self.assertEqual(self.call('unskip', **args)['hand'], first)
        self.assertEqual(self.open(ids, 'draft')['skipped'], 25)
        self.assertIsNone(self.open(ids, 'draft', signature='new')['back'])

    def test_skip_and_new_matches(self):
        ids = list(range(1,28))
        b = self.open(ids)
        first = b['hand'][0]
        self.call('skip',item=first)
        b = self.call('next',ids=ids+[28],signature='{}')
        self.assertIn('28', b['hand'])
        self.assertEqual(len(b['hand']),3)
        self.assertEqual(b['skipped'],25)
        b = self.call('next',ids=ids+[28],signature='{}')
        self.assertEqual(b['hand'],[])
        self.assertEqual(b['skipped'],28)
        b = self.call('next',ids=ids+[28],signature='{}')
        self.assertEqual(b['hand'][0],first)
        self.assertEqual(b['remaining'],3)

    def test_global_order_and_undo(self):
        ids = [1,2,3,4,5]
        self.open(ids)
        for k in (1,2,3):
            self.call('move',item=k,tier='A')
        view = self.call('saveView',name='Studio',filters={})['id']
        b = self.open([3,4],view=view)
        self.assertEqual(b['hand'],['4'])
        self.call('move',item=4,tier='A',anchor='3')
        self.assertEqual(self.open(ids)['rows']['A'],['1','2','4','3'])
        self.call('move',item=4,tier='S')
        self.call('move',item=4,tier=None)
        self.assertIn('4',self.board['hand'])
        self.call('undo')
        self.call('undo')
        self.assertEqual(self.open(ids)['rows']['A'],['1','2','4','3'])
        self.assertNotIn('4',self.board['hand'])
        self.assertEqual(self.open(ids,kind='performers')['rows']['A'],[])

    def test_repeated_same_gap(self):
        ids = list(range(1,103))
        self.open(ids)
        self.call('move',item=self.board['hand'][0],tier='B')
        last = self.store.ordered('scenes','B')[0]
        ordered=[last]
        while self.board['hand']:
            key=self.board['hand'][0]
            self.call('move',item=key,tier='B',anchor=last)
            ordered.insert(-1,key)
            if not self.board['hand']:
                self.call('next',ids=ids,signature='{}')
        self.assertEqual(self.store.ordered('scenes','B'),ordered)

    def test_stale_and_rollback(self):
        b = self.open([1,2,3])
        self.call('move',item=1,tier='A')
        with self.assertRaisesRegex(ValueError,'another tab'):
            self.call('move',item=2,tier='A',rev=b['rev'])
        with self.assertRaisesRegex(ValueError,'placement'):
            self.call('move',item=1,tier='B',anchor='999')
        self.assertEqual(self.open([1,2,3])['rows']['A'],['1'])
        self.assertEqual(self.board['rev'],1)
        self.call('skip',item=2)
        with self.assertRaisesRegex(ValueError,'another tab'):
            self.call('move',item=3,tier='S',generation=b['generation'])

    def test_restart_and_view_save_preserves_current_batch(self):
        ids=range(1,80)
        b=self.open(ids,'draft')
        self.call('move',item=b['hand'][0],tier='F')
        batch=self.board['hand']
        folder=self.call('saveFolder',name='Collection')['id']
        view=self.call('saveView',name='Saved',folder=folder,filters={},fromView='draft',signature='{}')['id']
        self.store.db.close()
        self.store=tiers.Store(self.path)
        self.assertEqual(self.open(ids,view)['hand'],batch)
        self.assertEqual(self.call('deleteFolder',id=folder)['views'][0]['folder'],None)
        self.call('deleteView',id=view)
        self.assertEqual(self.open(ids)['rows']['F'],[b['hand'][0]])

    def test_compact_draws_keep_global_rows_and_check_revision(self):
        ids = list(range(1,65))
        first = self.open(ids)
        placed = first['hand'][0]
        self.call('move', item=placed, tier='S')
        args = dict(ids=ids, signature='{}', include_rows=False)
        with self.assertRaisesRegex(ValueError, 'another tab'):
            self.call('next', rev=first['rev'], **args)
        for op in ['next','unskip','sort']:
            result = self.call(op, **args)
            self.assertNotIn('rows', result)
            self.assertNotIn('tiers', result)
            self.assertNotIn(placed, result['hand'])
            loaded = self.open(ids)
            self.assertEqual(loaded['rows']['S'], [placed])
            self.assertEqual(loaded['hand'], result['hand'])
            self.assertEqual(loaded['remaining'], result['remaining'])

    def test_custom_tiers(self):
        b=self.open([1,2])
        self.call('move',item=1,tier='S')
        plus=dict(id='plus',name='S+',color='#ffeedd',low=95)
        double=dict(id='double',name='S++',color='#ffeedd',low=98)
        ranks=[double,plus]+b['tiers']
        self.assertEqual(self.call('configure',tiers=ranks)['rows']['S'],['1'])
        with self.assertRaisesRegex(ValueError,'destination'):
            self.call('configure',tiers=ranks[:2]+ranks[3:])
        after=self.call('configure',tiers=ranks[:2]+ranks[3:],destinations={'S':'plus'})
        self.assertEqual(after['rows']['plus'],['1'])
        self.assertIsNone(after['undo'])
        with self.assertRaises(ValueError):
            self.call('configure',tiers=[plus,*ranks])

    def test_empty_and_newly_available(self):
        self.assertEqual(self.open([])['hand'],[])
        self.assertEqual(self.open(['3','3'])['hand'],['3'])
        self.call('move',item=3,tier='B')
        self.assertEqual(self.open([3,5])['hand'],['5'])
        self.assertEqual(self.open([3,5,7])['hand'],['5'])
        self.assertEqual(self.board['remaining'],1)
