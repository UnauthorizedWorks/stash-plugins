import { Refresh } from '../activity/Refresh';
import { ViewActions } from '@shared/filters';
import { Breadcrumbs, EditableTitle, LibraryButton } from '@shared/browser';
import { createElement } from '@shared/stash';
import { date } from '../activity/time';
import { icon } from '../icons';
import type { Collection } from '../useCollection';
import { completedFolder, collectionGroups } from './entries';
import type { Views } from './useViews';

export function CollectionHeader({
  collection,
  views,
  openSettings,
}: {
  collection: Collection;
  views: Views;
  openSettings: () => void;
}) {
  const { state, activeView, path, tracker, trackerId, busy, dirty, sort, revertView } = collection;
  const { title, browser, rename, setNaming, suggestedName, saveView } = views;
  const viewFolder = activeView && (path.saved === completedFolder ? completedFolder : activeView.folder);
  const source = state.sources.find((s: any) => s.id === tracker?.source)?.name;
  const ranked =
    tracker?.ranking_times?.[sort] ??
    (tracker?.ranking_modes?.includes(sort) ? tracker.rankings_updated : null);
  const rankingAge = ranked ? 'Rankings refreshed ' + date(ranked) : 'No cached rankings yet';

  const actions = [
    ...(activeView
      ? [
          {
            label: 'Move…',
            run: () => browser.promptFor('move', 'saved', browser.index.byId.get(activeView.id)),
            disabled: busy,
          },
        ]
      : []),
    {
      label: activeView ? 'Save as…' : 'Save view…',
      run: () => setNaming({ mode: 'save', name: suggestedName() }),
      disabled: busy,
    },
    ...(dirty
      ? [
          {
            label: 'Revert changes',
            run: revertView,
            disabled: busy,
          },
        ]
      : []),
    { label: 'Rename…', run: () => setNaming({ mode: 'rename', name: title }), disabled: busy },
    {
      label: activeView ? 'Delete view…' : 'Remove tracker…',
      danger: true,
      disabled: busy,
      run: () => browser.config.deleteEntry(browser.index.byId.get(activeView?.id || trackerId)),
    },
  ];

  return (
    <header className="sc-header">
      {browser.hidden && (
        <LibraryButton title="Library home" glyph="home" onClick={() => browser.navigate({})} />
      )}
      <div className="sc-heading">
        {viewFolder && <Breadcrumbs browser={browser} group={collectionGroups[0]} id={viewFolder} />}
        <h1>
          {activeView ? (
            <EditableTitle key={activeView.id} title={title} rename={rename} locked={browser.locked} />
          ) : (
            title
          )}
        </h1>
        {!state.library_synced && (
          <div className="sc-metadata">
            <span>Ownership unknown until library sync</span>
          </div>
        )}
        {tracker && (
          <div
            className="sc-metadata"
            title={[
              'Catalog refreshed ' + date(tracker.catalog_updated),
              'Checked ' + date(tracker.checked),
              'Library synced ' + date(state.library_synced),
            ].join(' · ')}
          >
            <span className={tracker.complete ? '' : 'sc-partial'}>
              {(!tracker.complete
                ? 'Partial catalog'
                : tracker.refreshed
                  ? 'Updated ' + date(tracker.refreshed)
                  : 'Catalog imported') + (source ? ' from ' + source : '')}
            </span>
            {['popularity', 'trending'].includes(sort) && <span>{rankingAge}</span>}
          </div>
        )}
      </div>
      <div className="sc-header-actions">
        {collection.wishlist && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={openSettings}
            title="Whisparr settings and wishlist sync"
          >
            {icon('sync')} Whisparr
          </button>
        )}
        <Refresh collection={collection} />
        {tracker && (
          <ViewActions
            dirty={dirty}
            saved={!!activeView}
            locked={busy}
            save={() => (activeView ? saveView() : setNaming({ mode: 'save', name: suggestedName() }))}
            items={actions}
          />
        )}
      </div>
    </header>
  );
}
