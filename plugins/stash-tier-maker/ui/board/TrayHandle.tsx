import { createElement, useLayoutEffect, useRef } from '@shared/stash';

export function TrayHandle({ dock }: { dock: string }) {
  const ref = useRef(null),
    drag = useRef(null);
  const side = dock !== 'bottom';
  const dimension = side ? 'offsetWidth' : 'offsetHeight';
  const sign = dock === 'left' ? 1 : -1;
  const key = side ? 'tm-tray-width' : 'tm-tray-height';
  function bounds(tray: HTMLElement) {
    const area = tray.parentElement!;
    const max = Math.max(0, area[dimension] - (side ? 264 : 100));
    const min = side ? 276 : (tray.querySelector('.tm-tray-head') as HTMLElement).offsetHeight + 70;
    return { min: Math.min(min, max), max };
  }
  function resize(value: number | null, save: boolean) {
    const tray = ref.current.parentElement;
    const { min, max } = bounds(tray);
    const size = value === null ? null : Math.round(Math.max(min, Math.min(max, value)));
    if (size === null) tray.style.removeProperty('--tm-tray-size');
    else tray.style.setProperty('--tm-tray-size', size + 'px');
    tray.classList.toggle('tm-sized', size !== null);
    if (save) {
      try {
        if (size === null) localStorage.removeItem(key);
        else localStorage.setItem(key, String(size));
      } catch {}
    }
  }
  useLayoutEffect(() => {
    const handle = ref.current,
      tray = handle.parentElement;
    try {
      const saved = Number(localStorage.getItem(key));
      if (Number.isFinite(saved) && saved > 0) resize(saved, false);
    } catch {}
    const observer = new ResizeObserver(() => {
      const { min, max } = bounds(tray);
      handle.setAttribute('aria-valuemin', min);
      handle.setAttribute('aria-valuemax', max);
      handle.setAttribute('aria-valuenow', tray[dimension]);
    });
    observer.observe(tray);
    observer.observe(tray.parentElement);
    return () => {
      observer.disconnect();
      tray.style.removeProperty('--tm-tray-size');
      tray.classList.remove('tm-sized');
    };
  }, [dock]);
  const coordinate = (e: any) => (side ? e.clientX : e.clientY);
  return (
    <div
      ref={ref}
      role="separator"
      tabIndex={0}
      className="tm-resizer"
      aria-label="Resize candidates"
      aria-orientation={side ? 'vertical' : 'horizontal'}
      title="Drag to resize candidates. Double-click to reset."
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { start: coordinate(e), size: e.currentTarget.parentElement[dimension] };
      }}
      onPointerMove={(e) => {
        const from = drag.current;
        if (from && e.isPrimary) {
          from.moved = true;
          resize(from.size + sign * (coordinate(e) - from.start), false);
        }
      }}
      onLostPointerCapture={(e) => {
        if (drag.current?.moved) resize(e.currentTarget.parentElement[dimension], true);
        drag.current = null;
      }}
      onDoubleClick={() => resize(null, true)}
      onKeyDown={(e) => {
        const tray = e.currentTarget.parentElement;
        const { min, max } = bounds(tray);
        const delta = e.shiftKey ? 80 : 16;
        if (e.key === 'Home') resize(min, true);
        else if (e.key === 'End') resize(max, true);
        else if (e.key === (side ? 'ArrowLeft' : 'ArrowUp')) resize(tray[dimension] - sign * delta, true);
        else if (e.key === (side ? 'ArrowRight' : 'ArrowDown')) resize(tray[dimension] + sign * delta, true);
        else return;
        e.preventDefault();
      }}
    />
  );
}
