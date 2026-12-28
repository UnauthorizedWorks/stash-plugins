import { useThemeRef } from '@shared/theme';
import { LibraryDialogs, LibraryPane, LibrarySidebar, libraryIcon } from '@shared/browser';
import { createElement, useState } from '@shared/stash';
import { Jobs } from './activity/Activity';
import { jobFinished, jobRunning, syncSuggestion, useCollectionJobs, useSceneCount } from './activity/jobs';
import { Welcome } from './Welcome';
import { AddTracker } from './AddTracker';
import { rpc } from './api';
import { icon, SettingsIcon } from './icons';
import { BackToTop } from './scenes/BackToTop';
import { Details } from './scenes/Details';
import { SceneResults } from './scenes/SceneResults';
import { useScenePosition } from './scenes/useScenePosition';
import { useScenes } from './scenes/useScenes';
import { Settings } from './settings/Settings';
import { useCollection } from './useCollection';
import { Explorer } from './explore/Explorer';
import { CollectionHeader } from './views/CollectionHeader';
import { AddDialog } from './views/AddDialog';
import { ViewDialogs } from './views/ViewDialogs';
import { useViews } from './views/useViews';

export function App() {
  const theme = useThemeRef();
  const collection = useCollection();
  const {
    state,
    setState,
    settings,
    setSettings,
    trackerId,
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
  const [add, setAdd] = useState<'choose' | 'tracker' | null>(null);
  const scenes = useScenes(collection);
  const { notice, setNotice, details, setDetails } = scenes;
  const views = useViews(collection, scenes.reviewRevision, () => setAdd('tracker'));
  const { browser, addView, atHome, toast } = views;
  const mainRef = useScenePosition(scenes.position, browser.hidden);
  const [dismissedSync, dismissSync] = useState('');
  const localCount = useSceneCount(state?.library_synced);
  const jobs = useCollectionJobs(state, setState, busy || browser.working, settings);
  const [tour, setTour] = useState(false);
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
  const openSettings = (section: 'catalog' | 'whisparr' = 'catalog') => {
    if (window.innerWidth <= 720) browser.setCollapsed('true');
    setSettings(section);
  };
  return (
    <div
      ref={theme}
      className={atHome && !settings ? 'sc-app sc-library' : 'sc-app'}
      data-counter-format={collection.counterFormat}
    >
      <LibrarySidebar browser={browser}>
        <div className="lb-footer">
          {settings !== 'activity' && (
            <Jobs jobs={activeJobs} act={act} trackers={state.trackers} busy={busy} />
          )}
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
            <button
              type="button"
              className="sc-add"
              disabled={browser.locked || state.quiesced}
              onClick={() => setAdd('choose')}
            >
              {libraryIcon('plus', 17)}Create
            </button>
            <button
              type="button"
              className="sc-settings-button"
              title="Completionist settings"
              aria-label="Completionist settings"
              aria-pressed={!!settings}
              onClick={settings ? () => setSettings('') : () => openSettings()}
            >
              <SettingsIcon />
            </button>
          </div>
        </div>
      </LibrarySidebar>
      <main className="sc-main" ref={mainRef} tabIndex={-1}>
        {settings && (
          <Settings
            replay={() => setTour(true)}
            collection={collection}
            genders={views.genders}
            expand={browser.expand}
            jobs={jobs}
            syncing={syncing}
          />
        )}
        {!settings && !atHome && !collection.exploring && (
          <CollectionHeader
            collection={collection}
            views={views}
            openSettings={() => openSettings('whisparr')}
          />
        )}
        {!settings && suggestion && suggestion !== dismissedSync && (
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
        {!settings && notice && (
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
        {!settings && atHome && (
          <LibraryPane
            browser={browser}
            empty={
              !state.trackers.length &&
              (collection.path.tab === 'trackers' || !state.sources.length) && (
                <div className="sc-empty card">
                  <h2>Start with someone worth collecting.</h2>
                  <p>Follow a performer or studio from Stash or search a remote catalog.</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={state.quiesced}
                    onClick={() => setAdd('tracker')}
                  >
                    + Add your first tracker
                  </button>
                </div>
              )
            }
          />
        )}

        {!settings &&
          (collection.exploring ? (
            <Explorer
              key={trackerId}
              collection={collection}
              views={views}
              main={mainRef}
              historyButton={
                <button
                  type="button"
                  className="sc-settings-button"
                  aria-label="Library activity"
                  onClick={() => setSettings('activity')}
                >
                  {icon('history')}
                </button>
              }
            />
          ) : (
            !atHome && (
              <SceneResults collection={collection} scenes={scenes} views={views} importing={importing} />
            )
          ))}
        {!settings && !atHome && (!!scenes.position.rows || collection.exploring) && (
          <BackToTop mainRef={mainRef} />
        )}
      </main>
      {toast && (
        <div className="sc-toast" role="status">
          {toast}
        </div>
      )}
      <LibraryDialogs browser={browser} />
      {((atHome && !settings) || tour) && (
        <Welcome
          collection={collection}
          replay={tour}
          close={() => setTour(false)}
          add={() => setAdd('tracker')}
        />
      )}

      <ViewDialogs collection={collection} views={views} />
      {add === 'choose' && (
        <AddDialog
          close={() => setAdd(null)}
          addTracker={() => setAdd('tracker')}
          hasTrackers={!!state.trackers.length}
          addView={() => {
            setAdd(null);
            addView();
          }}
        />
      )}
      {add === 'tracker' && (
        <AddTracker
          close={() => setAdd(null)}
          added={(id: string, warning?: string) => {
            selectTracker(id);
            if (warning) setNotice(warning);
          }}
          act={act}
        />
      )}
      {details && (
        <Details
          scene={details}
          showMatches={collection.recent}
          source={state.sources.find((s: any) => s.id === details.source)}
          close={() => setDetails(null)}
        />
      )}
    </div>
  );
}
