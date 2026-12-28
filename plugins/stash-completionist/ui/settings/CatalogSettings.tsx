import { createElement, useState } from '@shared/stash';
import { rpc } from '../api';
import type { Collection } from '../useCollection';

export function CatalogSettings({ collection }: { collection: Collection }) {
  const { state, setState } = collection;
  const [value, setValue] = useState(String(state.request_interval ?? 1));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const interval = Number(value);
  const disabled =
    pending || state.quiesced || interval < 1 || interval > 60 || interval === state.request_interval;
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (disabled) return;
    setPending(true);
    setError('');
    try {
      await rpc('settings', { request_interval: interval });
      setState((s: any) => ({ ...s, request_interval: interval }));
      setSaved(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} aria-label="Catalog settings">
      <section className="sc-settings-group">
        <div>
          <h2>Check trackers</h2>
          <p>
            Look for new or edited scenes since the last successful check. Rankings update when you use them.
          </p>
        </div>
        <div className="sc-setting-fields">
          <label>
            Automatic checks
            <select
              className="form-control"
              disabled={collection.busy || state.quiesced}
              value={state.refresh_hours ?? 6}
              onChange={(e) => {
                const refresh_hours = Number(e.target.value);
                collection.act(() => rpc('settings', { refresh_hours }));
              }}
            >
              {[0, 1, 3, 6, 12, 24].map((h) => (
                <option key={h} value={h}>
                  {h === 0 ? 'Off' : h === 1 ? 'Hourly' : 'Every ' + h + ' hours'}
                </option>
              ))}
            </select>
          </label>
          {state.refresh_hours > 0 && (
            <small>
              {state.refresh_mode === 'visits'
                ? 'Checks run during visits only. Background access to Stash is unavailable.'
                : 'Checks run with the browser closed. Open Stash once after a server restart to resume them.'}
            </small>
          )}
        </div>
      </section>
      <section className="sc-settings-group" aria-labelledby="sc-catalog-pacing">
        <div>
          <h2 id="sc-catalog-pacing">StashBox requests</h2>
          <p>
            Completionist limits each source to 20 requests per minute. A longer interval or a lower source
            limit slows all requests.
          </p>
        </div>
        <div className="sc-setting-fields">
          <label>
            Request interval (seconds)
            <input
              type="number"
              min={1}
              max={60}
              step="any"
              required
              value={value}
              disabled={pending || state.quiesced}
              onChange={(event) => {
                setValue(event.target.value);
                setError('');
                setSaved(false);
              }}
            />
          </label>
          <div className="sc-settings-actions">
            <button type="submit" className="btn btn-primary" disabled={disabled}>
              {pending ? 'Saving…' : 'Save settings'}
            </button>
            {saved && <span role="status">Settings saved.</span>}
            {error && <span role="alert">{error}</span>}
          </div>
        </div>
      </section>
    </form>
  );
}
