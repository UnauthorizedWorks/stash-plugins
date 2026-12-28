import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
from main import dispatch
from clients import USER_AGENT
from store import Store
from test_completionist import FakeStash, SOURCE, URL, scene


class MaintenanceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Store(tmp.name)
        self.addCleanup(self.store.db.close)
        self.db = self.store.db
        with self.db:
            self.db.execute('INSERT INTO sources VALUES (?,?,?,NULL)', (SOURCE, URL, 'Private source'))
            self.db.execute("""INSERT INTO trackers(id,source,kind,remote_id,local_id,name)
                VALUES ('t',?,'performer','p1','1','Private tracker')""", (SOURCE,))
            self.store.ingest(self.store.tracker('t'), 'seed', [scene('a'), scene('b')])
            self.db.execute("UPDATE scenes SET preference='wishlisted' WHERE id='a'")
            self.store.set_meta('library_synced', 1)
        self.call('save_view', tracker='t', name='Private view')

    def call(self, operation, **args):
        return dispatch(self.store, FakeStash(), dict(op=operation, **args))

    def test_roundtrip_retains_reviews_and_creates_an_undo_point(self):
        data = self.store.data
        (data / 'whisparr.json').write_text('private')
        (data / 'thumbnails' / 'demo').write_bytes(b'art')
        ident = self.call('backup')['id']
        self.assertFalse((data / 'backups' / ident / 'whisparr.json').exists())
        self.call('remove_tracker', id='t', confirmed=True)
        self.call('cleanup', confirmed=True)
        (data / 'thumbnails' / 'demo').unlink()
        with self.db:
            self.store.set_meta('pause:' + SOURCE, 123)
        saved = self.call('restore', id=ident, confirmed=True)['safety_backup']
        self.assertNotEqual(saved, ident)
        self.assertEqual(len(self.call('backups')), 2)
        self.assertEqual(self.call('dashboard')['views'][0]['name'], 'Private view')
        self.assertEqual(self.store.list_scenes('@wishlist')['total'], 1)
        self.assertIsNone(self.store.meta('library_synced'))
        self.assertEqual(self.store.meta('pause:' + SOURCE), 123)
        self.assertEqual((data / 'thumbnails' / 'demo').read_bytes(), b'art')
        self.assertEqual((data / 'whisparr.json').read_text(), 'private')
        self.call('restore', id=saved, confirmed=True)
        self.assertEqual(self.call('dashboard')['trackers'], [])

    def test_diagnostics_and_requests_report_manifest_version(self):
        manifest = Path(__file__).resolve().parents[1] / 'stash-completionist.yml'
        version = next(line.split()[1] for line in manifest.read_text().splitlines() if line.startswith('version:'))
        self.assertEqual(self.call('diagnostics')['version'], version)
        self.assertEqual(USER_AGENT, 'stash-completionist/' + version)

    def test_restore_guard_and_diagnostics(self):
        ident = self.call('backup')['id']
        with self.assertRaises(ValueError):
            self.call('restore', id=ident)
        with self.assertRaises(ValueError):
            self.call('restore', id='../data', confirmed=True)
        self.store.new_job('sync')
        for action in ('backup', 'restore'):
            with self.assertRaisesRegex(ValueError, 'Pause'):
                self.call(action, id=ident, confirmed=True)
        report = json.dumps(self.call('diagnostics'))
        for value in (URL, SOURCE, 'Private', str(self.store.root)):
            self.assertNotIn(value, report)
        self.assertEqual(self.call('dashboard')['trackers'][0]['id'], 't')
