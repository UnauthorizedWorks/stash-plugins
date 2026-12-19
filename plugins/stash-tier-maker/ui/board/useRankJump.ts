import { useEffect, useLayoutEffect, useState } from '@shared/stash';
import type { layout } from './layout';
import type { BoardViewport } from './useBoardViewport';

type Grid = ReturnType<typeof layout>;

// Offscreen tiles aren't mounted. Use the same filtered rows and measured
// column counts as the virtual grid, including each tier's divider.
export function targetTop(grid: Grid, item: string, size: number, height: number) {
  for (const row of grid) {
    const index = row.ids.indexOf(item);
    if (index >= 0) return Math.max(0, row.y + Math.floor(index / row.columns) * size - (height - size) / 2);
  }
  return null;
}

export function useRankJump(
  target: string,
  ready: boolean,
  grid: Grid,
  { pane, dim, size, visited }: BoardViewport,
) {
  const [highlight, setHighlight] = useState('');
  useLayoutEffect(() => {
    if (!target || !ready || !dim.w || !dim.h || visited.current === target) return;
    visited.current = target;
    const top = targetTop(grid, target, size, dim.h);
    if (top !== null) pane.current.scrollTop = top;
    setHighlight(top === null ? 'missing' : target);
  }, [target, ready, grid, dim.w, dim.h, size, pane, visited]);
  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => setHighlight(''), highlight === 'missing' ? 4000 : 2000);
    return () => clearTimeout(timer);
  }, [highlight]);
  return highlight;
}
