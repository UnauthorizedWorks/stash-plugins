import { createElement, useRef } from '../stash';

export function LibraryDivider({ width, save }: { width: number; save: (next: string) => void }) {
  const start = useRef<{ x: number; width: number }>(null);
  const clamp = (n: number) => Math.round(Math.max(208, Math.min(n, 560, window.innerWidth * 0.48)));
  return (
    <div
      className="lb-divider"
      role="separator"
      aria-orientation="vertical"
      tabIndex={0}
      aria-label="Resize sidebar"
      aria-valuenow={clamp(width)}
      aria-valuemin={208}
      aria-valuemax={clamp(560)}
      title="Drag to resize or double-click to reset"
      onDoubleClick={() => save('268')}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        save(
          String(
            clamp(
              e.key === 'Home'
                ? 208
                : e.key === 'End'
                  ? 560
                  : e.currentTarget.parentElement.offsetWidth + (e.key === 'ArrowRight' ? 12 : -12),
            ),
          ),
        );
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const el = e.currentTarget;
        start.current = { x: e.clientX, width: el.parentElement.offsetWidth };
        el.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const size = clamp(start.current.width + e.clientX - start.current.x);
        e.currentTarget.parentElement.style.setProperty('--lb-width', size + 'px');
      }}
      onLostPointerCapture={(e) => {
        if (!start.current) return;
        start.current = null;
        save(String(e.currentTarget.parentElement.offsetWidth));
      }}
    />
  );
}
