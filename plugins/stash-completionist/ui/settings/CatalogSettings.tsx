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
      <section className="sc-settings-group" aria-labelledby="sc-catalog-pacing">
        <div>
          <h2 id="sc-catalog-pacing">StashBox requests</h2>
          <p>
            Each source allows up to 20 requests per minute. A longer interval or a lower source limit slows
            all requests.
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
