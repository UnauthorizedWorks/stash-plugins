import importlib.util
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


def module(name):
    source = Path(__file__).resolve().parents[1] / 'backend' / (name + '.py')
    spec = importlib.util.spec_from_file_location(name, source)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


tiers = module('main')


class AppearanceTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'tier-maker.sqlite3'
        self.enterContext(patch.dict(sys.modules, appearance=module('appearance'), rank_snapshot=module('rank_snapshot')))
        self.store = tiers.Store(self.path)
        self.addCleanup(lambda: self.store.db.close())
        self.enterContext(patch.object(tiers, '_instance', self.store))

    def call(self, op, **args):
        return tiers.run(dict(args=dict(op=op, **args)))

    def save(self, data, **args):
        return self.call('saveCardAppearance', **{**data, **args})

    def test_existing_database_upgrade_and_old_card_clients(self):
        self.call('setTier', kind='scenes', item=7, tier='A', rev=0)
        before = self.call('cardTiers', kind='scenes', ids=[7])
        self.store.db.executescript('DROP TABLE card_labels; DROP TABLE card_appearance;')
        self.store.db.close()
        self.store = tiers.Store(self.path)
        tiers._instance = self.store
        self.assertEqual(self.store.one('PRAGMA user_version')[0], 1)
        data = self.call('cardAppearance')
        self.assertEqual(data['defaults'], {})
        self.assertEqual(data['overrides'], {})
        data['labels']['scenes']['A'] = 'Top'
        self.save(data, defaults={'style': 'flag'})
        self.assertEqual(before, self.call('cardTiers', kind='scenes', ids=[7]))
        self.assertEqual(self.call('cardTiers', kind='scenes', ids=[7], appearance=True)['tiers'][0]['short'], 'Top')
        self.assertEqual(self.call('revision', kind='scenes')['rev'], 1)
        destination = self.path.with_name('backup.sqlite3')
        copy = sqlite3.connect(destination)
        self.store.db.backup(copy)
        copy.close()
        restored = tiers.Store(destination)
        self.addCleanup(restored.db.close)
        self.assertEqual(restored.request(dict(op='cardAppearance')), self.call('cardAppearance'))

    def test_sparse_overrides_labels_and_independent_undo(self):
        for kind in tiers.SORTS:
            self.call('setTier', kind=kind, item=1, tier='S', rev=0)
        data = self.call('cardAppearance')
        data['labels']['scenes']['S'] = ' Epic '
        board = tuple(self.store.one("SELECT * FROM boards WHERE kind='scenes'"))
        self.save(data, defaults={'style': 'stacked', 'rating': True},
                  overrides={'scenes': {'position': 'br'}, 'studios': {'rating': False}})
        with self.assertRaisesRegex(ValueError, 'changed elsewhere'):
            self.save(data)
        updated = self.call('cardAppearance')
        self.save(updated, defaults={'style': 'split', 'rating': True})
        for kind in tiers.SORTS:
            group = self.call('cardTiers', kind=kind, appearance=True, ids=[1])
            self.assertEqual(group['appearance']['style'], 'split')
            self.assertEqual(group['appearance']['rating'], kind != 'studios')
            self.assertEqual(group['appearance'].get('position'), 'br' if kind == 'scenes' else None)
            self.assertEqual(group['tiers'][0].get('short'), 'Epic' if kind == 'scenes' else None)
            self.assertNotIn('prefix', group)
        self.assertEqual(tuple(self.store.one("SELECT * FROM boards WHERE kind='scenes'")), board)
        session = self.call('open', kind='scenes', ids=[1], signature='{}')
        self.call('undo', kind='scenes', rev=1, generation=session['generation'])
        self.assertEqual(self.call('cardTiers', kind='scenes', ids=[1]), {'tiers': []})

    def test_renamed_and_reordered_tiers_keep_labels_but_deleted_tiers_do_not(self):
        data = self.call('cardAppearance')
        data['labels']['studios']['S'] = 'Top'
        self.save(data)
        rows = data['boards']['studios']
        rows[0], rows[1] = dict(rows[1], low=90), dict(rows[0], low=80, name='New name')
        session = self.call('open', kind='studios', ids=[], signature='{}')
        self.call('configure', kind='studios', tiers=rows, rev=0, generation=session['generation'])
        self.assertEqual(self.call('cardAppearance')['labels']['studios'], {'S': 'Top'})
        self.call('configure', kind='studios', tiers=rows[:1]+rows[2:], rev=1, generation=session['generation'])
        self.assertEqual(self.call('cardAppearance')['labels']['studios'], {})

    def test_reject_invalid_settings_without_partial_writes(self):
        data = self.call('cardAppearance')
        for invalid in ({'style':'unknown'}, {'position':'left'}, {'angle':None}, {'opacity':-4},
                        {'size': True}, {'rank':1}, {'other':'data'}, {'tilt':21}):
            with self.assertRaises(ValueError):
                self.save(data, overrides={'performers': invalid})
        with self.assertRaises(ValueError):
            self.save(data, labels={**data['labels'], 'scenes':{'missing':'A'}})
        self.assertEqual(data, self.call('cardAppearance'))

    def test_shared_rank_prefix_and_bounded_preview_are_read_only(self):
        for i in range(1, 21):
            self.call('setTier', kind='performers', item=i, tier='S' if i < 10 else 'A', rev=i-1)
        self.save(self.call('cardAppearance'), defaults={'rank':True})
        before = list(self.store.db.iterdump())
        sample = self.call('cardSamples', kind='performers')
        self.assertEqual(len(sample['items']), 16)
        self.assertEqual(sample['items'][9], dict(id='10', tier='A'))
        args = dict(kind='performers', ids=[12, 3, 10], appearance=True)
        self.assertEqual(self.call('cardTiers', **args)['prefix'], [str(i) for i in range(1,13)])
        with patch.object(sys.modules['rank_snapshot'], 'verified_context',
                          return_value={'ids':['3','7','10','12'], 'facts':{}}) as verify:
            result = self.call('cardTiers', **args)
            verify.assert_called_once()
            self.assertEqual(result['ranks'], {'3':1,'10':3,'12':4})
            self.assertNotIn('prefix', result)
        self.assertEqual(list(self.store.db.iterdump()), before)

    def test_settings_define_tiers_without_a_board_session_and_preserve_label_only_undo(self):
        self.call('setTier', kind='scenes', item=7, tier='S', rev=0)
        data = self.call('tierSettings')
        self.assertEqual(data['counts']['scenes'], {'S': 1})
        original = tuple(self.store.one("SELECT * FROM boards WHERE kind='scenes'"))
        data['labels']['scenes']['S'] = 'Top'
        saved = self.call('saveTierSettings', **data, changes={})
        self.assertEqual(tuple(self.store.one("SELECT * FROM boards WHERE kind='scenes'")), original)
        self.assertEqual(saved['labels']['scenes']['S'], 'Top')
        rows = saved['boards']['scenes'][1:]
        change = dict(rev=saved['revisions']['scenes'], tiers=rows)
        del saved['labels']['scenes']['S']
        with self.assertRaisesRegex(ValueError, 'destination'):
            self.call('saveTierSettings', **saved, changes={'scenes': change})
        self.assertEqual(self.store.ordered('scenes', 'S'), ['7'])
        saved['labels']['scenes']['A'] = 'Ace'
        change['destinations'] = {'S': 'A'}
        result = self.call('saveTierSettings', **saved, changes={'scenes': change})
        self.assertEqual(result['counts']['scenes'], {'A': 1})
        self.assertEqual(result['labels']['scenes'], {'A': 'Ace'})
        self.assertEqual(result['revisions']['scenes'], 2)
        self.assertEqual(result['boards']['scenes'], rows)
        self.assertIsNone(self.store.one("SELECT * FROM sessions"))

    def test_settings_roll_back_all_edits_if_a_board_changed(self):
        saved = self.call('tierSettings')
        self.call('setTier', kind='studios', item=4, tier='A', rev=0)
        before = list(self.store.db.iterdump())
        saved['defaults']['style'] = 'split'
        updates = {kind: dict(rev=0, tiers=[dict(id='new', name='New', color='#112233', low=1)])
                   for kind in ('scenes', 'studios')}
        with self.assertRaisesRegex(ValueError, 'board changed'):
            self.call('saveTierSettings', **saved, changes=updates)
        self.assertEqual(list(self.store.db.iterdump()), before)
