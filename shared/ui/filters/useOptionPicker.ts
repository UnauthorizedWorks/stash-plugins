import { pluginId, useLayoutEffect, useRef, useState } from '../stash';
import { useFilterDropdown } from './useFilterDropdown';
// One input owns the list and keeps keyboard focus. Opening it does not move
// the form, even when the editor itself is scrolling in a short viewport.
export function useOptionPicker<T extends { key: string; label: string }>(
  name: string,
  fields: T[],
  pick: (field: T) => void,
  onOpen?: () => void,
) {
  const [open, setOpen] = useState(false),
    [query, search] = useState(''),
    [active, highlight] = useState(0);
  const pointer = useRef(false);
  const id = pluginId + '-available-' + name;
  const term = query.trim().toLowerCase();
  const options = fields.filter((f) => f.label.toLowerCase().includes(term));
  const index = Math.min(active, options.length - 1);
  function show() {
    if (!open) {
      onOpen?.();
      setOpen(true);
    }
  }
  function close() {
    pointer.current = false;
    setOpen(false);
    search('');
    highlight(0);
  }
  function add(f: T) {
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

  return {
    open,
    options,
    input: {
      ref: input,
      role: 'combobox',
      'aria-autocomplete': 'list' as const,
      'aria-expanded': open,
      'aria-controls': open ? id : undefined,
      'aria-activedescendant': open && options[index] ? id + '-' + options[index].key : undefined,
      autoComplete: 'off',
      spellCheck: false,
      value: query,
      onClick: () => (open && !query ? close() : show()),
      onBlur: close,
      onKeyDown: keyDown,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        pointer.current = false;
        show();
        search(e.target.value);
        highlight(0);
      },
    },
    list: {
      id,
      ref: list,
      role: 'listbox',
      popover: 'manual' as const,
      onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
    },
    option: (item: T, i: number) => ({
      id: id + '-' + item.key,
      role: 'option',
      'aria-selected': index === i,
      onMouseMove: () => {
        pointer.current = true;
        highlight(i);
      },
      onClick: () => add(item),
    }),
  };
}
