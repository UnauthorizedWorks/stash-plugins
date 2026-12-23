import { useEffect, useMemo, useRef, useState } from '@shared/stash';
import { score } from '../model';
import type { BoardProps } from './Board';
import { insertion, type layout } from './layout';
import { adjacentDrop, scoreDrop, type Placement } from './scoreRows';
import type { BoardViewport } from './useBoardViewport';

type GridRow = ReturnType<typeof layout>[number];
type Mark = { key: string; slot?: number; placement?: Placement };
type Result = { item: string; text: string };
type DragEvent = React.DragEvent<Element>;

function locate(e: DragEvent, row: GridRow, size: number) {
  const rect = e.currentTarget.querySelector('.tm-cells').getBoundingClientRect();
  const col = Math.max(0, Math.min(row.columns, Math.round((e.clientX - rect.left) / size)));
  const line = Math.max(0, Math.floor((e.clientY - rect.top) / size));
  return Math.min(row.ids.length, line * row.columns + col);
}

export function destination(p: Placement) {
  return '#' + (p.to + 1).toLocaleString() + ' (' + score(p.value) + ')';
}

export function useBoardDrag(
  { board, act, focus, busy }: BoardProps,
  { pane, size, strip, setClosed }: BoardViewport,
  positions: Record<string, number[]>,
  drag: React.MutableRefObject<string>,
  dragging: string,
  setDragging: (id: string) => void,
) {
  const [mark, setMark] = useState<Mark>(null);
  const [result, setResult] = useState<Result>(null);
  const speed = useRef(0);
  const from = useMemo(() => (dragging && focus ? focus.ids.indexOf(dragging) : -1), [dragging, focus]);
  useEffect(() => {
    if (!result) return;
    if (busy) {
      setResult(null);
      return;
    }
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result, busy]);
  useEffect(() => {
    if (!dragging) {
      setMark(null);
      speed.current = 0;
      return;
    }
    setResult(null);
    const timer = setInterval(() => {
      if (speed.current && pane.current) pane.current.scrollTop += speed.current;
    }, 16);
    const stop = () => {
      speed.current = 0;
    };
    window.addEventListener('dragend', stop);
    return () => {
      clearInterval(timer);
      window.removeEventListener('dragend', stop);
    };
  }, [dragging]);
  function clear() {
    speed.current = 0;
    setMark(null);
  }
  function jump(top: number | 'end') {
    clear();
    pane.current.scrollTo({
      top: top === 'end' ? pane.current.scrollHeight : top,
      behavior: drag.current ? 'instant' : 'smooth',
    });
  }
  function target(e: DragEvent, row: GridRow | 'above' | 'below'): Mark {
    if (typeof row === 'string')
      return { key: row, placement: adjacentDrop(board, focus, from, row === 'above') };
    const gap = locate(e, row, size);
    const key = row.tier.id;
    if (!focus) return { key, slot: gap };
    const placement = scoreDrop(focus, positions[key], from, gap);
    return { key, slot: placement.slot, placement };
  }
  function over(e: DragEvent, row: GridRow | 'above' | 'below') {
    if (!drag.current || busy || (focus && from < 0)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const bounds = pane.current.getBoundingClientRect();
    speed.current = e.clientY < bounds.top + 36 ? -10 : e.clientY > bounds.bottom - 36 ? 10 : 0;
    const next = target(e, row);
    if (mark?.key !== next.key || mark?.slot !== next.slot) setMark(next);
  }
  function takeDrop(e: DragEvent) {
    if (!drag.current) return;
    e.preventDefault();
    const id = drag.current;
    drag.current = null;
    setDragging(null);
    clear();
    return busy ? undefined : id;
  }
  function drop(e: DragEvent, row?: GridRow | 'above' | 'below') {
    const id = takeDrop(e);
    if (!id) return;
    if (focus) {
      if (!row || from < 0) return;
      const { placement: p } = target(e, row);
      const same = p.move.tier === focus.tier.id;
      if (same && p.to === from) return;
      const tier = board.tiers.find((t) => t.id === p.move.tier);
      setResult({ item: id, text: (same ? '' : 'Moved to ' + tier.name + ' ') + destination(p) });
      act('move', p.move);
    } else if (row && typeof row !== 'string') {
      const slot = locate(e, row, size),
        at = row.ids.indexOf(id);
      if (at !== -1 && (slot === at || slot === at + 1)) return;
      act('move', insertion(row.ids, slot, id, row.tier.id));
    } else if (!board.hand.includes(id)) {
      setClosed(false);
      act('move', { item: id, tier: null });
      strip.current?.scrollTo({ left: 0, top: 0 });
    }
  }
  return { drag, dragging, setDragging, mark, result, clear, jump, over, drop, takeDrop };
}
