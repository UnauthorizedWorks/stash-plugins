import { createElement, useEffect, useRef, useState, useMemo } from '@shared/stash';
import { useNativeCard } from '@shared/cards';
import { rpc } from '../api';
import { useSceneResults } from './useSceneResults';
import type { Collection } from '../useCollection';
import { SceneCard } from './SceneCard';
import { GroupedGrid } from './GroupedGrid';

export type Scenes = ReturnType<typeof useScenes>;

export function useScenes(collection: Collection) {
  const { state, trackerId, tracker, wishlist, recent, filters, selected, setSelected, setError, refresh } =
    collection;
  const [optimistic, setOptimistic] = useState<Record<string, string>>({});
  const [details, setDetails] = useState(null);
  const [notice, setNotice] = useState('');
  const native = useNativeCard('SceneCard');
  const reviewQueue = useRef(Promise.resolve()),
    pendingReviews = useRef(0),
    reviewSequence = useRef(0),
    reviewVersions = useRef({} as any),
    reviewTimer = useRef(null);
  const [reviewRevision, setReviewRevision] = useState(0);
  const { result, setResult, locals, folds, ...browse } = useSceneResults(
    collection,
    reviewSequence,
    reviewRevision,
    setNotice,
  );
  const globalView = wishlist || recent;
  const sceneKey = (scene: any) => (globalView ? `${scene.source}:${scene.id}` : scene.id);

  useEffect(() => () => clearTimeout(reviewTimer.current), []);
  const review = useMemo(
    () => (preference: string, ids: string[]) => {
      const version = ++reviewSequence.current,
        source = tracker?.source;
      const items = globalView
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
          for (let offset = 0; offset < ids.length; offset += 500) {
            const result = await rpc(
              globalView ? 'review_wishlist' : 'review',
              globalView
                ? { items: items.slice(offset, offset + 500), preference }
                : { tracker: trackerId, filters, ids: ids.slice(offset, offset + 500), preference },
            );
            if (result.warning) setNotice(result.warning);
          }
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
                .catch((e: any) => setError(e.message))
                .finally(() => setReviewRevision((n: number) => n + 1));
            }, 250);
        }
      });
    },
    [trackerId, tracker?.source, filters],
  );
  const first = result.scenes[0];
  const groupKind = first?.studio_group
    ? 'studio'
    : first?.coappearance_group
      ? 'coappearance'
      : collection.grouping?.kind;
  const groupedSources = groupKind && state?.sources;
  const grid = useMemo(() => {
    const checked = new Set(selected);
    function card(s: any) {
      const key = `${s.source}:${s.id}`,
        id = sceneKey(s),
        preference = optimistic[key];
      return (
        <SceneCard
          key={key}
          id={id}
          scene={preference && !s.available ? { ...s, preference, status: preference } : s}
          local={locals[s.local_ids[0]]}
          native={native}
          selected={checked.has(id)}
          setSelected={setSelected}
          review={review}
          setDetails={setDetails}
          setNotice={setNotice}
        />
      );
    }
    if (groupedSources)
      return (
        <GroupedGrid result={result} sources={groupedSources} card={card} kind={groupKind} folds={folds} />
      );
    return <div className="sc-grid">{result.scenes.map(card)}</div>;
  }, [result, selected, locals, native, optimistic, review, groupedSources, groupKind, folds]);

  return {
    result,
    ...browse,
    folds,
    grid,
    sceneKey,
    review,
    reviewRevision,
    details,
    setDetails,
    notice,
    setNotice,
  };
}
