import { useThemeRef } from '@shared/theme';
import { LibraryDialogs, LibraryPane, LibrarySidebar, libraryIcon } from '@shared/browser';
import { createElement, useState, useRef, useEffect } from '@shared/stash';
import { Activity, Jobs } from './activity/Activity';
import { jobFinished, jobRunning, syncSuggestion, useCollectionJobs, useSceneCount } from './activity/jobs';
import { AddTracker } from './AddTracker';
import { rpc } from './api';
import { icon } from './icons';
import { Details } from './scenes/Details';
import { SceneResults } from './scenes/SceneResults';
import { useScenes } from './scenes/useScenes';
import { useCollection } from './useCollection';
import { CollectionHeader } from './views/CollectionHeader';
import { ViewDialogs } from './views/ViewDialogs';
import { useViews } from './views/useViews';

export function App() {
  const theme = useThemeRef();
  const collection = useCollection();
  const {
    state,
    setState,
    trackerId,
    viewId,
    page,
    busy,
    error,
    setError,
    act,
    selectTracker,
    startJob,
    countError,
    retryCounts,
    retryLoad,
  } = collection;
  const [add, setAdd] = useState(false);
  const [activity, setActivity] = useState(false);
  const scenes = useScenes(collection);
  const { notice, setNotice, details, setDetails } = scenes;
  const views = useViews(collection, scenes.reviewRevision, () => setAdd(true));
  const { browser, addView, atHome, toast } = views;
  const [dismissedSync, dismissSync] = useState('');
  const localCount = useSceneCount(state?.library_synced);
  const mainRef = useRef(null);
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [trackerId, viewId, page]);
  const jobs = useCollectionJobs(state, setState, busy || browser.working, activity);
  if (!state)
    return (
      <div ref={theme} className="sc-app">
        <LibrarySidebar browser={browser} />
        <main className="sc-main">
          {error ? (
            <div className="alert alert-danger" role="alert">
              {'Could not load Completionist. ' + error}
              <button type="button" className="btn btn-secondary btn-sm" onClick={retryLoad}>
                Retry
              </button>
            </div>
          ) : (
            <p role="status">Loading collection…</p>
          )}
        </main>
      </div>
    );
  const activeJobs = jobs.filter((j) => !jobFinished(j));
  const syncing = activeJobs.some((j) => j.kind === 'sync');
  const importing = activeJobs.some((j) => j.tracker === trackerId && j.kind === 'full' && jobRunning(j));
  const suggestion = syncSuggestion(state, localCount, syncing);
  const sync = () => startJob('sync');
  const historyButton = (
    <button
      type="button"
      className="sc-history"
      title="Library activity and recent jobs"
      aria-label="Library activity and recent jobs"
      onClick={() => setActivity(true)}
    >
      {icon('history')}
    </button>
  );
  return (
    <div ref={theme} className={atHome ? 'sc-app sc-library' : 'sc-app'}>
      <LibrarySidebar browser={browser}>
        <div className="lb-footer">
          <Jobs jobs={activeJobs} act={act} trackers={state.trackers} busy={busy} />
          {state.counts_pending &&
            (countError ? (
              <div role="alert">
                {'Could not load counts. ' + countError}{' '}
                <button type="button" className="btn btn-secondary btn-sm" onClick={retryCounts}>
                  Retry
                </button>
              </div>
            ) : (
              <small className="text-muted" role="status">
                Loading counts…
              </small>
            ))}
          <div className="sc-sidebar-tools">
            {!!state.trackers.length && (
              <button type="button" className="sc-add-tracker" disabled={browser.locked} onClick={addView}>
                {libraryIcon('plus', 15)}Add view
              </button>
            )}
            <button
              type="button"
              className="sc-add-tracker"
              disabled={busy || state.quiesced}
              onClick={() => setAdd(true)}
            >
              {libraryIcon('plus', 15)}Add tracker
            </button>
            {historyButton}
          </div>
        </div>
      </LibrarySidebar>
      <main className="sc-main" ref={mainRef}>
        {!atHome && <CollectionHeader collection={collection} views={views} historyButton={historyButton} />}
        {suggestion && suggestion !== dismissedSync && (
          <div className="sc-sync-suggestion" role="status">
            {icon('sync')}
            <span>{suggestion}</span>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={sync}>
              Sync now
            </button>
            <button
              type="button"
              className="sc-icon-button"
              aria-label="Dismiss sync suggestion"
              title="Dismiss"
              onClick={() => dismissSync(suggestion)}
            >
              {icon('close')}
            </button>
          </div>
        )}
        {error && (
          <div className="alert alert-danger" role="alert">
            {error}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setError('')}>
              Dismiss
            </button>
          </div>
        )}
        {notice && (
          <div className="alert alert-info" role="status">
            {notice}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setNotice('')}>
              Dismiss
            </button>
          </div>
        )}
        {state.quiesced && (
          <div className="alert alert-warning">
            Prepared for removal. Background work is disabled.
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    'Permanently erase Completionist data and start over? Your Stash library is unaffected.',
                  )
                )
                  act(async () => {
                    await rpc('reset', { confirmed: true });
                    selectTracker('', undefined, true, {});
                  });
              }}
            >
              Reset Completionist
            </button>
          </div>
        )}
        {atHome && (
          <LibraryPane
            browser={browser}
            empty={
              !state.trackers.length && (
                <div className="sc-empty card">
                  <h2>Start with someone worth collecting.</h2>
                  <p>
                    Track a performer or studio from your library. Their catalog stays here for offline
                    browsing, with no changes to your Stash library.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={state.quiesced}
                    onClick={() => setAdd(true)}
                  >
                    + Add your first tracker
                  </button>
                </div>
              )
            }
          />
        )}

        {!atHome && (
          <SceneResults collection={collection} scenes={scenes} views={views} importing={importing} />
        )}
      </main>
      {toast && (
        <div className="sc-toast" role="status">
          {toast}
        </div>
      )}
      <LibraryDialogs browser={browser} />

      <ViewDialogs collection={collection} views={views} />
      {add && <AddTracker close={() => setAdd(false)} added={(id: string) => selectTracker(id)} act={act} />}
      {details && (
        <Details
          scene={details}
          source={state.sources.find((s: any) => s.id === details.source)}
          close={() => setDetails(null)}
        />
      )}
      {activity && (
        <Activity
          jobs={jobs}
          trackers={state.trackers}
          act={act}
          busy={busy}
          sync={sync}
          syncing={syncing}
          state={state}
          close={() => setActivity(false)}
        />
      )}
    </div>
  );
}
