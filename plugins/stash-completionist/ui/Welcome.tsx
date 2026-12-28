import { createElement, Fragment, useEffect, useState } from '@shared/stash';
import { useBrowserSetting } from '@shared/browser/settings';
import { libraryIcon } from '@shared/browser';
import { FilterDialog } from '@shared/filters/FilterDialog';
import { rpc } from './api';
import { icon } from './icons';
import type { Collection } from './useCollection';
import './welcome.css';

type Props = {
  collection: Collection;
  replay: boolean;
  close: () => void;
  add: () => void;
};

export function Welcome({ collection, replay, close, add }: Props) {
  const { state, selectTracker, busy, startJob, error } = collection;
  const [seen, remember] = useBrowserSetting('welcome', '');
  const [open, setOpen] = useState(
    !seen && !state.trackers.length && !state.library_synced && !state.jobs.length,
  );
  const [step, setStep] = useState(0);
  const [sources, setSources] = useState<any[] | null>(null);
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  const visible = (open || replay) && !state.quiesced;
  useEffect(
    function loadTourSources() {
      if (!visible) return;
      const controller = new AbortController();
      setFailed(false);
      setSources(null);
      rpc('sources', {}, controller.signal)
        .then((result) => {
          if (!controller.signal.aborted) {
            setSources(result);
            if (!collection.state.sources.length && result.length)
              collection.setState((current: any) => ({ ...current, sources: result }));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(true);
        });
      return () => controller.abort();
    },
    [visible, attempt],
  );

  if (!visible) return null;
  const finish = () => {
    remember('done');
    setOpen(false);
    setStep(0);
    close();
  };
  const synced = !!state.library_synced;
  const syncing = state.jobs.some((j: any) => j.kind === 'sync' && !['done', 'cancelled'].includes(j.status));
  const ready = !!sources?.length;
  return (
    <FilterDialog title={step ? 'Your first collection' : 'Welcome to Completionist'} compact close={finish}>
      <div className="vf-body sc-welcome">
        <div className="sc-tour-progress" aria-label={`Step ${step + 1} of 2`}>
          <span className="sc-filled" />
          <span className={step ? 'sc-filled' : ''} />
        </div>
        {step === 0 ? (
          <div aria-live="polite">
            <h3>See what’s missing</h3>
            <p>Compare your Stash library with a remote catalog. You can browse while the first sync runs.</p>
            <div className="sc-tour-line">
              {icon('compass')}
              <div>
                <strong>StashBox</strong>
                {failed
                  ? 'Couldn’t read Stash settings.'
                  : sources === null
                    ? 'Checking your sources…'
                    : ready
                      ? sources.map((s) => s.name).join(' · ')
                      : 'Add a StashBox endpoint and API key in Stash settings.'}
              </div>
            </div>
            {(failed || sources?.length === 0) && (
              <div className="sc-tour-actions">
                <a className="vf-btn" href="/settings" target="_blank" rel="noreferrer">
                  Open Stash settings
                </a>
                <button className="vf-btn" onClick={() => retry((n) => n + 1)}>
                  Check again
                </button>
              </div>
            )}
            <div className="sc-tour-line">
              {icon(synced ? 'check' : 'sync')}
              <div>
                <strong>Your library</strong>
                {synced
                  ? 'Synced with Stash.'
                  : syncing
                    ? 'Check sync progress in Library activity.'
                    : 'Match scenes using StashBox IDs. Sync reads your library and leaves your files and ratings alone.'}
              </div>
            </div>
            {error && <p role="alert">{error}</p>}
          </div>
        ) : (
          <div aria-live="polite">
            <h3>Pick where to start</h3>
            <p>
              Open Explore to browse new releases without following anyone. Use the heart to save a scene to
              Wishlisted.
            </p>
            <div className="sc-tour-line">
              {libraryIcon('scene', 20)}
              <div>
                <strong>Trackers</strong>Follow a performer or studio. Their releases appear in New from
                Trackers.
              </div>
            </div>
            <div className="sc-tour-line">
              {libraryIcon('filter', 20)}
              <div>
                <strong>Views</strong>Save a filtered list from a tracker, like scenes with a favorite
                co-star.
              </div>
            </div>
          </div>
        )}
        <div className="sc-tour-actions">
          <button type="button" className="vf-btn vf-quiet" onClick={step ? () => setStep(0) : finish}>
            {step ? 'Back' : 'Skip tour'}
          </button>
          {step ? (
            <>
              <button
                type="button"
                className="vf-btn"
                disabled={!ready}
                onClick={() => {
                  finish();
                  add();
                }}
              >
                Create tracker
              </button>
              <button
                type="button"
                className="vf-btn vf-primary"
                onClick={() => {
                  finish();
                  if (ready) selectTracker('@latest', undefined, false, {});
                }}
              >
                {ready ? 'Explore' : 'Done'}
              </button>
            </>
          ) : (
            <>
              {!synced && !syncing && ready && (
                <button type="button" className="vf-btn" onClick={() => setStep(1)}>
                  Sync later
                </button>
              )}
              <button
                type="button"
                disabled={busy || (!failed && !sources)}
                className="vf-btn vf-primary"
                onClick={() => {
                  if (!synced && !syncing && ready) void startJob('sync');
                  setStep(1);
                }}
              >
                {!synced && !syncing && ready ? 'Sync and continue' : 'Continue'}
              </button>
            </>
          )}
        </div>
      </div>
    </FilterDialog>
  );
}
