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
  const { tracker, wishlist, recent, setEditor, setSelected, sort, setSort, grouping, loadingScenes } =
    collection;
  const { filterSource, rules, applyFilters } = views;
  const { result, grid, sceneError, retryScenes, direction, setDirection } = scenes;
  const sortOptions = recent
    ? { date: 'Release date', created: 'Date added' }
    : {
        date: 'Release date',
        title: 'Title',
        created: 'Created at',
        updated: 'Updated at',
        duration: 'Duration',
        ...(!wishlist ? { popularity: 'Popularity', trending: 'Trending' } : {}),
      };
  const sortControl = (
    <div className="sc-sort-control">
      <select
        className="form-control"
        aria-label="Sort scenes by"
        title={recent && sort === 'created' ? 'Date added to StashBox' : undefined}
        value={sort}
        onChange={(e) => {
          setSort(e.target.value);
          setSelected([]);
        }}
      >
        {Object.entries(sortOptions).map(([value, label]) => (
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
  );
  return (
    <>
      {tracker && (
        <section className="sc-progress">
          <strong className="sc-count">{completionCount(result.counters)}</strong>
          <CompletionBar c={result.counters} />
        </section>
      )}
      {!recent && (
        <section className="sc-filters">
          <div className="sc-toolbar sc-scene-toolbar">
            {tracker && (
              <FilterBar
                source={filterSource}
                rules={rules}
                open={(key = '') => setEditor(key)}
                apply={applyFilters}
                disabled={collection.busy}
              />
            )}
            {sortControl}
          </div>
        </section>
      )}
      <SceneListControls
        collection={collection}
        scenes={scenes}
        views={views}
        feedSort={recent ? sortControl : null}
      />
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
                    ? 'No matching scenes from your trackers.'
                    : 'No cached scenes match this view.'}
        </p>
      )}
    </>
  );
}
