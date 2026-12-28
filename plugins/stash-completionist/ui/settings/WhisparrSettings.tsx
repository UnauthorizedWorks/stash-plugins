import { createElement } from '@shared/stash';
import { type CollectionJob, jobFinished } from '../activity/jobs';
import { date } from '../activity/time';
import { icon } from '../icons';
import { useWhisparr } from './useWhisparr';

type Props = {
  visible: boolean;
  quiesced: boolean;
  synced: boolean;
  refresh: () => Promise<unknown>;
  job?: CollectionJob;
  showActivity: () => void;
};

export function WhisparrSettings({ visible, refresh, quiesced, synced, job, showActivity }: Props) {
  const active = !!job && !jobFinished(job);
  const { saved, draft, key, choices, pending, message, error, sameUrl, dirty, ready, edit, run } =
    useWhisparr(refresh, active, visible);
  const locked = !!pending || quiesced;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked || !ready) return;
    if (!choices) return run('test');
    if (dirty && (!active || confirm('Save changes and cancel the pending Whisparr sync?'))) run('save');
  }

  if (!saved) return error ? <p role="alert">{error}</p> : <p role="status">Loading settings…</p>;
  const destination = choices || saved.options;
  const syncLocked = locked || !choices;
  return (
    <form autoComplete="off" aria-label="Whisparr settings" onSubmit={submit}>
      <section className="sc-settings-group" aria-labelledby="sc-whisparr-connection">
        <div>
          <h2 id="sc-whisparr-connection">Connection</h2>
          <p>Whisparr Eros v3</p>
        </div>
        <fieldset className="sc-setting-fields" disabled={locked}>
          <div className="sc-setting-pair">
            <label>
              Server URL
              <input
                type="url"
                required
                spellCheck={false}
                placeholder="http://whisparr:6969"
                value={draft.url}
                onChange={(e) => edit({ url: e.target.value })}
              />
            </label>
            <label>
              API key
              <input
                type="password"
                autoComplete="new-password"
                value={key}
                required={!sameUrl}
                placeholder={sameUrl ? 'Saved ••••••••' : ''}
                onChange={(e) => edit({ api_key: e.target.value })}
              />
            </label>
          </div>
          <div className="sc-settings-actions">
            <button type="button" className="btn btn-secondary" disabled={!ready} onClick={() => run('test')}>
              {pending === 'test' ? 'Testing…' : 'Test connection'}
            </button>
            {saved.config && (
              <button
                type="button"
                className="sc-settings-link sc-disconnect"
                onClick={() => {
                  if (
                    confirm(
                      'Disconnect Whisparr, forget the API key and cancel pending syncs? Scenes in Whisparr will stay there.',
                    )
                  )
                    run('disconnect');
                }}
              >
                Disconnect
              </button>
            )}
          </div>
          {error && <div role="alert">{error}</div>}
          {message && <div role="status">{message}</div>}
        </fieldset>
      </section>
      {destination && (
        <section className="sc-settings-group" aria-labelledby="sc-whisparr-destination">
          <div>
            <h2 id="sc-whisparr-destination">Destination</h2>
            <p>Applies to new scenes only.</p>
          </div>
          <fieldset className="sc-setting-fields" disabled={locked || !choices}>
            <div className="sc-setting-pair">
              <label>
                Root folder
                <select value={draft.root} onChange={(e) => edit({ root: e.target.value })}>
                  {destination.roots.map((root) => (
                    <option key={root} value={root}>
                      {root}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Quality profile
                <select value={draft.profile} onChange={(e) => edit({ profile: Number(e.target.value) })}>
                  {destination.profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>
        </section>
      )}
      {destination && (
        <section className="sc-settings-group" aria-labelledby="sc-whisparr-sync">
          <div>
            <h2 id="sc-whisparr-sync">Wishlist sync</h2>
            <p>
              Whisparr monitors new StashDB scenes. Removing a scene from your wishlist leaves it in Whisparr.
            </p>
          </div>
          <div className="sc-setting-fields">
            {!synced && (
              <p role="status">
                Sync your Stash library first. Your wishlist stays here until you choose to send it.
              </p>
            )}
            <label className="sc-setting-check">
              <input
                type="checkbox"
                disabled={syncLocked || (!synced && !draft.auto)}
                checked={draft.auto}
                onChange={(e) => edit({ auto: e.target.checked })}
              />
              Automatically sync new wishlist additions
            </label>
            <label className="sc-setting-check">
              <input
                type="checkbox"
                disabled={syncLocked}
                checked={draft.search}
                onChange={(e) => edit({ search: e.target.checked })}
              />
              Search for releases when adding scenes
            </label>
            <div className="sc-settings-actions">
              {dirty && choices && (
                <button type="submit" className="btn btn-primary" disabled={locked}>
                  {pending === 'save' ? 'Saving…' : 'Save settings'}
                </button>
              )}
              {saved.config && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={syncLocked || !synced || dirty || active || !saved.eligible}
                  onClick={() => run('sync')}
                >
                  {icon('sync')} {active || pending === 'sync' ? 'Sync pending' : 'Sync wishlist'}
                </button>
              )}
              <small>
                {saved.eligible.toLocaleString()} eligible {saved.eligible === 1 ? 'scene' : 'scenes'}
              </small>
            </div>
            {job && (
              <div className="sc-settings-actions">
                <button type="button" className="sc-settings-link" onClick={showActivity}>
                  Library activity
                </button>
                <small>
                  {active
                    ? job.activity
                    : (job.status === 'cancelled' ? 'Cancelled ' : 'Completed ') + date(job.touched)}
                </small>
                {job.summary && <small>{job.summary}</small>}
                {job.error && <div role="alert">{job.error}</div>}
              </div>
            )}
          </div>
        </section>
      )}
    </form>
  );
}
