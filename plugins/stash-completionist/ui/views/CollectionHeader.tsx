import { ViewActions } from '@shared/filters';
import { Breadcrumbs, EditableTitle, LibraryButton } from '@shared/browser';
import { createElement } from '@shared/stash';
import { date } from '../activity/time';
import { rpc } from '../api';
import type { Collection } from '../useCollection';
import { completedFolder, collectionGroups } from './entries';
import type { Views } from './useViews';

export function CollectionHeader({
  collection,
  views,
  historyButton,
}: {
  collection: Collection;
  views: Views;
  historyButton: React.ReactNode;
}) {
  const {
    state,
    activeView,
    path,
    tracker,
    trackerId,
    busy,
    dirty,
    sort,
    act,
    selectTracker,
    startJob,
    revertView,
  } = collection;
  const { title, browser, rename, setNaming, suggestedName, saveView } = views;
  const viewFolder = activeView && (path.saved === completedFolder ? completedFolder : activeView.folder);
  const source = state.sources.find((s: any) => s.id === tracker?.source)?.name;
  const rankingAge = tracker?.rankings_updated
    ? 'Rankings refreshed ' + date(tracker.rankings_updated)
    : 'No cached rankings yet';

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
      label: 'Check for new scenes',
      run: () => startJob('new'),
      disabled: busy || !tracker?.complete || state.quiesced,
    },
    {
      label: 'Refresh rankings',
      run: () => startJob('rankings'),
      disabled: busy || !tracker?.complete || state.quiesced,
    },
    { label: 'Refresh catalog', run: () => startJob('full'), disabled: busy || state.quiesced },
    {
      label: 'Cache thumbnails for offline use',
      run: () => startJob('thumbnails'),
      disabled: busy || state.quiesced,
    },
    {
      label: activeView ? 'Delete view…' : 'Remove tracker…',
      danger: true,
      disabled: busy,
      run: () => {
        if (
          confirm(
            activeView
              ? 'Delete this view?'
              : 'Remove this tracker and its views? Cached metadata and review choices are retained.',
          )
        )
          act(async () => {
            await rpc(activeView ? 'delete_view' : 'remove_tracker', {
              id: activeView?.id || trackerId,
              confirmed: true,
            });
            selectTracker('', undefined, true);
          });
      },
    },
  ];

  return (
    <header className="sc-header">
      {browser.expand}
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
        {tracker && (
          <div className="sc-metadata" title={rankingAge + ', Library synced ' + date(state.library_synced)}>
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
        {browser.hidden && historyButton}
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
