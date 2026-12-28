import { rpc } from '../api';
import { gql } from '@shared/requests';
import { useEffect, useState } from '@shared/stash';

// Completionist activity stays mounted while the sidebar is hidden.
export type CollectionJob = {
  id: string;
  kind: string;
  tracker?: string;
  status: string;
  processed: number;
  total?: number;
  touched: number;
  activity?: string;
  summary?: string;
  error?: string;
  eta_seconds?: number;
};
export const jobRunning = (j: CollectionJob) => j.status === 'queued' || j.status === 'running';
export const jobFinished = (j: CollectionJob) => j.status === 'done' || j.status === 'cancelled';
export const jobNames: Record<string, string> = {
  full: 'Refresh catalog',
  updates: 'Check subscriptions',
  new: 'Check for new scenes',
  sync: 'Sync library',
  whisparr: 'Sync wishlist to Whisparr',
  thumbnails: 'Cache thumbnails',
  rankings: 'Refresh rankings',
};
// Page-by-page progress should never invalidate the scene grid.
export function resultsRevision(jobs: CollectionJob[]) {
  return jobs
    .filter((j) => j.kind !== 'whisparr' && (!jobRunning(j) || j.kind === 'rankings'))
    .map((j) => [j.id, j.kind, jobRunning(j) ? 'active' : j.status].join('/'))
    .sort()
    .join(',');
}

export function useCollectionJobs(state: any, setState: any, busy: boolean, settings: string) {
  const [live, setLive] = useState(null as any);
  const baseline: CollectionJob[] | undefined = state?.jobs;
  const jobs: CollectionJob[] = live && live.base === baseline ? live.jobs : baseline || [];
  const polling = jobs.some(jobRunning);
  useEffect(
    function pollJobs() {
      if (!baseline || busy) return;
      const controller = new AbortController();
      const { signal } = controller;
      let inFlight = false;
      const check = async () => {
        if (inFlight || signal.aborted || document.visibilityState === 'hidden') return;
        inFlight = true;
        try {
          const next: CollectionJob[] = await rpc('jobs', {}, signal);
          if (signal.aborted) return;
          if (
            resultsRevision(next) !== resultsRevision(baseline) ||
            next.some((j) => j.kind !== 'whisparr' && !baseline.some((old) => old.id === j.id))
          ) {
            // A failed read leaves the old jobs in place for the next poll.
            const full = await rpc('dashboard', {}, signal);
            if (!signal.aborted) setState((prev: any) => (prev === state ? full : prev));
          } else {
            setLive((prev: any) =>
              prev?.base === baseline && JSON.stringify(prev.jobs) === JSON.stringify(next)
                ? prev
                : { base: baseline, jobs: next },
            );
          }
        } catch {
          /* A brief connection failure must not clear active jobs or the grid. */
        } finally {
          inFlight = false;
        }
      };
      const timer = polling || state?.refresh_hours ? setInterval(check, polling ? 2000 : 60000) : undefined;
      window.addEventListener?.('focus', check);
      document.addEventListener?.('visibilitychange', check);
      if (settings === 'activity' || settings === 'whisparr') check();
      return () => {
        controller.abort();
        if (timer !== undefined) clearInterval(timer);
        window.removeEventListener?.('focus', check);
        document.removeEventListener?.('visibilitychange', check);
      };
    },
    [state, polling, busy, settings],
  );
  return jobs;
}

export function useSceneCount(synced?: number | null) {
  const [observed, setObserved] = useState(
    null as { synced: number | null; count: number; latest?: string } | null,
  );
  useEffect(
    function pollSceneCount() {
      if (synced == null) return;
      const controller = new AbortController();
      let reading = false;
      const check = async () => {
        if (reading || document.visibilityState === 'hidden') return;
        reading = true;
        try {
          const { findScenes } = await gql(
            '{findScenes(filter:{per_page:1,sort:"updated_at",direction:DESC}){count scenes{updated_at}}}',
            {},
            controller.signal,
          );
          if (!controller.signal.aborted)
            setObserved(
              Number.isInteger(findScenes?.count)
                ? { synced, count: findScenes.count, latest: findScenes.scenes?.[0]?.updated_at }
                : null,
            );
        } catch {
          if (!controller.signal.aborted) setObserved(null);
        } finally {
          reading = false;
        }
      };
      check();
      window.addEventListener?.('focus', check);
      document.addEventListener?.('visibilitychange', check);
      return () => {
        controller.abort();
        window.removeEventListener?.('focus', check);
        document.removeEventListener?.('visibilitychange', check);
      };
    },
    [synced],
  );
  return observed && observed.synced === synced ? observed : null;
}

export function syncSuggestion(state: any, observed: ReturnType<typeof useSceneCount>, pending: boolean) {
  if (!state || state.quiesced || pending) return '';
  if (!state.library_synced) return 'Sync your library to see which scenes you already have.';
  if (!observed) return '';
  const { count, latest } = observed;
  if (state.library_scene_count === count) {
    return latest && state.library_latest && latest !== state.library_latest
      ? 'Scenes have changed in Stash. Sync to update your collection.'
      : '';
  }
  if (state.library_scene_count == null) return 'Sync to update your local scene count.';
  return (
    'Stash has ' +
    count.toLocaleString() +
    ' scenes. Last sync included ' +
    state.library_scene_count.toLocaleString() +
    '.'
  );
}
