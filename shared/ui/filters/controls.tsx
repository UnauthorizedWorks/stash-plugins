import { libraryIcon } from '../browser/controls';
import { createElement } from '../stash';
import { type FilterField } from './types';

export function filterClose(label: string, onClick: () => void) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="vf-btn vf-quiet vf-close"
      onClick={onClick}
    >
      {libraryIcon('close', 15)}
    </button>
  );
}

export function filterSearch(label: string, value: string, set: (v: string) => void) {
  return (
    <div className="vf-search">
      {libraryIcon('search', 16)}
      <input
        type="search"
        placeholder={label + '…'}
        aria-label={label}
        value={value}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget
              .closest('.vf-picker')
              ?.querySelector<HTMLButtonElement>('.vf-results button:enabled')
              ?.focus();
          }
        }}
      />
    </div>
  );
}

export function fieldIcon(f: FilterField) {
  if (f.type === 'entity') return f.key;
  if (f.key === 'rating100' || f.type === 'flag') return 'star';
  if (f.key === 'orientation') return 'scene';
  if (f.key === 'gender') return 'performer';
  return (
    ({ date: 'calendar', duration: 'clock', number: 'count', search: 'search' } as Record<string, string>)[
      f.type
    ] || 'text'
  );
}
