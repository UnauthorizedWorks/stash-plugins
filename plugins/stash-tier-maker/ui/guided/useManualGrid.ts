import { useEffect, useLayoutEffect, useRef, useState } from '@shared/stash';
import { layout, markerStyle, slotAt } from '../board/layout';
import type { Tier } from '../model';

type Point = { clientX: number; clientY: number };

export function useManualGrid(tier: Tier, ids: string[], initial: number, place: (slot: number) => void) {
  const pane = useRef<HTMLDivElement>(null);
  const cells = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ width: 0, height: 0, top: 0 });
  const [slot, setSlot] = useState(initial);
  const [pointer, setPointer] = useState<Point>(null);
  const size = view.width ? Math.floor(view.width / Math.ceil(view.width / 104)) : 96;
  const [row] = layout([tier], { [tier.id]: ids }, view.width, view.height, view.top, size);
  const marker = markerStyle(row, size, slot);

  useLayoutEffect(() => {
    const el = pane.current;
    const measure = () =>
      setView({ width: cells.current.clientWidth, height: el.clientHeight, top: el.scrollTop });
    const observer = new ResizeObserver(measure);
    observer.observe(cells.current);
    observer.observe(el);
    el.addEventListener('scroll', measure);
    measure();
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, []);
  useLayoutEffect(() => {
    if (view.width) pane.current.scrollTop = marker.top - (view.height - size) / 2;
  }, [view.width, view.height]);

  function locate({ clientX, clientY }: Point) {
    const bounds = pane.current.getBoundingClientRect();
    if (clientX < bounds.left || clientX >= bounds.right || clientY < bounds.top || clientY >= bounds.bottom)
      return;
    const rect = cells.current.getBoundingClientRect();
    return slotAt(row, size, clientX - rect.left, clientY - rect.top);
  }
  // Keep the drop position under a stationary finger while the tier scrolls.
  useEffect(() => {
    if (!pointer || locate(pointer) == null) return;
    const el = pane.current;
    const bounds = el.getBoundingClientRect();
    const speed = pointer.clientY < bounds.top + 26 ? -8 : pointer.clientY > bounds.bottom - 26 ? 8 : 0;
    if (!speed || el.scrollHeight <= el.clientHeight) return;
    const timer = setInterval(() => {
      el.scrollTop += speed;
      const next = locate(pointer);
      if (next != null) setSlot(next);
    }, 16);
    return () => clearInterval(timer);
  }, [pointer, view.width, view.height]);

  const handle: React.ButtonHTMLAttributes<HTMLButtonElement> = {
    onPointerDown(e) {
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setPointer({ clientX: e.clientX, clientY: e.clientY });
    },
    onPointerMove(e) {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      setPointer({ clientX: e.clientX, clientY: e.clientY });
      const next = locate(e);
      if (next != null) setSlot(next);
    },
    onPointerUp(e) {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      setPointer(null);
      const next = locate(e);
      if (next != null) place(next);
    },
    onLostPointerCapture: () => setPointer(null),
    onKeyDown(e) {
      const keys: Record<string, number> = {
        ArrowLeft: slot - 1,
        ArrowRight: slot + 1,
        ArrowUp: slot - row.columns,
        ArrowDown: slot + row.columns,
        Home: 0,
        End: ids.length,
      };
      if (!Object.hasOwn(keys, e.key)) return;
      e.preventDefault();
      const next = Math.max(0, Math.min(ids.length, keys[e.key]));
      setSlot(next);
      const top = markerStyle(row, size, next).top;
      const el = pane.current;
      if (top < el.scrollTop || top + size > el.scrollTop + el.clientHeight)
        el.scrollTop = top - (el.clientHeight - size) / 2;
    },
    onClick(e) {
      if (e.detail === 0) place(slot);
    },
  };
  return { pane, cells, row, size, marker, slot, pointer, handle, locate };
}
