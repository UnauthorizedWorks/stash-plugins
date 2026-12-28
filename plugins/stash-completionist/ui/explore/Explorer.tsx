import { createElement, Fragment } from '@shared/stash';
import { LibraryButton } from '@shared/browser';
import { useNativeCard } from '@shared/cards';
import { date } from '../activity/time';
import { Refresh } from '../activity/Refresh';
import { Details } from '../scenes/Details';
import { Performers } from './Performers';
import { SceneCard } from '../scenes/SceneCard';
import { Pagination } from './Pagination';
import { StatusToggles } from '../scenes/SceneListControls';
import type { Collection } from '../useCollection';
import type { Views } from '../views/useViews';
import { Track } from './Track';
import { feeds } from '../views/navigation';
import { useExplore } from './useExplore';
import './explore.css';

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
  const explore = useExplore(collection, main, views.feedVisit);
  const { data, loading, location, source, sources, change, loaded, notice, error, details, setDetails } =
    explore;
  const { page, size, subject, appearances, descendants, statuses } = location;
  const { person, scenes } = explore;
  const { browser, title } = views;
  const native = useNativeCard('SceneCard');
  const pager = {
    page,
    pageSize: size,
    total: data?.total || 0,
    changeSize: (size: number) => change({ size, page: 1, top: 0 }),
    changePage: (page: number) => change({ page, top: 0 }),
  };
  const visible = scenes.filter((s: any) => statuses.includes(s.status));
  return (
    <>
      <header className="sc-header sc-explore-header">
        {browser.expand}
        {browser.hidden && (
          <LibraryButton title="Library home" glyph="home" onClick={() => browser.navigate({})} />
        )}
        {(subject || appearances) && (
          <button type="button" className="btn btn-secondary" onClick={() => window.history.back()}>
            ‹ Back
          </button>
        )}
        <div className="sc-heading">
          <h1>{subject?.name || appearances?.name || title}</h1>
          <div className="sc-metadata">
            {sources.length === 1 && <span>{source.name}</span>}
            {data?.people && (
              <span>
                {appearances ? 'Appearances in the top ' : 'Based on the top '}
                {data.sample} trending scenes
              </span>
            )}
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
          {person && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => explore.openCatalog('performer', person)}
            >
              Full filmography
            </button>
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
      {!subject && !appearances && (
        <nav className="sc-feeds" aria-label="Explore">
          {Object.entries(feeds).map(([id, name]) => (
            <button
              type="button"
              className={'vf-btn' + (id === collection.trackerId ? ' vf-active' : '')}
              key={id}
              aria-pressed={id === collection.trackerId}
              onClick={() =>
                id !== collection.trackerId && collection.selectTracker(id, undefined, false, {})
              }
            >
              {name}
            </button>
          ))}
        </nav>
      )}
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
        <p className="sc-empty">
          Add a StashBox source in{' '}
          <a href="/settings" target="_blank" rel="noreferrer">
            Stash settings
          </a>{' '}
          to explore. Then reopen Explore.
        </p>
      )}
      {loading && (
        <p className="sc-loading" role="status">
          {data ? 'Refreshing…' : 'Loading…'}
        </p>
      )}
      {data &&
        (data.people && !appearances ? (
          <Performers explore={explore} genders={views.genders} />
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
              {appearances ? (
                <strong className="sc-scene-count">
                  {visible.length} {visible.length === 1 ? 'scene' : 'scenes'}
                </strong>
              ) : (
                <Pagination {...pager} />
              )}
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
            {!visible.length && (
              <p className="sc-empty">
                {appearances && !person
                  ? 'This performer is no longer in the trending sample.'
                  : 'No matching scenes on this page.'}
              </p>
            )}
            {!appearances && <Pagination compact {...pager} />}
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
