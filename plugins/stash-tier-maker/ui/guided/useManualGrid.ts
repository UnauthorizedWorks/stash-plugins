import { useEffect, useLayoutEffect, useMemo, useRef, useState } from '@shared/stash';
import { layout, markerStyle, slotAt } from '../board/layout';
import type { Tier } from '../model';

type Point = { clientX: number; clientY: number };

export function useManualGrid(
  tier: Tier,
  ids: string[],
  selected: number,
  place: (slot: number) => void,
  dropped?: string,
) {
  const pane = useRef<HTMLDivElement>(null);
  const cells = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ width: 0, height: 0, top: 0 });
  const [hover, setHover] = useState<number>();
  const slot = hover ?? selected;
  const [pointer, setPointer] = useState<Point>(null);
  const size = view.width ? Math.floor(view.width / Math.ceil(view.width / 84)) : 80;
  // Show the proposed order at rest. Lift the subject out again while
  // dragging so all drop coordinates use the original board's gaps.
  const proposed = useMemo(() => {
    if (!dropped) return ids;
    const copy = ids.slice();
    copy.splice(selected, 0, dropped);
    return copy;
  }, [ids, dropped, selected]);
  const inserted = !!dropped && !pointer;
  const [row] = layout(
    [tier],
    { [tier.id]: inserted ? proposed : ids },
    view.width,
    view.height,
    view.top,
    size,
  );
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

  useLayoutEffect(() => {
    const el = pane.current;
    if (marker.top < el.scrollTop || marker.top + size > el.scrollTop + el.clientHeight)
      el.scrollTop = marker.top - (el.clientHeight - size) / 2;
  }, [selected, dropped]);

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
      setHover(locate(pointer));
    }, 16);
    return () => clearInterval(timer);
  }, [pointer, view.width, view.height]);

  const handle: React.HTMLAttributes<HTMLDivElement> = {
    onPointerDown(e) {
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setPointer({ clientX: e.clientX, clientY: e.clientY });
    },
    onPointerMove(e) {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      setPointer({ clientX: e.clientX, clientY: e.clientY });
      setHover(locate(e));
    },
    onPointerUp(e) {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      setPointer(null);
      setHover(undefined);
      const next = locate(e);
      if (next != null) place(next);
    },
    onLostPointerCapture() {
      setPointer(null);
      setHover(undefined);
    },
  };
  return { pane, cells, row, size, marker, slot, pointer, handle, inserted };
}
