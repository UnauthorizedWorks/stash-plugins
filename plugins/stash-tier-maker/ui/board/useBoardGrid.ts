import { useMemo } from '@shared/stash';
import type { Rows, Tier } from '../model';
import { layout } from './layout';
import { scoreRows, stripHeight, type TierFocus } from './scoreRows';
import type { BoardViewport } from './useBoardViewport';

export function useBoardGrid(
  board: { tiers: Tier[]; rows: Rows },
  visible: Set<string>,
  dragging: string,
  { dim, size }: BoardViewport,
  focus?: TierFocus,
  full = false,
) {
  // Retain original positions for scoring, but calculate only mounted tiles.
  // A move preserves the arrays of untouched tiers.
  const projected = useMemo(() => new WeakMap(), [visible]);
  const { tiers, rows, positions, count } = useMemo(() => {
    if (focus) return scoreRows(focus, visible, full);
    const rows: Rows = {},
      positions: Record<string, number[]> = {};
    let count = 0;
    for (const tier of board.tiers) {
      const all = board.rows[tier.id];
      if (!projected.has(all)) {
        const ids: string[] = [],
          indexes: number[] = [];
        all.forEach((id: string, i: number) => {
          if (visible.has(id)) {
            ids.push(id);
            indexes.push(i);
          }
        });
        projected.set(all, { ids, indexes });
      }
      const { ids, indexes } = projected.get(all);
      rows[tier.id] = ids;
      positions[tier.id] = indexes;
      count += ids.length;
    }
    return { tiers: board.tiers, rows, positions, count };
  }, [board.rows, board.tiers, projected, focus, visible, full]);
  const lifted = useMemo(() => {
    if (!dragging) return;
    for (const tier in rows) {
      const i = rows[tier].indexOf(dragging);
      if (i >= 0) return { tier, i };
    }
  }, [rows, dragging]);
  const grid = useMemo(
    () =>
      layout(tiers, rows, dim.w, dim.bottom - dim.top, dim.top, size, lifted, focus?.above ? stripHeight : 0),
    [tiers, rows, dim, size, lifted, focus],
  );
  // A newly placed candidate already has its title and thumbnail.
  const tiles = useMemo(() => grid.flatMap((row) => row.shown.map((cell) => cell.id)), [grid]);

  return { positions, count, grid, tiles };
}
