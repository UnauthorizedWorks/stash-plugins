import { performerCard, records, sceneCard, studioCard } from '../api';
import { errorText, imageOf, type Kind } from '../model';
import { useEffect, useMemo, useState } from '@shared/stash';

// Stash counts distinct play timestamps even when two scenes share a timestamp.
export function withPerformerPlays({ scenes, ...card }: any) {
  const plays = new Set<string>();
  for (const scene of scenes) for (const date of scene.play_history) plays.add(date);
  return { ...card, play_count: plays.size };
}

export function useItems(kind: Kind, ids: string[], full: boolean, sortField = '', upcoming: string[] = []) {
  // Only request linked scenes for the displayed performers when their play counts are needed.
  const withPlays = kind === 'performers' && sortField === 'play_count';
  const map = useMemo(() => new Map<string, any>(), [kind, full, withPlays]),
    [version, rerender] = useState(0),
    [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const [failedPreload, setFailedPreload] = useState('');
  const needed = ids.filter((id) => !map.has(id));
  const preload = !needed.length;
  const batch = preload ? upcoming.filter((id) => !map.has(id)) : needed.slice(0, 100);
  const key = batch.join(',');
  // Keep the request running if the same IDs become visible mid-preload.
  // After a failure only a foreground read of these IDs should retry.
  const blocked = preload && key === failedPreload;
  useEffect(() => {
    setError('');
    if (!key || blocked) return;
    const controller = new AbortController(),
      { signal } = controller;
    const fields = full
      ? { scenes: sceneCard, performers: performerCard, studios: studioCard }[kind] +
        (withPlays ? ' scenes{play_history}' : '')
      : kind === 'scenes'
        ? 'id title paths{screenshot}'
        : 'id name image_path';
    records(kind, batch, fields, signal)
      .then((rows) => {
        if (signal.aborted) return;
        for (const id of batch) map.set(id, { id, missing: true });
        for (const row of rows) {
          map.set(row.id, withPlays ? withPerformerPlays(row) : row);
          if (preload && imageOf(row)) {
            const image = new Image();
            image.fetchPriority = 'low';
            image.src = imageOf(row);
          }
        }
        const limit = Math.max(ids.length * 2, ids.length + upcoming.length, full ? 80 : 600);
        if (map.size > limit) {
          const wanted = new Set([...ids, ...upcoming]);
          for (const id of map.keys()) {
            if (!wanted.has(id)) map.delete(id);
            if (map.size <= limit) break;
          }
        }
        rerender((x: number) => x + 1);
      })
      .catch((e) => {
        if (signal.aborted) return;
        if (preload) setFailedPreload(key);
        else setError(errorText(e));
      });
    return () => controller.abort();
  }, [key, blocked, failedPreload, attempt, map]);
  return { map, error, retry: () => retry(attempt + 1), version };
}
