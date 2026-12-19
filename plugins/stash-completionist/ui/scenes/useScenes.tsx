import { createElement, useEffect, useRef, useState, useMemo } from '@shared/stash';
import { useNativeCard } from '@shared/cards';
import { gql } from '@shared/requests';
import { loadCollection, rpc, LOCAL_SCENES } from '../api';
import type { Collection } from '../useCollection';
import { SceneCard } from './SceneCard';

export type Scenes = ReturnType<typeof useScenes>;

export function useScenes(collection: Collection) {
  const {
    state,
    trackerId,
    tracker,
    wishlist,
    revision,
    page,
    pageSize,
    sort,
    filters,
    selected,
    setSelected,
    setError,
    setLoadingScenes,
    refresh,
  } = collection;
  const [result, setResult] = useState({ scenes: [], total: 0, counters: { k: 0, m: 0, n: 0 } });
  const [locals, setLocals] = useState({});
  const [optimistic, setOptimistic] = useState<Record<string, string>>({});
  const [sceneError, setSceneError] = useState('');
  const [sceneAttempt, setSceneAttempt] = useState(0);
  const [details, setDetails] = useState(null);
  const [notice, setNotice] = useState('');
  const native = useNativeCard('SceneCard');
  const reviewQueue = useRef(Promise.resolve()),
    pendingReviews = useRef(0),
    reviewSequence = useRef(0),
    reviewVersions = useRef({} as any),
    reviewTimer = useRef(null);
  const pageCache = useRef(new Map()),
    nativeCache = useRef(new Map());
  const [reviewRevision, setReviewRevision] = useState(0);
  const displayedPage = useRef('');
  const [direction, setDirection] = useState('desc');
  const request = useRef(0);
  const sceneKey = (scene: any) => (wishlist ? `${scene.source}:${scene.id}` : scene.id);

  useEffect(() => () => clearTimeout(reviewTimer.current), []);
  useEffect(() => {
    pageCache.current.clear();
  }, [revision, reviewRevision]);
  useEffect(() => {
    nativeCache.current.clear();
  }, [state?.library_synced]);
  useEffect(
    function browseScenes() {
      const seq = ++request.current,
        version = reviewSequence.current;
      if (!state || !trackerId) return;
      setSceneError('');
      const key = JSON.stringify([trackerId, filters, page, pageSize, sort, direction]);
      const samePage = displayedPage.current === key;
      const controller = new AbortController();
      const apply = async (r: any) => {
        if (seq !== request.current) return;
        displayedPage.current = key;
        setResult(r);
        setLoadingScenes(false);
        const known: any = {},
          missing = new Set<string>();
        for (const s of r.scenes)
          if (s.available) {
            const id = String(s.local_ids[0]);
            if (nativeCache.current.has(id)) known[id] = nativeCache.current.get(id);
            else missing.add(id);
          }
        if (!samePage || !missing.size) setLocals(known);
        if (missing.size) {
          try {
            const local = await gql(
              LOCAL_SCENES,
              { ids: [...missing].map(Number), perPage: missing.size },
              controller.signal,
            );
            if (seq !== request.current) return;
            for (const scene of local.findScenes.scenes) nativeCache.current.set(String(scene.id), scene);
            while (nativeCache.current.size > 500)
              nativeCache.current.delete(nativeCache.current.keys().next().value);
            setLocals({
              ...known,
              ...Object.fromEntries(local.findScenes.scenes.map((scene: any) => [scene.id, scene])),
            });
          } catch (e: any) {
            if (seq === request.current) setNotice('Native cards unavailable: ' + e.message);
          }
        }
      };
      let cancel: (() => void) | undefined;
      const cached = pageCache.current.get(key);
      if (cached) {
        apply(cached);
      } else {
        if (!samePage) {
          displayedPage.current = '';
          setLoadingScenes(true);
          setResult({ scenes: [], total: 0, counters: { k: 0, m: 0, n: 0 } });
        }
        cancel = loadCollection(
          'browse',
          { tracker: trackerId, filters, page, sort, direction, page_size: pageSize, include_facets: false },
          (r) => {
            if (seq !== request.current || version !== reviewSequence.current) return;
            pageCache.current.set(key, r);
            while (pageCache.current.size > 20)
              pageCache.current.delete(pageCache.current.keys().next().value);
            return apply(r);
          },
          (message) => {
            if (seq === request.current) {
              setSceneError(message);
              setLoadingScenes(false);
            }
          },
        );
      }
      return () => {
        request.current++;
        controller.abort();
        cancel?.();
      };
    },
    [
      !!state,
      trackerId,
      JSON.stringify(filters),
      page,
      pageSize,
      sort,
      direction,
      revision,
      reviewRevision,
      sceneAttempt,
    ],
  );
  const review = useMemo(
    () => (preference: string, ids: string[]) => {
      pageCache.current.clear();
      const version = ++reviewSequence.current,
        source = tracker?.source;
      const items = wishlist
        ? ids.map((key) => {
            const split = key.indexOf(':');
            return { source: key.slice(0, split), id: key.slice(split + 1) };
          })
        : ids.map((id) => ({ source, id }));
      const keys = new Set<string>(items.map((item: any) => `${item.source}:${item.id}`));
      keys.forEach((key) => (reviewVersions.current[key] = version));
      setOptimistic((o: any) => ({ ...o, ...Object.fromEntries([...keys].map((key) => [key, preference])) }));
      pendingReviews.current++;
      clearTimeout(reviewTimer.current);
      // Serialize saves, so repeated toggles cannot reach the backend out of order.
      reviewQueue.current = reviewQueue.current.then(async () => {
        try {
          for (let offset = 0; offset < ids.length; offset += 500)
            await rpc(
              wishlist ? 'review_wishlist' : 'review',
              wishlist
                ? { items: items.slice(offset, offset + 500), preference }
                : { tracker: trackerId, filters, ids: ids.slice(offset, offset + 500), preference },
            );
          setResult((r: any) => ({
            ...r,
            scenes: r.scenes.map((scene: any) =>
              keys.has(`${scene.source}:${scene.id}`) && !scene.available
                ? { ...scene, preference, status: preference }
                : scene,
            ),
          }));
        } catch (e: any) {
          setError('Could not save review: ' + e.message);
        } finally {
          setOptimistic((o: any) => {
            const next = { ...o };
            keys.forEach((key) => {
              if (reviewVersions.current[key] === version) delete next[key];
            });
            return next;
          });
          pendingReviews.current--;
          if (!pendingReviews.current)
            reviewTimer.current = setTimeout(() => {
              refresh()
                .then(() => setReviewRevision((n: number) => n + 1))
                .catch((e: any) => setError(e.message));
            }, 250);
        }
      });
    },
    [trackerId, tracker?.source, filters],
  );
  const grid = useMemo(() => {
    const checked = new Set(selected);
    return (
      <div className="sc-grid">
        {result.scenes.map((s: any) => {
          const key = `${s.source}:${s.id}`,
            id = sceneKey(s),
            preference = optimistic[key];
          return (
            <SceneCard
              key={key}
              id={id}
              scene={preference && !s.available ? { ...s, preference, status: preference } : s}
              local={(locals as any)[s.local_ids[0]]}
              native={native}
              selected={checked.has(id)}
              setSelected={setSelected}
              review={review}
              setDetails={setDetails}
              setNotice={setNotice}
            />
          );
        })}
      </div>
    );
  }, [result.scenes, selected, locals, native, optimistic, review]);

  return {
    result,
    sceneError,
    direction,
    setDirection,
    grid,
    sceneKey,
    review,
    reviewRevision,
    details,
    setDetails,
    notice,
    setNotice,
    retryScenes: () => {
      setLoadingScenes(true);
      setSceneAttempt((n) => n + 1);
    },
  };
}
