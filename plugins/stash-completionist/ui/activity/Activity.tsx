import { rpc } from '../api';
import { Modal } from '../Modal';
import { jobFinished, jobNames, jobRunning, type CollectionJob } from './jobs';
import { date } from './time';
import { createElement } from '@shared/stash';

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
            {recent ? date(j.touched) : j.total ? j.processed + '/' + j.total : j.processed || ''}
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
        {j.error && <p className="sc-error">{j.error}</p>}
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

export function Activity({ jobs, trackers, act, busy, sync, syncing, state, close }: any) {
  const recent = jobs.filter(jobFinished).slice(0, 12);
  return (
    <Modal title="Library activity" className="sc-activity" close={close} iconClose>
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
          onClick={() => {
            close();
            sync();
          }}
        >
          {syncing ? 'Sync pending' : 'Sync now'}
        </button>
      </div>
      <Jobs
        jobs={jobs.filter((j: CollectionJob) => !jobFinished(j))}
        trackers={trackers}
        act={act}
        busy={busy}
      />
      {recent.length ? (
        <Jobs jobs={recent} trackers={trackers} recent />
      ) : (
        <p className="text-muted">No recent jobs.</p>
      )}
    </Modal>
  );
}
