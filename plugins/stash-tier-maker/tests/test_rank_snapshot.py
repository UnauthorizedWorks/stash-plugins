import importlib.util
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('rank_snapshot', Path(__file__).resolve().parents[1]/'backend/rank_snapshot.py')
ranks = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ranks)


class SnapshotTest(unittest.TestCase):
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
