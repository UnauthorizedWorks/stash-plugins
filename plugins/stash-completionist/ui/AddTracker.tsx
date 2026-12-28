import { rpc } from './api';
import { FilterDialog } from '@shared/filters/FilterDialog';
import { createElement, useEffect, useRef, useState } from '@shared/stash';

export function AddTracker({ close, added, act }: any) {
  const [sources, setSources] = useState(null as any);
  const [kind, setKind] = useState('performer'),
    [source, setSource] = useState(''),
    [search, setSearch] = useState(''),
    [results, setResults] = useState([]),
    [descendants, setDescendants] = useState(true),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  const [remote, setRemote] = useState<any>(null);
  const [fetching, setFetching] = useState(false);
  const [create, setCreate] = useState(false);
  const request = useRef<AbortController | null>(null);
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
    setRemote(null);
    setCreate(false);
    setError('');
    setFetching(false);
    setLoading(false);
    if (!search.trim() || !source) return;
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
      request.current?.abort();
      alive = false;
      clearTimeout(timer);
    };
  }, [kind, search, source]);
  async function searchSource() {
    if (fetching || !source || search.trim().length < 2) return;
    const controller = new AbortController();
    request.current = controller;
    setFetching(true);
    setError('');
    try {
      const result = await rpc('search_remote', { kind, source, search: search.trim() }, controller.signal);
      if (!controller.signal.aborted) setRemote(result);
    } catch (e: any) {
      if (!controller.signal.aborted) setError(e.message);
    } finally {
      if (!controller.signal.aborted) setFetching(false);
    }
  }
  if (!sources)
    return (
      <FilterDialog compact title="Create tracker" close={close}>
        {error ? (
          <p role="alert">{'Could not load StashBox sources. ' + error}</p>
        ) : (
          <p role="status">Loading StashBox sources…</p>
        )}
      </FilterDialog>
    );
  const selectedSource = sources.find((s: any) => s.id === source);
  return (
    <FilterDialog compact title="Create tracker" close={close}>
      <div className="vf-body sc-create-tracker">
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
          placeholder={kind === 'performer' ? 'Search performers…' : 'Search studios…'}
          data-focus
          maxLength={120}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !remote) void searchSource();
          }}
          aria-label="Find a performer or studio"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setError('');
          }}
        />
        {selectedSource && !remote && (
          <button
            type="button"
            className="vf-btn sc-lookup"
            disabled={fetching || search.trim().length < 2}
            onClick={searchSource}
          >
            {fetching ? 'Searching…' : 'Search ' + selectedSource.name}
          </button>
        )}
        {loading && <p>Searching…</p>}
        {error && <p role="alert">{error}</p>}
        <div className="sc-add-results">
          {results.length > 0 && <strong>In Stash</strong>}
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
        {remote && (
          <div className="sc-add-results">
            <strong>{selectedSource.name}</strong>
            {!!remote.items.length && (
              <label className="sc-create-local">
                <input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />
                Also create the profile in Stash
              </label>
            )}
            {!remote.items.length && <p>No matching profiles.</p>}
            {remote.items.map((profile: any) => (
              <div key={profile.id} className="sc-result">
                <span>
                  {profile.name}{' '}
                  {remote.items.some((p: any) => p.id !== profile.id && p.name === profile.name) && (
                    <small>{profile.id.slice(0, 8)}…</small>
                  )}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    act(async () => {
                      const result = await rpc('track_remote', {
                        kind,
                        id: profile.id,
                        cache: remote.cache,
                        create,
                        descendants,
                      });
                      added(result.id, result.warning);
                      close();
                    })
                  }
                >
                  {create ? 'Track and link' : 'Track'}
                </button>
              </div>
            ))}
          </div>
        )}
        {!sources.length && (
          <p>
            Add a StashBox source in{' '}
            <a href="/settings" target="_blank" rel="noreferrer">
              Stash settings
            </a>{' '}
            first.
          </p>
        )}
      </div>
    </FilterDialog>
  );
}
