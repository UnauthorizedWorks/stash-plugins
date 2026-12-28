import { useEffect, useRef, useState } from '@shared/stash';
import { gql } from '@shared/requests';
import { LOCAL_SCENES } from '../api';

const cacheLimit = 500;

export function useLocalCards(librarySynced: number, setNotice: (message: string) => void) {
  const cache = useRef(new Map<string, any>());
  const [locals, setLocals] = useState<Record<string, any>>({});
  useEffect(() => {
    cache.current.clear();
  }, [librarySynced]);

  async function loadLocalCards(scenes: any[], append: boolean, signal: AbortSignal) {
    const known: Record<string, any> = {};
    const missing = new Set<string>();
    for (const scene of scenes) {
      if (!scene.available) continue;
      const id = String(scene.local_ids[0]);
      if (cache.current.has(id)) known[id] = cache.current.get(id);
      else missing.add(id);
    }
    if (!append) {
      // Retain already rendered cards during a refresh, including those evicted from the page cache.
      setLocals((prev) => {
        const next = { ...known };
        for (const id of missing) if (prev[id]) next[id] = prev[id];
        return next;
      });
    } else if (Object.keys(known).length) setLocals((prev) => ({ ...prev, ...known }));

    const ids = [...missing].map(Number);
    try {
      for (let i = 0; i < ids.length; i += cacheLimit) {
        const batch = ids.slice(i, i + cacheLimit);
        const local = await gql(LOCAL_SCENES, { ids: batch, perPage: batch.length }, signal);
        if (signal.aborted) return;
        const cards = Object.fromEntries(local.findScenes.scenes.map((scene: any) => [scene.id, scene]));
        for (const [id, scene] of Object.entries(cards)) cache.current.set(id, scene);
        while (cache.current.size > cacheLimit) cache.current.delete(cache.current.keys().next().value);
        // Earlier batches can finish their native lookup after later ones.
        setLocals((prev) => ({ ...prev, ...cards }));
      }
    } catch (e: any) {
      if (!signal.aborted) setNotice('Native cards unavailable: ' + e.message);
    }
  }

  return { locals, loadLocalCards, clearLocalCards: () => setLocals({}) };
}
