import { LibraryButton, libraryIcon } from '@shared/browser';
import { createElement, useEffect, useRef, useState } from '@shared/stash';
import type { Collection } from '../useCollection';

export function GroupSearch({ grouping, changeGrouping }: Pick<Collection, 'grouping' | 'changeGrouping'>) {
  const studio = grouping.kind === 'studio';
  const label = studio ? 'Search studios' : 'Search performers';
  const [value, setValue] = useState(grouping.search);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    // A pause between words should not remove the space the user just typed.
    setValue((draft) => (!grouping.only && draft.trim() === grouping.search ? draft : grouping.search));
    return () => clearTimeout(timer.current);
  }, [grouping]);
  useEffect(() => {
    if (grouping.only && value === grouping.search) input.current?.select();
  }, [grouping, value]);

  function apply(text: string) {
    clearTimeout(timer.current);
    const search = text.trim();
    if (search !== grouping.search) changeGrouping({ kind: grouping.kind, search });
  }

  function clear() {
    setValue('');
    apply('');
    input.current?.focus();
  }

  return (
    <div className="sc-group-search">
      {libraryIcon(grouping.only ? 'filter' : 'search', 15)}
      <input
        ref={input}
        type="search"
        className="form-control"
        aria-label={label}
        placeholder={studio ? 'Studios' : 'Performers'}
        autoFocus
        maxLength={300}
        value={value}
        onBlur={() => apply(value)}
        onChange={(e) => {
          const text = e.target.value;
          setValue(text);
          clearTimeout(timer.current);
          if (!text) apply('');
          else timer.current = setTimeout(() => apply(text), 200);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            clear();
          } else if (e.key === 'Enter') apply(value);
        }}
      />
      {value && (
        <LibraryButton
          title={studio ? 'Clear studio search' : 'Clear performer search'}
          glyph="close"
          onClick={clear}
        />
      )}
    </div>
  );
}
