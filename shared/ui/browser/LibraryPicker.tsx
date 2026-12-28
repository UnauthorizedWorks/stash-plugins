import { createElement, useEffect, useRef, useState } from '../stash';
import { libraryIcon } from './controls';

const layouts = [
  { value: 'tree', glyph: 'tree', label: 'Tree' },
  { value: 'covers', glyph: 'covers', label: 'Covers' },
];
const orders = [
  { value: 'asc', glyph: 'asc', label: 'Name A–Z' },
  { value: 'desc', glyph: 'desc', label: 'Name Z–A' },
  { value: 'completion-desc', glyph: 'asc', label: 'Highest % first' },
  { value: 'completion-asc', glyph: 'desc', label: 'Lowest % first' },
];

export function LibraryPicker({
  kind,
  side,
  mode,
  change,
}: {
  kind: 'layout' | 'sort';
  side: boolean;
  mode: string;
  change: (mode: string) => void;
}) {
  const [open, set] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const sorting = kind === 'sort';
  const options = sorting ? orders : layouts;
  const current = options.find((option) => option.value === mode);
  const label = sorting ? 'Sort ' + (side ? 'sidebar' : 'library') : (side ? 'Sidebar' : 'Home') + ' layout';
  function close() {
    set(false);
    picker.current.querySelector('button').focus();
  }
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!picker.current?.contains(e.target as Node)) set(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  return (
    <div
      ref={picker}
      className={sorting ? 'lb-picker lb-sort' : 'lb-picker'}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) set(false);
      }}
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.lb-option'));
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const next = index < 0 ? options.indexOf(current) : index + (e.key === 'ArrowDown' ? 1 : -1);
          buttons[(next + buttons.length) % buttons.length].focus();
        }
      }}
    >
      <button
        type="button"
        className="lb-btn lb-layout"
        onClick={() => set(!open)}
        aria-expanded={open}
        aria-label={label}
        title={sorting ? label + ' · ' + current.label : 'Change layout'}
      >
        {mode.startsWith('completion-') && <span aria-hidden>%</span>}
        {libraryIcon(current.glyph)}
        {libraryIcon('down', 12)}
      </button>
      {open && (
        <div className="lb-options">
          {options.map(({ value, glyph, label }) => (
            <button
              key={value}
              type="button"
              className="lb-option"
              aria-pressed={value === mode}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                change(value);
                close();
              }}
            >
              {libraryIcon(glyph)}
              {label}
              {mode === value && libraryIcon('check', 14)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
