import { useLayoutEffect, useRef, useState } from '@shared/stash';
import type { Tier } from '../model';

export type BoardViewport = ReturnType<typeof useBoardViewport>;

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
  const [dim, setDim] = useState({ w: 800, h: 0, y: 0 }),
    [closed, setClosed] = useState(!!start.closed);
  const [size, setSize] = useState(() =>
    Number.isInteger(start.size) && start.size >= 50 && start.size <= 136
      ? start.size
      : Math.max(50, Math.min(96, 2 * Math.floor((window.innerHeight - 500) / 12) - 4)),
  );
  const display = useRef(null);
  const visited = useRef<string>(start.visited);
  display.current = { size, closed, dock };
  const labelWidth = focused ? 12 : Math.max(...tiers.map((t: Tier) => t.name.length)) + 2;
  useLayoutEffect(() => {
    const el = pane.current;
    const measure = () => {
      setCanDock(area.current.clientWidth >= 540);
      setDim({
        w: el.querySelector('.tm-cells')?.getBoundingClientRect().width ?? el.clientWidth,
        h: el.clientHeight,
        y: el.scrollTop,
      });
    };
    // The grid mounts two extra lines on each side. Move the window by
    // one tile height, keeping at least one line ready in either direction.
    const scroll = () => {
      const y = el.scrollTop;
      setDim((d: any) => (Math.abs(y - d.y) < display.current.size ? d : { ...d, y }));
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
  }, [labelWidth]);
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
    dim,
    size,
    setSize,
    labelWidth,
  };
}
