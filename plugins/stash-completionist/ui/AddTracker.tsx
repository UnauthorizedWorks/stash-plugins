import { rpc } from './api';
import { Modal } from './Modal';
import { createElement, useEffect, useState } from '@shared/stash';

export function AddTracker({ close, added, act }: any) {
  const [sources, setSources] = useState(null as any);
  const [kind, setKind] = useState('performer'),
    [source, setSource] = useState(''),
    [search, setSearch] = useState(''),
    [results, setResults] = useState([]),
    [descendants, setDescendants] = useState(true),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    rpc('sources', {}, controller.signal)
      .then((boxes) => {
        if (controller.signal.aborted) return;
        setSource(boxes[0]?.id || '');
        setSources(boxes);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    let alive = true;
    setResults([]);
    if (!search.trim()) return;
    const timer = setTimeout(() => {
      setLoading(true);
      rpc('search_library', { kind, search })
        .then((r: any) => {
          if (alive) setResults(r);
        })
        .catch((e: Error) => {
          if (alive) setError(e.message);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [kind, search]);
  if (!sources)
    return (
      <Modal title="Track a library performer or studio" close={close}>
        {error ? (
          <p role="alert">{'Could not load StashBox sources. ' + error}</p>
        ) : (
          <p role="status">Loading StashBox sources…</p>
        )}
      </Modal>
    );
  const selectedSource = sources.find((s: any) => s.id === source);
  return (
    <Modal title="Track a library performer or studio" close={close}>
      <p className="text-muted">
        Starts a complete, paced catalog import. Existing StashBox IDs are required; related performers are
        not automatically tracked.
      </p>
      <div className="sc-toolbar">
        <select
          className="form-control"
          aria-label="Entity type"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="performer">Performer</option>
          <option value="studio">Studio</option>
        </select>
        <select
          className="form-control"
          aria-label="StashBox source"
          value={source}
          onChange={(e) => setSource(e.target.value)}
        >
          {sources.map((s: any) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      {kind === 'studio' && (
        <label>
          <input type="checkbox" checked={descendants} onChange={(e) => setDescendants(e.target.checked)} />
          {' Include child studios'}
        </label>
      )}
      <input
        className="form-control"
        autoFocus
        placeholder="Search your Stash library…"
        aria-label="Search library"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setError('');
        }}
      />
      {loading && <p>Searching…</p>}
      {error && <p role="alert">{error}</p>}
      <div className="sc-add-results">
        {results.map((entity: any) => {
          const ids = entity.stash_ids.filter(
            (id: any) => id.endpoint.replace(/\/$/, '') === selectedSource?.endpoint,
          );
          return (
            <div className="sc-result" key={entity.id}>
              <span>{entity.name}</span>
              {ids.length ? (
                ids.map((id: any) => (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    key={id.stash_id}
                    onClick={() =>
                      act(async () => {
                        const result = await rpc('add_tracker', {
                          kind,
                          source,
                          local_id: entity.id,
                          remote_id: id.stash_id,
                          descendants,
                        });
                        added(result.id);
                        close();
                      })
                    }
                  >
                    {ids.length > 1 ? `Track ${id.stash_id.slice(0, 8)}…` : 'Track'}
                  </button>
                ))
              ) : (
                <a
                  href={`/${kind === 'performer' ? 'performers' : 'studios'}/${entity.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Add source ID in Stash
                </a>
              )}
            </div>
          );
        })}
      </div>
      {!sources.length && <p>Configure a StashBox in Stash Settings first.</p>}
    </Modal>
  );
}
