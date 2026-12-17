import importlib.util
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

    def test_sizes_and_resume(self):
        for kind,n in [('scenes',11310),('performers',3776),('scenes',50000)]:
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

    def test_play_time_order_persists_on_both_boards(self):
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
