import { watchTheme } from '@shared/theme';
import { ActionButton } from '../controls';
import { stashCard } from './CandidateCard';
import { useItems } from './useItems';
import { createElement, api, useLayoutEffect, useRef } from '@shared/stash';

export function previewPosition(anchor: DOMRect, width: number, height: number, vw: number, vh: number) {
  const gap = 8;
  const right = anchor.right + gap;
  const left = right + width <= vw - gap ? right : anchor.left - width - gap;
  return {
    left: Math.max(gap, Math.min(left, vw - width - gap)),
    top: Math.max(gap, Math.min(anchor.top, vh - height - gap)),
  };
}

// Keep the card mounted independently of the virtualized tile that opened it.
export function TilePreview({ kind, id, anchor, Native, setPreview, inGuide }: any) {
  const ref = useRef(null);
  const item = useItems(kind, [id], true);
  const width = kind === 'performers' ? 240 : 340;
  useLayoutEffect(() => {
    const el = ref.current;
    const stopTheme = watchTheme(el);
    const position = () => {
      const { left, top } = previewPosition(anchor, el.offsetWidth, el.offsetHeight, innerWidth, innerHeight);
      el.style.left = left + 'px';
      el.style.top = top + 'px';
    };
    const outside = (e: PointerEvent) => {
      if (!el.contains(e.target)) setPreview(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (inGuide) {
          e.preventDefault();
          e.stopPropagation();
        }
        setPreview(null);
      }
    };
    const observer = new ResizeObserver(position);
    observer.observe(el);
    position();
    window.addEventListener('resize', position);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      stopTheme();
      observer.disconnect();
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [anchor, setPreview, inGuide]);
  return api.ReactDOM.createPortal(
    <div className="tm-tile-preview" data-guide={inGuide} ref={ref} style={{ width }}>
      {item.error ? (
        <div className="tm-error" role="alert">
          {item.error}
          <ActionButton title="Retry" onClick={item.retry} />
        </div>
      ) : (
        stashCard(kind, id, item.map.get(id), Native, width, 1)
      )}
    </div>,
    document.body,
  );
}
