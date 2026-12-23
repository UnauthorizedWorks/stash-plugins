import { type Move, type Rows, type Tier } from '../model';

// Preserve the full board height. Only mount the rows of thumbnails near the viewport.
export function layout(
  tiers: Tier[],
  rows: Rows,
  cellsWidth: number,
  height: number,
  top: number,
  size: number,
  drag?: { tier: string; i: number },
  offset = 0,
) {
  const columns = Math.max(1, Math.floor(cellsWidth / size));
  let y = offset;
  return tiers.map((tier) => {
    const ids = rows[tier.id],
      lines = Math.max(1, Math.ceil(ids.length / columns));
    const h = lines * size + 3; // Include the divider between tiers.
    const start = Math.max(0, Math.floor((top - y) / size) - 2) * columns;
    const stop = Math.max(0, Math.ceil((top + height - y) / size) + 2) * columns;
    const shown = ids.slice(start, stop).map((id, i) => ({ id, i: i + start }));
    if (drag?.tier === tier.id && (drag.i < start || drag.i >= stop))
      shown.push({ id: ids[drag.i], i: drag.i });
    const row = { tier, ids, columns, y, height: h, shown };
    y += h;
    return row;
  });
}

type GridRow = ReturnType<typeof layout>[number];

export function slotAt(row: GridRow, size: number, x: number, y: number) {
  const col = Math.max(0, Math.min(row.columns, Math.round(x / size)));
  const line = Math.max(0, Math.floor(y / size));
  return Math.min(row.ids.length, line * row.columns + col);
}

export function markerStyle(row: GridRow, size: number, slot: number) {
  const { ids, columns } = row;
  const last = slot === ids.length && slot > 0 && slot % columns === 0;
  return {
    height: size,
    left: Math.max(0, (last ? columns : slot % columns) * size - 3),
    top: Math.floor((last ? slot - 1 : slot) / columns) * size,
  };
}

export function dragProps(drag: any, id: string, setDrag: any, disabled: boolean) {
  return {
    draggable: !disabled,
    onDragStart: (e: any) => {
      if (disabled) return e.preventDefault();
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', id);
      drag.current = id;
      setDrag(id);
    },
    onDragEnd: () => {
      drag.current = null;
      setDrag(null);
    },
  };
}

export function insertion(ids: string[], slot: number, item: string, tier: string): Move {
  const next = ids[slot] === item ? ids[slot + 1] : ids[slot];
  if (next) return { item, tier, anchor: next, after: false };
  const prev = ids[slot - 1] === item ? ids[slot - 2] : ids[slot - 1];
  return { item, tier, anchor: prev, after: !!prev };
}

export function contrast(hex: string) {
  const v = parseInt(hex.slice(1), 16);
  return (v >> 16) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114 > 145000 ? '#17232d' : 'white';
}
