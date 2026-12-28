import { useLayoutEffect, useRef } from '@shared/stash';
import type { useSceneResults } from './useSceneResults';
import { type Position, writeMemory } from './sceneMemory';

// Store one card (or a collapsed section) relative to the toolbar. Its ID
// keeps the same scene in sight when the column count or card heights change.
function capture(main: HTMLElement, query: string, rows: number): Position {
  const top = main.scrollTop;
  const position: Position = { query, rows, top };
  const controls = main.querySelector('.sc-list-controls');
  if (!top || !controls) return position;
  const rect = controls.getBoundingClientRect();
  if (rect.top > main.getBoundingClientRect().top + 1) return position;
  const edge = rect.bottom;
  const items = main.querySelectorAll<HTMLElement>('[data-sc-anchor]');
  // Grid rows and section starts are in document order. Only measure the
  // handful of items needed to locate the first row below the pinned controls.
  let low = 0,
    high = items.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (items[mid].getBoundingClientRect().top < edge) low = mid + 1;
    else high = mid;
  }
  const item = items[Math.min(low, items.length - 1)];
  if (item) {
    position.anchor = item.dataset.scAnchor;
    position.offset = item.getBoundingClientRect().top - edge;
  }
  return position;
}

function align(main: HTMLElement, saved: Position) {
  if (typeof saved.anchor !== 'string' || !Number.isFinite(saved.offset)) return;
  const item = main.querySelector<HTMLElement>('[data-sc-anchor="' + CSS.escape(saved.anchor) + '"]');
  const controls = main.querySelector('.sc-list-controls');
  if (item && controls) {
    main.scrollTop +=
      item.getBoundingClientRect().top - controls.getBoundingClientRect().bottom - saved.offset;
  }
}

export function useScenePosition(
  {
    key,
    query,
    start,
    ready,
    rows,
    settings,
    reset,
    folds,
    locals,
  }: ReturnType<typeof useSceneResults>['position'],
  sidebarHidden: boolean,
) {
  const mainRef = useRef<HTMLElement>(null);
  const snapshot = useRef<Position>();

  // Folding can briefly shrink the grid until replacement rows arrive.
  // Measure the final layout before native cards can reapply that temporary
  // offset. On a view switch the previous snapshot is already detached.
  useLayoutEffect(() => {
    if (snapshot.current && mainRef.current) snapshot.current = capture(mainRef.current, query, rows);
  }, [folds]);

  useLayoutEffect(
    function rememberScenePosition() {
      const main = mainRef.current;
      if (!main) return;
      if (!ready || settings) {
        main.scrollTop = 0;
        return;
      }

      main.scrollTop = start?.top || 0;
      snapshot.current = { ...start, query, top: main.scrollTop, rows };

      // Keep the offset synchronously, but measure only when scrolling stops.
      // The outgoing grid can already be gone when React runs cleanup.
      let timer: ReturnType<typeof setTimeout>;
      function save() {
        clearTimeout(timer);
        const position = snapshot.current;
        writeMemory(key, position.top > 0 ? position : null);
      }
      function settled() {
        snapshot.current = capture(main, query, snapshot.current.rows);
        save();
      }
      function scroll() {
        const top = main.scrollTop;
        if (snapshot.current.top !== top) snapshot.current = { query, top, rows: snapshot.current.rows };
        clearTimeout(timer);
        timer = setTimeout(settled, 180);
      }
      main.addEventListener('scroll', scroll, { passive: true });
      main.addEventListener('scrollend', settled);
      window.addEventListener('pagehide', settled);
      return () => {
        main.removeEventListener('scroll', scroll);
        main.removeEventListener('scrollend', settled);
        window.removeEventListener('pagehide', settled);
        save();
        snapshot.current = undefined;
      };
    },
    [ready, settings, key, query],
  );

  useLayoutEffect(
    function trackSceneRows() {
      if (snapshot.current) snapshot.current.rows = rows;
    },
    [rows],
  );

  // Opening the sidebar can change the number of columns. Native Stash
  // cards can also arrive after the initial grid and change row heights.
  useLayoutEffect(() => {
    const main = mainRef.current;
    const saved = snapshot.current;
    if (main && saved?.anchor) {
      align(main, saved);
      saved.top = main.scrollTop;
    }
  }, [ready, settings, key, query, sidebarHidden, locals]);

  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [reset]);

  return mainRef;
}
