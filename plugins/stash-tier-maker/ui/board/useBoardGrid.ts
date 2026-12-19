import { useMemo } from '@shared/stash';
import type { Rows, Tier } from '../model';
import { layout } from './layout';
import type { BoardViewport } from './useBoardViewport';

export function useBoardGrid(
  board: { tiers: Tier[]; rows: Rows },
  visible: Set<string>,
  dragging: string,
  { dim, size }: BoardViewport,
) {
  // Retain original positions for scoring, but calculate only mounted tiles.
  // A move preserves the arrays of untouched tiers.
  const projected = useMemo(() => new WeakMap(), [visible]);
  const { rows, positions, count } = useMemo(() => {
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
    return { rows, positions, count };
  }, [board.rows, board.tiers, projected]);
  const lifted = useMemo(() => {
    if (!dragging) return;
    for (const tier in rows) {
      const i = rows[tier].indexOf(dragging);
      if (i >= 0) return { tier, i };
    }
  }, [rows, dragging]);
  const grid = useMemo(
    () => layout(board.tiers, rows, dim.w, dim.h, dim.y, size, lifted),
    [board.tiers, rows, dim, size, lifted],
  );
  // A newly placed candidate already has its title and thumbnail.
  const tiles = useMemo(() => grid.flatMap((row) => row.shown.map((cell) => cell.id)), [grid]);

  return { positions, count, grid, tiles };
}
