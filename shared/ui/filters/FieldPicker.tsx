import { libraryIcon } from '../browser/controls';
import { createElement, pluginId, useLayoutEffect, useRef, useState } from '../stash';
import { fieldIcon } from './controls';
import { type FilterField, type FilterRule } from './types';
import { useFilterDropdown } from './useFilterDropdown';

export function remainingFields(fields: FilterField[], rules: FilterRule[]) {
  const used = new Set(rules.map((r) => r.field));
  return fields.filter((f) => !used.has(f.key)).sort((a, b) => a.label.localeCompare(b.label));
}

// One input owns the list and keeps keyboard focus. Opening it does not move
// the form, even when the editor itself is scrolling in a short viewport.
export function FieldPicker({
  fields,
  pick,
  onOpen,
}: {
  fields: FilterField[];
  pick: (field: FilterField) => void;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false),
    [query, search] = useState(''),
    [active, highlight] = useState(0);
  const pointer = useRef(false);
  const id = pluginId + '-available-fields';
  const term = query.trim().toLowerCase();
  const options = fields.filter((f) => f.label.toLowerCase().includes(term));
  const index = Math.min(active, options.length - 1);
  function show() {
    if (!open) {
      onOpen();
      setOpen(true);
    }
  }
  function close() {
    pointer.current = false;
    setOpen(false);
    search('');
    highlight(0);
  }
  function add(f: FilterField) {
    close();
    pick(f);
  }
  const [input, list] = useFilterDropdown('fields', open, close);
  useLayoutEffect(() => {
    if (open && !pointer.current) list.current.children[index]?.scrollIntoView?.({ block: 'nearest' });
  }, [index, open, term]);
  function keyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent?.isComposing) return;
    pointer.current = false;
    if (e.key === 'Escape' && open) close();
    else if (e.key === 'Enter') {
      if (!open) show();
      else if (options[index]) add(options[index]);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      show();
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      if (options.length)
        highlight(
          open ? (index + delta + options.length) % options.length : delta > 0 ? 0 : options.length - 1,
        );
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  return (
    <div className="vf-add">
      {libraryIcon(open ? 'search' : 'plus', 16)}
      <input
        ref={input}
        role="combobox"
        aria-label="Add filter"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && options[index] ? id + '-' + options[index].key : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={open ? 'Find a filter…' : 'Add filter'}
        value={query}
        onClick={() => (open && !query ? close() : show())}
        onBlur={close}
        onKeyDown={keyDown}
        onChange={(e) => {
          pointer.current = false;
          show();
          search(e.target.value);
          highlight(0);
        }}
      />
      {libraryIcon('down', 14)}
      {open && (
        <div
          className="vf-fields"
          role="listbox"
          aria-label="Available filters"
          id={id}
          ref={list}
          popover="manual"
          onMouseDown={(e) => e.preventDefault()}
        >
          {options.map((f, i) => (
            <div
              key={f.key}
              id={id + '-' + f.key}
              role="option"
              aria-selected={index === i}
              onMouseMove={() => {
                pointer.current = true;
                highlight(i);
              }}
              onClick={() => add(f)}
            >
              {libraryIcon(fieldIcon(f), 16)}
              {f.label}
            </div>
          ))}
          {!options.length && <small role="status">No matching filters</small>}
        </div>
      )}
    </div>
  );
}
