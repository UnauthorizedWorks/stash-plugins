import { useLayoutEffect, useRef } from '../stash';

// Both lists live in the top layer so a scrolling editor can't clip them.
// Prefer opening above the last few value fields to keep Apply reachable.
export function dropdownPosition(
  box: DOMRect,
  body: DOMRect,
  entity: boolean,
  viewport: VisualViewport | null,
) {
  const x = viewport?.offsetLeft || 0,
    y = viewport?.offsetTop || 0;
  const right = x + (viewport?.width || window.innerWidth);
  const bottom = y + (viewport?.height || window.innerHeight);
  // A soft keyboard can cover the anchor even while the dialog is visible.
  const upperEdge = Math.min(box.top - 4, bottom - 8),
    lowerEdge = Math.max(box.bottom + 4, y + 8);
  const above = upperEdge - y - 8,
    below = bottom - lowerEdge - 8;
  const up =
    (entity && above >= 280 && body.bottom - box.bottom < 240) ||
    (below < (entity ? 400 : 240) && above > below);
  const width = Math.min(Math.max(entity ? 410 : 260, box.width), right - x - 24);
  const left = entity ? box.right - width : box.left;
  return {
    width: width + 'px',
    left: Math.max(x + 12, Math.min(left, right - width - 12)) + 'px',
    maxHeight: Math.max(0, Math.min(entity ? 400 : 324, up ? above : below)) + 'px',
    top: up ? 'auto' : lowerEdge + 'px',
    bottom: up ? window.innerHeight - upperEdge + 'px' : 'auto',
  };
}

export function useFilterDropdown(
  kind: 'fields' | 'entity' | 'choices',
  open: boolean | string,
  close: () => void,
) {
  const anchorRef = useRef(null),
    menuRef = useRef(null);
  useLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current,
      anchor = anchorRef.current;
    if (!menu || !anchor) return;
    const body = anchor.closest(kind === 'choices' ? 'main' : '.vf-body');
    const entity = kind === 'entity';
    const position = () => {
      const box = anchor.getBoundingClientRect();
      const bounds = body.getBoundingClientRect();
      if (box.bottom <= bounds.top || box.top >= bounds.bottom) {
        close();
        return;
      }
      Object.assign(menu.style, dropdownPosition(box, bounds, entity, window.visualViewport));
    };
    const outside = (e: MouseEvent | KeyboardEvent) => {
      if ('key' in e && e.key !== 'Tab') return;
      if (menu.contains(e.target) || anchor.contains(e.target)) return;
      // The first backdrop click dismisses just the picker, preserving draft edits.
      if (e.target === body.closest('dialog')) e.stopPropagation();
      close();
    };
    menu.showPopover?.();
    position();
    if (entity) {
      // A new name suggestion can resize the centered dialog mid-selection.
      // Keep the body steady until the outside click has a target, or Tab leaves.
      body.style.height = body.getBoundingClientRect().height + 'px';
      menu.querySelector('input').focus({ preventScroll: true });
    }
    if (kind !== 'fields') {
      document.addEventListener('click', outside, true);
      document.addEventListener('keyup', outside, true);
    }
    const observer = new ResizeObserver(position);
    observer.observe(body);
    observer.observe(anchor);
    body.addEventListener('scroll', position);
    window.visualViewport?.addEventListener('resize', position);
    window.visualViewport?.addEventListener('scroll', position);
    return () => {
      observer.disconnect();
      body.removeEventListener('scroll', position);
      window.visualViewport?.removeEventListener('resize', position);
      window.visualViewport?.removeEventListener('scroll', position);
      if (entity) body.style.height = '';
      if (kind !== 'fields') {
        document.removeEventListener('click', outside, true);
        document.removeEventListener('keyup', outside, true);
      }
      menu.hidePopover?.();
    };
  }, [kind, open]);
  return [anchorRef, menuRef];
}
