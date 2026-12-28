import { createElement, Fragment } from '@shared/stash';
import { LibraryButton } from '@shared/browser';
import { useNativeCard } from '@shared/cards';
import { date } from '../activity/time';
import { Refresh } from '../activity/Refresh';
import { Details } from '../scenes/Details';
import { safeUrl } from '../scenes/metadata';
import { SceneCard } from '../scenes/SceneCard';
import { Pagination } from './Pagination';
import { StatusToggles } from '../scenes/SceneListControls';
import type { Collection } from '../useCollection';
import type { Views } from '../views/useViews';
import { Track } from './Track';
import { useExplore } from './useExplore';
import './explore.css';

function Performers({ explore }: { explore: ReturnType<typeof useExplore> }) {
  const { data, openCatalog, setDetails } = explore;
  const scenes = new Map<string, any>(data.scenes.map((s: any, i: number) => [s.id, { ...s, rank: i + 1 }]));
  return (
    <ol className="sc-performer-list">
      {data.people.map((person: any, index: number) => (
        <li key={person.id}>
          <span className="sc-position">{index + 1}</span>
          <button className="sc-catalog-link" type="button" onClick={() => openCatalog('performer', person)}>
            {safeUrl(person.portrait) ? (
              <img
                className="sc-portrait"
                loading="lazy"
                src={person.portrait}
                referrerPolicy="no-referrer"
                alt=""
              />
            ) : (
              <span className="sc-portrait" aria-hidden>
                {person.name.slice(0, 1)}
              </span>
            )}
            {person.name}
          </button>
          <details>
            <summary>
              {person.scenes.length} {person.scenes.length === 1 ? 'appearance' : 'appearances'}
            </summary>
            {person.scenes.map((id: string) => {
              const scene = scenes.get(id);
              return (
                <button type="button" key={id} onClick={() => setDetails(scene)}>
                  <span className="sc-position">#{scene.rank} </span>
                  {scene.title}
                  {scene.status !== 'unreviewed' && <small> · {scene.status}</small>}
                </button>
              );
            })}
          </details>
        </li>
      ))}
    </ol>
  );
}

export function Explorer({
  collection,
  views,
  main,
  historyButton,
}: {
  collection: Collection;
  views: Views;
  main: React.RefObject<HTMLElement>;
  historyButton: React.ReactNode;
}) {
  const explore = useExplore(collection, main);
  const { data, loading, location, source, sources, change, loaded, notice, error, details, setDetails } =
    explore;
  const { page, size, subject, descendants, statuses } = location;
  const { browser, title } = views;
  const native = useNativeCard('SceneCard');
  const pager = {
    page,
    pageSize: size,
    total: data?.total || 0,
    changeSize: (size: number) => change({ size, page: 1, top: 0 }),
    changePage: (page: number) => change({ page, top: 0 }),
  };
  const visible = data?.scenes.filter((s: any) => statuses.includes(s.status)) || [];
  return (
    <>
      <header className="sc-header sc-explore-header">
        {browser.expand}
        {browser.hidden && (
          <LibraryButton title="Library home" glyph="home" onClick={() => browser.navigate({})} />
        )}
        {subject && (
          <button type="button" className="btn btn-secondary" onClick={() => window.history.back()}>
            ‹ Back
          </button>
        )}
        <div className="sc-heading">
          <h1>{subject?.name || title}</h1>
          <div className="sc-metadata">
            {sources.length === 1 && <span>{source.name}</span>}
            {data?.people && <span>Based on {data.sample} trending scenes</span>}
            {data && <span>{'Updated ' + date(data.fetched)}</span>}
            {!collection.state.library_synced && <span>Ownership unknown</span>}
          </div>
        </div>
        <div className="sc-header-actions">
          {sources.length > 1 && (
            <select
              className="form-control"
              aria-label="StashBox source"
              value={source.id}
              onChange={(e) => explore.switchSource(e.target.value)}
            >
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          {subject && source && (
            <Track
              key={subject.id}
              collection={collection}
              subject={subject}
              source={source.id}
              descendants={descendants}
              notify={explore.setNotice}
            />
          )}
          {browser.hidden && historyButton}
          {source && <Refresh collection={collection} page={explore.refresh} loading={loading} />}
        </div>
      </header>
      {(notice || data?.warning) && (
        <div className="alert alert-info" role="status">
          {notice || data.warning}
        </div>
      )}
      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      {loaded && !sources.length && (
        <p className="sc-empty">Configure a StashBox source in Stash to explore.</p>
      )}
      {loading && (
        <p className="sc-loading" role="status">
          {data ? 'Refreshing…' : 'Loading…'}
        </p>
      )}
      {data &&
        (data.people ? (
          <Performers explore={explore} />
        ) : (
          <>
            <div className="sc-list-controls">
              <StatusToggles statuses={statuses} toggleStatus={explore.toggleStatus} />
              {subject?.kind === 'studio' && data.children && (
                <label className="sc-create-local">
                  <input
                    type="checkbox"
                    checked={descendants}
                    onChange={(e) => change({ descendants: e.target.checked, page: 1, top: 0 })}
                  />
                  Include child studios
                </label>
              )}
              <Pagination {...pager} />
            </div>
            <div className="sc-grid">
              {visible.map((scene: any) => (
                <SceneCard
                  key={scene.id}
                  scene={scene}
                  id={scene.id}
                  native={native}
                  local={explore.locals[scene.local_ids[0]]}
                  review={explore.review}
                  setDetails={setDetails}
                  setNotice={explore.setNotice}
                />
              ))}
            </div>
            {!visible.length && <p className="sc-empty">No matching scenes on this page.</p>}
            <Pagination compact {...pager} />
          </>
        ))}
      {details && (
        <Details
          scene={details}
          source={source}
          close={() => setDetails(null)}
          openCatalog={explore.openCatalog}
        />
      )}
    </>
  );
}
