import { libraryIcon } from '@shared/browser';
import { createElement, useEffect, useRef } from '@shared/stash';
import { icon } from '../icons';
import type { Collection } from '../useCollection';
import { selectedStatuses, statusChoices } from '../views/filters';
import type { Views } from '../views/useViews';
import { CoappearanceGenders } from './CoappearanceGenders';
import { GroupSearch } from './GroupSearch';
import { groupKey, type GroupedScene } from './useGroupFolds';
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

export function StatusToggles({
  statuses,
  toggleStatus,
  unreleased,
}: {
  statuses: string[];
  toggleStatus: (status: string) => void;
  unreleased?: { shown: boolean; toggle: () => void };
}) {
  return (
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
      {unreleased && (
        <button
          type="button"
          className={'btn sc-status-toggle sc-status-unreleased' + (unreleased.shown ? ' is-active' : '')}
          aria-label="Show unreleased scenes"
          aria-pressed={unreleased.shown}
          title={
            unreleased.shown ? 'Hide unreleased and undated scenes' : 'Show unreleased and undated scenes'
          }
          onClick={unreleased.toggle}
        >
          {libraryIcon('calendar', 18)}
        </button>
      )}
    </div>
  );
}

export function SceneListControls({
  collection,
  scenes,
  views,
  feedSort,
}: {
  collection: Collection;
  scenes: Scenes;
  views: Views;
  feedSort?: React.ReactNode;
}) {
  const { wishlist, busy, filters, setFilters, selected, setSelected, grouping, changeGrouping } = collection;
  const { result, folds, review, sceneKey } = scenes;
  const statuses = selectedStatuses(filters);
  const allCollapsed =
    folds.allCollapsed ||
    (!!result.groups?.length &&
      result.row_count === result.row_total &&
      result.groups.every((group) => folds.collapsed(groupKey(group))));
  const foldLabel = allCollapsed ? 'Expand all' : 'Collapse all';
  const controls = useRef<HTMLDivElement>(null);

  // Both the sticky headings and keyboard scrolling follow the actual row height.
  useEffect(() => {
    const row = controls.current;
    const main = row?.closest<HTMLElement>('.sc-main');
    if (!main) return;
    const measure = () => {
      main.style.setProperty('--sc-controls-height', row.getBoundingClientRect().height + 'px');
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(row, { box: 'border-box' });
    return () => {
      observer?.disconnect();
      main.style.removeProperty('--sc-controls-height');
    };
  }, []);

  function selectable(scene: GroupedScene & { available: boolean }) {
    const group = scene.studio_group || scene.coappearance_group;
    return !scene.available && (!group || !folds.collapsed(groupKey(group)));
  }

  function toggleStatus(status: string) {
    setFilters({
      ...filters,
      statuses: statuses.includes(status) ? statuses.filter((s) => s !== status) : [...statuses, status],
      status: '',
      hide_ignored: false,
    });
    setSelected([]);
  }
  return (
    <div className="sc-list-controls" ref={controls}>
      {views.browser.expand}
      {selected.length === 0 && !wishlist && (
        <StatusToggles
          statuses={statuses}
          toggleStatus={toggleStatus}
          unreleased={
            collection.recent
              ? {
                  shown: filters.releases === 'all',
                  toggle: () => {
                    setFilters({ ...filters, releases: filters.releases === 'all' ? 'released' : 'all' });
                    setSelected([]);
                  },
                }
              : undefined
          }
        />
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
              title="Select all loaded missing scenes"
              aria-label="Select loaded scenes"
              onClick={() =>
                setSelected([...new Set([...selected, ...result.scenes.filter(selectable).map(sceneKey)])])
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
      {grouping ? (
        <button
          type="button"
          className="vf-btn sc-collapse-all"
          aria-label={foldLabel}
          title={foldLabel}
          onClick={() => folds.setAll(!allCollapsed)}
        >
          <svg
            aria-hidden
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={allCollapsed ? 'M6 9l6-6 6 6M6 15l6 6 6-6' : 'M6 3l6 6 6-6M6 21l6-6 6 6'} />
          </svg>
          {foldLabel}
        </button>
      ) : (
        <strong className="sc-scene-count" aria-live="polite">
          {`${result.total} ${result.total === 1 ? 'scene' : 'scenes'}`}
        </strong>
      )}
      <div className="sc-group-tools">
        <div className="sc-group-options" role="group" aria-label="Group scenes">
          {(['studio', 'coappearance'] as const).map((kind) => {
            const studio = kind === 'studio';
            const active = grouping?.kind === kind;
            return (
              <button
                key={kind}
                type="button"
                className={`vf-btn${active ? ' vf-active' : ''}`}
                aria-pressed={active}
                aria-label={studio ? 'By studio' : 'By coappearance'}
                title={studio ? 'Group by studio' : 'Group by co-performer'}
                onClick={() => changeGrouping(active ? null : { kind, search: '' })}
              >
                {libraryIcon(studio ? 'studio' : 'performer', 16)}
                {studio ? 'By studio' : 'By coappearance'}
              </button>
            );
          })}
        </div>
        {grouping?.kind === 'coappearance' && (
          <CoappearanceGenders
            genders={views.genders}
            selected={grouping.genders || []}
            onChange={(genders) => changeGrouping({ ...grouping, genders })}
          />
        )}
        {grouping && <GroupSearch key={grouping.kind} grouping={grouping} changeGrouping={changeGrouping} />}
      </div>
      {feedSort}
    </div>
  );
}
