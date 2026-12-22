import { useLayoutEffect, useRef, useState } from '@shared/stash';
import type { Tier } from '../model';

export type BoardViewport = ReturnType<typeof useBoardViewport>;

type Dimensions = { w: number; h: number; top: number; bottom: number };

// top and bottom cover recently visited lines. Keep h as the actual pane height
// so jumps can still center a tile. The grid adds two more lines at either edge.
export function scrollWindow(dim: Dimensions, y: number, size: number): Dimensions {
  const { w, h, top, bottom } = dim;
  const end = y + h;
  if (y > top - size && end < bottom + size) return dim;
  if (y > bottom || end < top) return { w, h, top: y, bottom: end };

  // Share one allowance between both directions, with fewer lines on wide screens.
  const columns = Math.max(1, Math.floor(w / size));
  const extra = size * Math.min(10, Math.floor(240 / columns));
  return y < top
    ? { w, h, top: y, bottom: Math.min(bottom, end + extra) }
    : { w, h, top: Math.max(top, y - extra), bottom: end };
}

export function useBoardViewport(entry: string, tiers: Tier[], focused = false) {
  const area = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(() => {
    try {
      const saved = localStorage.getItem('tm-dock');
      if (saved === 'left' || saved === 'right') return saved;
    } catch {}
    return 'bottom';
  });
  const [canDock, setCanDock] = useState(true);
  const dock = canDock ? position : 'bottom';
  const side = dock !== 'bottom';
  function changeDock(next: string) {
    setPosition(next);
    try {
      localStorage.setItem('tm-dock', next);
    } catch {}
  }
  const positionKey = 'tm-position-' + entry;
  const [start] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(positionKey) || '{}') || {};
    } catch {
      return {};
    }
  });
  const [dim, setDim] = useState({ w: 800, h: 0, top: 0, bottom: 0 }),
    [closed, setClosed] = useState(!!start.closed),
    [full, setFull] = useState(!!start.full);
  const [size, setSize] = useState(() =>
    Number.isInteger(start.size) && start.size >= 50 && start.size <= 136
      ? start.size
      : Math.max(50, Math.min(96, 2 * Math.floor((window.innerHeight - 500) / 12) - 4)),
  );
  const display = useRef(null);
  const visited = useRef<string>(start.visited);
  display.current = { size, closed, dock, full };
  const labelWidth = focused ? 12 : Math.max(...tiers.map((t: Tier) => t.name.length)) + 2;
  useLayoutEffect(() => {
    const el = pane.current;
    const measure = () => {
      setCanDock(area.current.clientWidth >= 540);
      const w = el.querySelector('.tm-cells')?.getBoundingClientRect().width ?? el.clientWidth;
      const h = el.clientHeight;
      const top = el.scrollTop;
      setDim({ w, h, top, bottom: top + h });
    };
    const scroll = () => {
      const y = el.scrollTop;
      setDim((d) => scrollWindow(d, y, size));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(area.current);
    measure();
    el.addEventListener('scroll', scroll);
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', scroll);
    };
  }, [labelWidth, size]);
  // Restore after measuring the real column count so the virtual rows have their final height.
  useLayoutEffect(() => {
    if (!dim.h) return;
    const el = pane.current;
    const tray = strip.current;
    el.scrollTop = start.top || 0;
    if (strip.current && (!start.dock || start.dock === dock)) {
      strip.current.scrollLeft = start.left || 0;
      strip.current.scrollTop = start.stripTop || 0;
    }
    const remember = () => {
      try {
        sessionStorage.setItem(
          positionKey,
          JSON.stringify({
            ...display.current,
            visited: visited.current,
            top: el.scrollTop,
            left: tray?.scrollLeft || 0,
            stripTop: tray?.scrollTop || 0,
          }),
        );
      } catch {}
    };
    window.addEventListener('pagehide', remember);
    return () => {
      remember();
      window.removeEventListener('pagehide', remember);
    };
  }, [!!dim.h]);

  return {
    visited,
    area,
    pane,
    strip,
    dock,
    side,
    canDock,
    changeDock,
    closed,
    setClosed,
    full,
    setFull,
    dim,
    size,
    setSize,
    labelWidth,
  };
}
