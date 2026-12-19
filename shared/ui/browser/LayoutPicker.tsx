import { createElement, useEffect, useRef, useState } from '../stash';
import { libraryIcon } from './controls';

export function LayoutPicker({
  side,
  mode,
  change,
}: {
  side: boolean;
  mode: string;
  change: (mode: string) => void;
}) {
  const [open, set] = useState(false),
    picker = useRef(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!picker.current?.contains(e.target)) set(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  return (
    <div
      ref={picker}
      className="lb-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) set(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          set(false);
          e.currentTarget.querySelector('button')?.focus();
        }
      }}
    >
      <button
        type="button"
        className="lb-btn lb-layout"
        onClick={() => set(!open)}
        aria-expanded={open}
        aria-label={(side ? 'Sidebar' : 'Home') + ' layout'}
        title="Change layout"
      >
        {libraryIcon(mode)}
        {libraryIcon('down', 12)}
      </button>
      {open && (
        <div className="lb-options">
          {['tree', 'covers'].map((k) => (
            <button
              key={k}
              type="button"
              className="lb-option"
              aria-pressed={k === mode}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                change(k);
                set(false);
              }}
            >
              {libraryIcon(k)}
              {k === 'tree' ? 'Tree' : 'Covers'}
              {mode === k && libraryIcon('check', 14)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
