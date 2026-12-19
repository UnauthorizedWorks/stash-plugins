import { FilterEditor, LeaveDialog, NameDialog, type FilterRule } from '@shared/filters';
import { createElement, Fragment } from '@shared/stash';
import type { Collection } from '../useCollection';
import { catalogFilters, catalogSource } from './catalogFilters';
import { emptyFilters } from './filters';
import type { Views } from './useViews';

export function ViewDialogs({ collection, views }: { collection: Collection; views: Views }) {
  const {
    state,
    creating,
    setCreating,
    busy,
    error,
    activeView,
    editor,
    setEditor,
    tracker,
    leaveTarget,
    setLeaveTarget,
    selectTracker,
    setPage,
    setPageSize,
    revertView,
  } = collection;
  const {
    title,
    fieldsFor,
    facetCache,
    genders,
    version,
    saveFolder,
    saveView,
    beginView,
    filterSource,
    rules,
    applyFilters,
    naming,
    setNaming,
    rename,
  } = views;
  const folders = state.folders || [];
  const base = state.trackers.find((t: any) => t.id === creating);
  const draftFilters = emptyFilters();

  return (
    <>
      {creating !== null && (
        <FilterEditor
          source={catalogSource(base, fieldsFor(base), facetCache, genders, draftFilters, [], version)}
          rules={[]}
          close={() => setCreating(null)}
          error={error}
          busy={busy}
          create={{
            title: 'New view',
            folder: saveFolder(),
            folders,
            needsTracker: !base,
            tracker: (reset: () => void) => (
              <label className="vf-tracker">
                Tracker
                <select
                  aria-label="Tracker"
                  value={creating}
                  {...(!base && { 'data-focus': true })}
                  onChange={(e) => {
                    reset();
                    setCreating(e.target.value);
                  }}
                >
                  {!base && (
                    <option value="" disabled>
                      Choose a tracker…
                    </option>
                  )}
                  {['performer', 'studio'].map((kind) => {
                    const choices = state.trackers.filter((t: any) => t.kind === kind);
                    return choices.length ? (
                      <optgroup key={kind} label={kind === 'performer' ? 'Performers' : 'Studios'}>
                        {choices.map((t: any) => (
                          <option key={t.id} value={t.id}>
                            {t.name + (kind === 'studio' && t.descendants ? ' (including sub-studios)' : '')}
                          </option>
                        ))}
                      </optgroup>
                    ) : null;
                  })}
                </select>
              </label>
            ),
            submit: (name: string, folder: string, next: FilterRule[]) =>
              saveView(name, true, folder, base.id, catalogFilters(next, draftFilters, []), next),
          }}
        />
      )}
      {editor != null && tracker && (
        <FilterEditor
          source={filterSource}
          currentName={activeView && title}
          rules={rules}
          focus={editor}
          apply={applyFilters}
          close={() => setEditor(null)}
        />
      )}
      {naming && (
        <NameDialog
          title={naming.mode === 'rename' ? 'Rename ' + (activeView ? 'view' : 'tracker') : 'Save view as'}
          initialName={naming.name}
          close={() => setNaming(null)}
          busy={busy}
          error={error}
          folders={naming.mode === 'save' ? folders : undefined}
          initialFolder={saveFolder()}
          submit={(name: string, folder: string) =>
            naming.mode === 'rename' ? rename(name) : saveView(name, true, folder)
          }
        />
      )}
      {leaveTarget && (
        <LeaveDialog
          resume={(saved) => {
            if (leaveTarget.create) {
              if (!saved) revertView();
              return beginView();
            }
            if (leaveTarget.resume) return leaveTarget.resume();
            selectTracker(leaveTarget.id, leaveTarget.view, true, leaveTarget.destination);
            if (leaveTarget.page) {
              setPage(leaveTarget.page);
              setPageSize(leaveTarget.pageSize);
            }
          }}
          close={() => setLeaveTarget(null)}
          save={() => saveView()}
          busy={busy}
          error={error}
        />
      )}
    </>
  );
}
