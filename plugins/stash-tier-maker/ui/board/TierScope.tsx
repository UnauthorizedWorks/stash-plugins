import { createElement, useLayoutEffect, useRef } from '@shared/stash';
import type { layout } from './layout';
import type { BoardViewport } from './useBoardViewport';
import { targetTop } from './useRankJump';

type Grid = ReturnType<typeof layout>;

// A narrow list can expand to thousands of positions. Keep the nearest
// matching item in view instead of reusing a pixel offset from the other grid.
export function nearestMatch(grid: Grid, matches: Set<string>, size: number, middle: number) {
  let closest: string | undefined;
  let distance = Infinity;
  for (const row of grid) {
    for (let i = 0; i < row.ids.length; i++) {
      const y = row.y + (Math.floor(i / row.columns) + 0.5) * size;
      if (y > middle + distance) return closest;
      if (Math.abs(y - middle) < distance && matches.has(row.ids[i])) {
        distance = Math.abs(y - middle);
        closest = row.ids[i];
      }
    }
  }
  return closest;
}

export function TierScope({
  grid,
  matches,
  viewport,
}: {
  grid: Grid;
  matches: Set<string>;
  viewport: BoardViewport;
}) {
  const { pane, full, setFull, size, dim } = viewport;
  const anchor = useRef<string>();
  function change(next: boolean) {
    if (next === full) return;
    anchor.current = nearestMatch(grid, matches, size, pane.current.scrollTop + dim.h / 2);
    setFull(next);
  }
  useLayoutEffect(() => {
    if (!anchor.current) return;
    pane.current.scrollTop = targetTop(grid, anchor.current, size, dim.h) ?? 0;
    anchor.current = undefined;
  }, [full, grid, pane, size, dim.h]);
  return (
    <div className="tm-tier-scope" role="group" aria-label="Show in this tier">
      <button type="button" aria-pressed={!full} onClick={() => change(false)}>
        Matching only
      </button>
      <button type="button" aria-pressed={full} onClick={() => change(true)}>
        Full tier
      </button>
    </div>
  );
}
