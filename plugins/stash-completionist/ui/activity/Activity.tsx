import { rpc } from '../api';
import { ratio } from '../Ratio';
import type { Collection } from '../useCollection';
import { jobFinished, jobNames, jobRunning, type CollectionJob } from './jobs';
import { date } from './time';
import { createElement, useEffect, useState } from '@shared/stash';

export function Jobs({ jobs, trackers, act, busy, recent = false }: any) {
  if (!jobs.length) return null;
  const duration = (seconds: number) =>
    seconds < 60
      ? 'under a minute'
      : seconds < 3600
        ? Math.ceil(seconds / 60) + ' min'
        : Math.floor(seconds / 3600) + 'h ' + Math.ceil((seconds % 3600) / 60) + 'm';
  function row(j: CollectionJob) {
    const name = trackers.find((t: any) => t.id === j.tracker)?.name;
    const control = (label: string, action: string) => (
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={busy}
        onClick={() => act(() => rpc('control_job', { id: j.id, action }))}
      >
        {label}
      </button>
    );
    const running = jobRunning(j);
    return (
      <div className="sc-job" key={j.id}>
        <div className="sc-job-heading">
          <strong>{name || jobNames[j.kind]}</strong>
          <small>
            {recent ? date(j.touched) : j.total ? ratio(j.processed, j.total) : j.processed || ''}
          </small>
        </div>
        <small>
          {[
            name && jobNames[j.kind],
            recent ? (j.status === 'done' ? 'Completed' : 'Cancelled') : j.activity || j.status,
          ]
            .filter(Boolean)
            .join(', ')}
        </small>
        {j.summary && <small>{j.summary}</small>}
        {running && (
          <progress
            aria-label={jobNames[j.kind]}
            max={j.total || 1}
            value={j.total ? j.processed : undefined}
          />
        )}
        {running && j.eta_seconds != null && (
          <small>
            {'About '}
            {duration(j.eta_seconds)}
            {' left'}
          </small>
        )}
        {j.error && (
          <p className="sc-error">
            {j.error}
            {/HTTP (401|403)\b/.test(j.error) &&
              (j.kind === 'whisparr'
                ? ' Check your Whisparr credentials before retrying.'
                : ' Check the source API key in Stash settings before retrying.')}
            {/HTTP 0\b/.test(j.error) && ' Check the server connection, then retry.'}
          </p>
        )}
        {!recent && (
          <div className="sc-toolbar">
            {running && control('Pause', 'pause')}
            {control(running ? 'Recover' : 'Resume', 'resume')}
            {control('Cancel', 'cancel')}
          </div>
        )}
      </div>
    );
  }
  return (
    <section className="sc-jobs">
      <h3>{recent ? 'Recent jobs' : 'Background jobs'}</h3>
      {jobs.map(row)}
    </section>
  );
}

export function Activity({
  collection,
  jobs,
  syncing,
}: {
  collection: Collection;
  jobs: CollectionJob[];
  syncing: boolean;
}) {
  const { state, act, busy, startJob } = collection;
  const refreshed = state.trackers.filter((t: any) => t.complete).map((t: any) => t.refreshed || 0);
  const last = Math.max(0, ...refreshed);
  const due = refreshed.length ? Math.min(...refreshed) + state.refresh_hours * 3600 : 0;
  const recent = jobs.filter(jobFinished).slice(0, 12);
  const [limits, setLimits] = useState(state.sources);
  useEffect(() => {
    const controller = new AbortController();
    rpc('limits', {}, controller.signal)
      .then(setLimits)
      .catch(() => {});
    return () => controller.abort();
  }, [state.jobs]);
  return (
    <div className="sc-activity">
      <div className="sc-sync-status">
        <div>
          <strong>Local library</strong>
          <small>
            {state.library_synced ? 'Synced ' + date(state.library_synced) : 'Never synced'}
            {state.library_scene_count != null
              ? ', ' + state.library_scene_count.toLocaleString() + ' scenes'
              : ''}
          </small>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={syncing || busy || state.quiesced}
          onClick={() => startJob('sync')}
        >
          {syncing ? 'Sync pending' : 'Sync now'}
        </button>
      </div>
      <div className="sc-sync-status">
        <div>
          <strong>Remote checks</strong>
          <small>
            {state.refresh_hours
              ? 'Every ' +
                state.refresh_hours +
                (state.refresh_hours === 1 ? ' hour' : ' hours') +
                (state.refresh_mode === 'visits' ? ' during authenticated visits only' : '')
              : 'Off'}{' '}
            · Up to 20 requests/min per source
          </small>
          {last > 0 && <small>Last successful check {date(last)}</small>}
          {!!due && !!state.refresh_hours && (
            <small>
              Next tracker due {due * 1000 <= Date.now() ? 'now' : new Date(due * 1000).toLocaleString()}
            </small>
          )}
          {limits
            .filter((s: any) => s.rate < 20 || s.retry_at > Date.now() / 1000)
            .map((s: any) => (
              <small key={s.id}>
                {s.name}
                {s.rate < 20 && ' · ' + s.rate + ' requests/min'}
                {s.retry_at > Date.now() / 1000 &&
                  ' · Paused until ' + new Date(s.retry_at * 1000).toLocaleString()}
              </small>
            ))}
        </div>
      </div>
      <Jobs jobs={jobs.filter((j) => !jobFinished(j))} trackers={state.trackers} act={act} busy={busy} />
      {recent.length ? (
        <Jobs jobs={recent} trackers={state.trackers} recent />
      ) : (
        <p className="text-muted">No recent jobs.</p>
      )}
    </div>
  );
}
