import { FilterBar } from '@shared/filters';
import { createElement, Fragment } from '@shared/stash';
import { SortIcon } from '@shared/SortIcon';
import { icon } from '../icons';
import type { Collection } from '../useCollection';
import { selectedStatuses, statusChoices } from '../views/filters';
import type { Views } from '../views/useViews';
import { CompletionBar, count } from './CompletionBar';
import { Pagination } from './Pagination';
import type { Scenes } from './useScenes';

const statusIcons: Record<string, string> = {
  available: 'check',
  wishlisted: 'heart',
  ignored: 'ban',
  unreviewed: 'circle',
};
const reviewLabels = {
  wishlisted: 'Wishlist selected',
  ignored: 'Ignore selected',
  unreviewed: 'Clear selected reviews',
};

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
    busy,
    filters,
    setFilters,
    setEditor,
    page,
    setPage,
    pageSize,
    setPageSize,
    selected,
    setSelected,
    sort,
    setSort,
    loadingScenes,
    resetPage,
  } = collection;
  const { filterSource, rules, applyFilters } = views;
  const { result, grid, review, sceneKey, sceneError, retryScenes, direction, setDirection } = scenes;
  const statuses = selectedStatuses(filters);
  const pager = {
    page,
    pageSize,
    total: result.total,
    changePage: setPage,
    changeSize: (n: number) => {
      setPageSize(n);
      setPage(1);
    },
  };

  function toggleStatus(status: string) {
    setFilters({
      ...filters,
      statuses: statuses.includes(status) ? statuses.filter((s) => s !== status) : [...statuses, status],
      status: '',
      hide_ignored: false,
    });
    resetPage();
  }
  return (
    <>
      {tracker && (
        <section className="sc-progress">
          <strong className="sc-count">{count(result.counters)}</strong>
          <CompletionBar c={result.counters} />
          <small title="Available share of non-ignored scenes">
            {result.counters.n ? Math.round((100 * result.counters.k) / result.counters.n) + '%' : ''}
          </small>
        </section>
      )}
      <section className="sc-filters">
        <div className="sc-toolbar sc-scene-toolbar">
          {tracker && (
            <FilterBar
              source={filterSource}
              rules={rules}
              open={(key = '') => setEditor(key)}
              apply={applyFilters}
              disabled={busy}
            />
          )}

          <div className="sc-sort-control">
            <select
              className="form-control"
              aria-label="Sort scenes by"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                resetPage();
              }}
            >
              {Object.entries({
                date: 'Release date',
                title: 'Title',
                created: 'Created at',
                updated: 'Updated at',
                duration: 'Duration',
                ...(!wishlist ? { popularity: 'Popularity', trending: 'Trending' } : {}),
              }).map(([value, label]) => (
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
                resetPage();
              }}
            >
              <SortIcon descending={direction === 'desc'} />
            </button>
          </div>
        </div>
      </section>
      <div className="sc-list-controls">
        {selected.length === 0 && !wishlist && (
          <div className="sc-status-toggles" role="group" aria-label="Scene statuses">
            {statusChoices.map((status) => (
              <button
                type="button"
                key={status}
                title={status[0].toUpperCase() + status.slice(1)}
                aria-label={`Show ${status}`}
                aria-pressed={statuses.includes(status)}
                className={`btn sc-status-toggle sc-status-${status} ${statuses.includes(status) ? 'is-active' : ''}`}
                onClick={() => toggleStatus(status)}
              >
                {icon(statusIcons[status])}
              </button>
            ))}
          </div>
        )}
        {selected.length > 0 && (
          <div className="sc-toolbar sc-bulk">
            <div className="sc-selection-count">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                title="Deselect all"
                aria-label="Deselect all"
                onClick={() => setSelected([])}
              >
                ×
              </button>
              <span>{selected.length}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                title="Select all missing scenes on this page"
                aria-label="Select page"
                onClick={() =>
                  setSelected([
                    ...new Set([...selected, ...result.scenes.filter((s) => !s.available).map(sceneKey)]),
                  ])
                }
              >
                {icon('collection')}
              </button>
            </div>
            {Object.entries(reviewLabels).map(([preference, label]) => (
              <button
                type="button"
                key={preference}
                title={label}
                aria-label={label}
                className="sc-icon-button"
                disabled={busy}
                onClick={() => review(preference, selected)}
              >
                {icon(statusIcons[preference])}
              </button>
            ))}
          </div>
        )}
        <Pagination {...pager} />
      </div>
      {grid}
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
      {!loadingScenes && !sceneError && !result.scenes.length && (
        <p className="sc-empty" role="status">
          {importing
            ? 'Importing the catalog. Results will appear automatically.'
            : wishlist
              ? 'No wishlisted scenes match.'
              : 'No cached scenes match this view.'}
        </p>
      )}
      <Pagination compact {...pager} />
    </>
  );
}
