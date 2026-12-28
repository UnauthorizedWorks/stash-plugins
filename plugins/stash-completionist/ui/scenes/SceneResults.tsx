import { FilterBar } from '@shared/filters';
import { createElement, Fragment } from '@shared/stash';
import { SortIcon } from '@shared/SortIcon';
import type { Collection } from '../useCollection';
import type { Views } from '../views/useViews';
import { CompletionBar, completionCount } from './CompletionBar';
import { EndlessScroll } from './EndlessScroll';
import { SceneListControls } from './SceneListControls';
import type { Scenes } from './useScenes';

export function SceneResults({
  collection,
  scenes,
  views,
  importing,
}: {
  collection: Collection;
  scenes: Scenes;
  views: Views;
  importing: boolean;
}) {
  const {
    tracker,
    wishlist,
    recent,
    filters,
    setFilters,
    setEditor,
    setSelected,
    sort,
    setSort,
    grouping,
    loadingScenes,
  } = collection;
  const { filterSource, rules, applyFilters } = views;
  const { result, grid, sceneError, retryScenes, direction, setDirection } = scenes;
  return (
    <>
      {tracker && (
        <section className="sc-progress">
          <strong className="sc-count">{completionCount(result.counters)}</strong>
          <CompletionBar c={result.counters} />
        </section>
      )}
      <section className="sc-filters">
        <div className={'sc-toolbar sc-scene-toolbar' + (recent ? ' sc-recent' : '')}>
          {tracker && (
            <FilterBar
              source={filterSource}
              rules={rules}
              open={(key = '') => setEditor(key)}
              apply={applyFilters}
              disabled={collection.busy}
            />
          )}

          {recent && (
            <select
              className="form-control"
              aria-label="Date range"
              value={filters.releases || '30'}
              onChange={(e) => {
                setFilters({ ...filters, releases: e.target.value });
                setSelected([]);
              }}
            >
              {['7', '30', '90'].map((days) => (
                <option value={days} key={days}>
                  {(sort === 'created' ? 'Added' : 'Released') + ' in the last ' + days + ' days'}
                </option>
              ))}
              <option value="released">All releases</option>
              <option value="upcoming">Upcoming</option>
              <option value="all">All dates</option>
            </select>
          )}
          <div className="sc-sort-control">
            <select
              className="form-control"
              aria-label="Sort scenes by"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setSelected([]);
              }}
            >
              {Object.entries(
                recent
                  ? { date: 'Release date', created: 'Date added' }
                  : {
                      date: 'Release date',
                      title: 'Title',
                      created: 'Created at',
                      updated: 'Updated at',
                      duration: 'Duration',
                      ...(!wishlist ? { popularity: 'Popularity', trending: 'Trending' } : {}),
                    },
              ).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary sc-sort-direction"
              title={`${direction === 'desc' ? 'Descending' : 'Ascending'} — click to reverse`}
              aria-label={`Sort ${direction === 'desc' ? 'descending' : 'ascending'}; reverse direction`}
              onClick={() => {
                setDirection(direction === 'desc' ? 'asc' : 'desc');
                setSelected([]);
              }}
            >
              <SortIcon descending={direction === 'desc'} />
            </button>
          </div>
        </div>
      </section>
      <SceneListControls collection={collection} scenes={scenes} views={views} />
      {grid}
      {scenes.loadMore && !loadingScenes && !sceneError && <EndlessScroll onMore={scenes.loadMore} />}
      {loadingScenes && (
        <p className="sc-empty" role="status">
          Loading scenes…
        </p>
      )}
      {sceneError && (
        <div className="alert alert-danger" role="alert">
          {'Could not load scenes. ' + sceneError}
          <button type="button" className="btn btn-secondary btn-sm" onClick={retryScenes}>
            Retry
          </button>
        </div>
      )}
      {!loadingScenes && !sceneError && !result.scenes.length && !result.groups?.length && (
        <p className="sc-empty" role="status">
          {importing
            ? 'Importing the catalog. Results will appear automatically.'
            : grouping?.search
              ? grouping.kind === 'studio'
                ? 'No scenes match this studio search.'
                : 'No scenes match this performer search.'
              : grouping?.genders?.length
                ? 'No co-performers match the selected genders.'
                : wishlist
                  ? 'No wishlisted scenes match.'
                  : recent
                    ? 'No matching scenes in this date range.'
                    : 'No cached scenes match this view.'}
        </p>
      )}
    </>
  );
}
