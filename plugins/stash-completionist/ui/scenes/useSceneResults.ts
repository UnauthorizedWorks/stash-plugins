import { useEffect, useMemo, useRef, useState } from '@shared/stash';
import { loadCollection } from '../api';
import { filterSignature } from '../views/catalogFilters';
import { groupingSignature } from '../views/navigation';
import { readPosition, sceneScope } from './sceneMemory';
import { useGroupFolds, type SceneGroup } from './useGroupFolds';
import { useLocalCards } from './useLocalCards';
import type { Collection } from '../useCollection';

type Results = {
  scenes: any[];
  groups?: SceneGroup[];
  row_count?: number;
  row_total?: number;
  total: number;
  counters: { k: number; m: number; n: number; total?: number };
};

const empty: Results = { scenes: [], total: 0, counters: { k: 0, m: 0, n: 0 } };
const batchSize = 40;

// Requests use page numbers, so each chunk must divide its starting offset.
// Only a refresh of a long list needs multiple reads. Offsets and lengths
// are multiples of batchSize, which always fits the final chunk.
function rangeSize(start: number, remaining: number) {
  const size = Math.min(remaining, 1000);
  if (start % size === 0) return size;
  return remaining >= 200 && start % 200 === 0 ? 200 : batchSize;
}

export function useSceneResults(
  collection: Collection,
  reviewSequence: { current: number },
  reviewRevision: number,
  setNotice: (message: string) => void,
) {
  const { state, trackerId, revision, sort, grouping, filters, settings, setLoadingScenes } = collection;
  const scope = sceneScope(collection);
  const folds = useGroupFolds(scope);
  const [result, setResult] = useState<Results>(empty);
  const { locals, loadLocalCards, clearLocalCards } = useLocalCards(state?.library_synced, setNotice);
  const [sceneError, setSceneError] = useState('');
  const [sceneAttempt, setSceneAttempt] = useState(0);
  const [direction, setDirection] = useState('desc');
  useEffect(() => {
    if (collection.recent) setDirection('desc');
  }, [collection.recent]);
  const [loadMore, setLoadMore] = useState<() => void>(null);
  const displayed = useRef('');
  const displayedFolds = useRef(folds.spec);
  const displayedReset = useRef(folds.reset);
  const request = useRef(0);
  const queryKey = useMemo(
    () => JSON.stringify([scope, filterSignature(filters), sort, direction, groupingSignature(grouping)]),
    [scope, filters, sort, direction, grouping],
  );
  const key = scope + '.position';
  const savedPosition = useMemo(
    () => (settings ? undefined : readPosition(key, queryKey)),
    [key, queryKey, settings],
  );

  useEffect(
    function browseScenes() {
      const seq = ++request.current;
      setLoadMore(null);
      if (!state || !trackerId || settings || collection.exploring) {
        if ((!trackerId || collection.exploring) && displayed.current) {
          displayed.current = '';
          setResult(empty);
          clearLocalCards();
        }
        return;
      }
      const sameQuery = displayed.current === queryKey;
      const controller = new AbortController();
      let cancel: (() => void) | undefined;
      const args = {
        tracker: trackerId,
        filters,
        sort,
        direction,
        include_facets: false,
        ...(grouping && {
          group_by: grouping.kind,
          ...(folds.spec && { folds: folds.spec }),
          [grouping.kind + '_search']: grouping.search,
          [grouping.kind + '_only']: grouping.only,
          ...(grouping.genders?.length && { coappearance_genders: grouping.genders }),
        }),
      };

      function apply(rows: Results, offset = 0) {
        displayed.current = queryKey;
        displayedFolds.current = folds.spec;
        displayedReset.current = folds.reset;
        const count = rows.row_count ?? rows.scenes.length;
        const end = offset + count;
        setResult((prev) =>
          offset
            ? {
                ...rows,
                scenes: prev.scenes.concat(rows.scenes),
                groups: rows.groups && (prev.groups || []).concat(rows.groups),
                row_count: end,
              }
            : rows,
        );
        if (count && end < (rows.row_total ?? rows.total) && end % batchSize === 0) offerBatch(end);
        setLoadingScenes(false);
        loadLocalCards(rows.scenes, offset > 0, controller.signal);
      }

      function offerBatch(offset: number) {
        // Ignore repeated intersections and callbacks queued before a query change.
        let used = false;
        setLoadMore(() => () => {
          if (used || seq !== request.current) return;
          used = true;
          setLoadMore(null);
          setSceneError('');
          setLoadingScenes(true);
          load(offset, batchSize);
        });
      }

      function load(offset: number, count: number) {
        const version = reviewSequence.current;
        const rows: any[] = [];
        const groups: SceneGroup[] = [];
        let loaded = 0;
        function read() {
          // A refresh after a review or sync replaces the loaded range in place.
          const start = offset + loaded;
          const size = rangeSize(start, count - loaded);
          cancel = loadCollection(
            'browse',
            { ...args, page: start / size + 1, page_size: size },
            (data: Results) => {
              if (seq !== request.current || version !== reviewSequence.current) return;
              const received = data.row_count ?? data.scenes.length;
              loaded += received;
              rows.push(...data.scenes);
              if (data.groups) groups.push(...data.groups);
              if (received === size && loaded < count && offset + loaded < (data.row_total ?? data.total))
                read();
              else apply({ ...data, scenes: rows, groups: data.groups && groups, row_count: loaded }, offset);
            },
            (message) => {
              if (seq !== request.current) return;
              setSceneError(message);
              if (offset) offerBatch(offset);
              setLoadingScenes(false);
            },
          );
        }
        read();
      }

      setSceneError('');
      if (!sameQuery) {
        displayed.current = '';
        setLoadingScenes(true);
        setResult(empty);
        clearLocalCards();
      }
      const changedAll = displayedReset.current !== folds.reset;
      const loaded = !sameQuery
        ? savedPosition?.rows || 0
        : changedAll
          ? 0
          : (result.row_count ?? result.scenes.length);
      load(0, Math.max(1, Math.ceil(loaded / batchSize)) * batchSize);
      return () => {
        request.current++;
        controller.abort();
        cancel?.();
      };
    },
    [!!state, !!settings, queryKey, folds.spec, folds.reset, revision, reviewRevision, sceneAttempt],
  );

  return {
    result,
    setResult,
    locals,
    folds,
    position: {
      key,
      query: queryKey,
      start: savedPosition,
      settings,
      ready: displayed.current === queryKey,
      rows: result.row_count ?? result.scenes.length,
      reset: folds.reset,
      folds: displayedFolds.current,
      locals,
    },
    direction,
    setDirection,
    sceneError,
    loadMore,
    retryScenes:
      loadMore ||
      (() => {
        setLoadingScenes(true);
        setSceneAttempt((n) => n + 1);
      }),
  };
}
