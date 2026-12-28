import { createElement, useEffect, useState } from '@shared/stash';
import { rpc } from '../api';
import type { Collection } from '../useCollection';

type Snapshot = { id: string; created: number; bytes: number };
export function DataSettings({ collection }: { collection: Collection }) {
  const [backups, list] = useState<Snapshot[]>([]);
  const [pending, setPending] = useState(true);
  const [status, notify] = useState('');
  const [error, fail] = useState('');
  const [count, setCount] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([rpc('backups', {}, controller.signal), rpc('cleanup_preview', {}, controller.signal)])
      .then(([rows, preview]) => {
        if (!controller.signal.aborted) {
          list(rows);
          setCount(preview.scenes);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, []);
  const locked = pending || collection.busy || collection.state.quiesced;
  const stamp = (row: Snapshot) => new Date(row.created * 1000).toLocaleString();
  async function run(action: string, row?: Snapshot) {
    if (locked) return;
    if (
      row &&
      !confirm(
        `Restore the backup from ${stamp(row)}? Your current collection will be backed up first. Pending jobs will be cancelled and you’ll need to sync with Stash again. This leaves Stash itself unchanged.`,
      )
    )
      return;
    if (
      action === 'cleanup' &&
      !confirm(
        `Remove ${count} unreviewed scenes outside your trackers and clear cached Explore pages? Wishlisted and ignored scenes stay saved.`,
      )
    )
      return;
    setPending(true);
    fail('');
    notify('');
    try {
      const data = await rpc(
        action,
        row ? { id: row.id, confirmed: true } : action === 'cleanup' ? { confirmed: true } : {},
      );
      if (action === 'restore') {
        window.location.replace(window.location.pathname);
        return;
      }
      if (action === 'backup') {
        list(await rpc('backups'));
        notify('Backup saved on the Stash server.');
      } else if (action === 'cleanup') {
        setCount((await rpc('cleanup_preview')).scenes);
        notify(`Removed ${data.removed} unreviewed scenes.`);
      } else {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        );
        const link = document.createElement('a');
        link.href = url;
        link.download = 'completionist-diagnostics.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (e: any) {
      fail(e.message);
    } finally {
      setPending(false);
    }
  }
  return (
    <div aria-busy={pending}>
      {error && (
        <p role="alert" className="alert alert-danger">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="alert alert-info">
          {status}
        </p>
      )}
      <section className="sc-settings-group">
        <div>
          <h2>Backups</h2>
          <p>
            Saved in the plugin’s data/backups folder on this server. Includes the database and thumbnails.
            Whisparr credentials stay separate.
          </p>
        </div>
        <div className="sc-setting-fields">
          <div className="sc-settings-actions">
            <button className="btn btn-primary" disabled={locked} onClick={() => run('backup')}>
              Back up now
            </button>
          </div>
          {backups.map((row) => (
            <div key={row.id} className="sc-settings-actions">
              <span>
                {stamp(row)} · {(row.bytes / 1048576).toFixed(1)} MB database
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={locked}
                onClick={() => run('restore', row)}
              >
                Restore…
              </button>
            </div>
          ))}
          <small>Copy backups elsewhere before resetting or removing the plugin.</small>
        </div>
      </section>
      <section className="sc-settings-group">
        <div>
          <h2>Clean up</h2>
          <p>Keep all trackers, saved views, wishlisted and ignored scenes.</p>
        </div>
        <div className="sc-settings-actions">
          <button disabled={locked || !count} className="btn btn-secondary" onClick={() => run('cleanup')}>
            Clear {count.toLocaleString()} untracked, unreviewed scenes…
          </button>
        </div>
      </section>
      <section className="sc-settings-group">
        <div>
          <h2>Diagnostics</h2>
          <p>
            Includes software versions, counts and refresh status. Excludes names, links, paths, errors and
            credentials.
          </p>
        </div>
        <div className="sc-settings-actions">
          <button className="btn btn-secondary" disabled={locked} onClick={() => run('diagnostics')}>
            Download diagnostics
          </button>
        </div>
      </section>
    </div>
  );
}
