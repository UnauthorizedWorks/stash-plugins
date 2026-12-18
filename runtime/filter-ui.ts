function filterButton(label: any, onClick: () => void, style = '', props: any = {}) {
  return h('button', { type: 'button', className: 'vf-btn ' + style, onClick, ...props }, label);
}
function filterClose(label: string, onClick: () => void) {
  return filterButton(libraryIcon('close', 15), onClick, 'vf-quiet vf-close', {
    'aria-label': label,
    title: label,
  });
}
function FilterDialog({ title, close, children, compact, error, busy, back, clearFilters }: any) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    const input = dialog.querySelector('[data-focus]');
    input?.focus();
    if (compact) input?.select();
    return () => dialog.close();
  }, []);
  const dismiss = () => {
    if (!busy) close();
  };
  return h(
    'dialog',
    {
      className: 'vf-dialog' + (compact ? ' vf-small' : ''),
      ref,
      'aria-label': title,
      onCancel: (e: any) => {
        e.preventDefault();
        back ? back() : dismiss();
      },
      onClick: (e: any) => {
        if (e.target === e.currentTarget) dismiss();
      },
    },
    h(
      'div',
      { className: 'vf-inner' },
      h(
        'div',
        { className: 'vf-heading' },
        !compact && libraryIcon('filter', 20),
        h('strong', null, title),
        clearFilters && filterButton('Clear filters', clearFilters, 'vf-quiet vf-clear', { disabled: busy }),
        filterClose('Close', dismiss),
      ),
      error && h('div', { role: 'alert', className: 'vf-error' }, error),
      children,
    ),
  );
}

function folderSelector(
  folders: any[],
  kind: string | undefined,
  folder: string,
  change: (id: string) => void,
) {
  return h(
    'label',
    null,
    'Folder',
    h(
      'select',
      { 'aria-label': 'Folder', value: folder, onChange: (e: any) => change(e.target.value) },
      h('option', { value: '' }, (kind ? kind[0].toUpperCase() + kind.slice(1) : 'Views') + ' (top level)'),
      ...folderChoices(folders, kind).map(([id, path]) => h('option', { key: id, value: id }, path)),
    ),
  );
}
function NameDialog({ title, initialName, close, submit, busy, folders, initialFolder, kind, error }: any) {
  const [name, setName] = useState(shortViewName(initialName)),
    [folder, setFolder] = useState(initialFolder || '');
  return h(
    FilterDialog,
    { title, close, busy, error, compact: true },
    h(
      'form',
      {
        onSubmit: (e: any) => {
          e.preventDefault();
          if (name.trim() && !busy) submit(name.trim(), folder);
        },
      },
      h(
        'div',
        { className: 'vf-body' },
        h(
          'label',
          null,
          'Name',
          h('input', {
            'data-focus': true,
            maxLength: 120,
            value: name,
            onChange: (e: any) => setName(e.target.value),
          }),
        ),
        folders &&
          name !== shortViewName(initialName) &&
          h(
            'div',
            { className: 'vf-auto vf-restore' },
            filterButton('Use suggested name', () => setName(shortViewName(initialName)), 'vf-quiet'),
            h('span', null, shortViewName(initialName)),
          ),
        folders && folderSelector(folders, kind, folder, setFolder),
      ),
      h(
        'div',
        { className: 'vf-footer' },
        filterButton('Cancel', close, 'vf-quiet', { disabled: busy }),
        h(
          'button',
          { type: 'submit', className: 'vf-btn vf-primary', disabled: busy || !name.trim() },
          folders ? 'Save ' + listNoun : 'Rename',
        ),
      ),
    ),
  );
}
function ActionsMenu({ items, id = 'sc-view-actions' }: any) {
  const D = api.libraries.Bootstrap.Dropdown;
  return h(
    D,
    { className: 'vf-menu' },
    h(
      D.Toggle,
      { id, variant: 'secondary', 'aria-label': listLabel + ' actions', title: listLabel + ' actions' },
      '⋯',
    ),
    h(
      D.Menu,
      { alignRight: true },
      ...items.map((item: any) =>
        h(
          D.Item,
          {
            key: item.label,
            onClick: item.run,
            disabled: item.disabled,
            className: item.danger ? 'text-danger' : undefined,
          },
          item.label,
        ),
      ),
    ),
  );
}

function scopeChip(scope: NonNullable<FilterSource['scope']>) {
  const title =
    (scope.kind === 'studio' ? 'Studio' : 'Performer') +
    ' tracker for ' +
    scope.name +
    (scope.kind === 'studio' && scope.descendants ? ' including sub-studios' : '');
  return h(
    'span',
    { className: 'vf-scope', key: 'scope', title, 'aria-label': title },
    libraryIcon(scope.kind, 15),
    h('span', null, scope.name),
    libraryIcon('lock', 13),
  );
}
function FilterBar({
  rules,
  source,
  open,
  apply,
  disabled,
}: {
  rules: FilterRule[];
  source: FilterSource;
  open: (key?: string) => void;
  apply: (rules: FilterRule[]) => void;
  disabled: boolean;
}) {
  const ref = useRef(null);
  const [limit, setLimit] = useState(0);
  const labels = rules.map((r) => ruleText(source.fields.find((f) => f.key === r.field) || nativeField, r));
  const size = JSON.stringify([source.scope, labels]);
  // Measure every chip offscreen, including those currently collapsed into +N.
  useLayoutEffect(() => {
    const el = ref.current;
    const measure = () => {
      const [trigger, ...chips] = Array.from(el.querySelector('.vf-measure').children) as HTMLElement[];
      const more = chips.pop()!.offsetWidth;
      const fixed = source.scope ? chips.shift()!.offsetWidth + 6 : 0;
      let used = trigger.offsetWidth + fixed,
        n = 0;
      for (const chip of chips) {
        used += chip.offsetWidth + 6;
        if (used + (n + 1 < chips.length ? more + 6 : 0) > el.clientWidth) break;
        n++;
      }
      setLimit(n);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(el.querySelector('.vf-measure'));
    return () => observer.disconnect();
  }, [size]);
  function row(n: number, measure = false) {
    return [
      filterButton(
        h(
          React.Fragment,
          null,
          libraryIcon('filter'),
          'Filters',
          !!rules.length && h('span', null, rules.length),
        ),
        () => open(),
        'vf-trigger' + (rules.length ? ' vf-active' : ''),
        { key: 'filters', disabled, 'aria-haspopup': 'dialog' },
      ),
      source.scope && scopeChip(source.scope),
      ...labels.slice(0, n).map((text, index) =>
        h(
          'span',
          { key: rules[index].field, className: 'vf-chip' },
          filterButton(
            h(
              React.Fragment,
              null,
              filterEntityKeys.includes(rules[index].field) && libraryIcon(rules[index].field, 15),
              h('span', null, text),
            ),
            () => open(rules[index].field),
            'vf-chip-text',
            {
              title: filterEntityKeys.includes(rules[index].field)
                ? source.fields.find((f) => f.key === rules[index].field)?.label + ' matching ' + text
                : text,
              disabled,
            },
          ),
          filterButton(
            libraryIcon('close', 13),
            () => apply(rules.filter((_, i) => i !== index)),
            'vf-chip-x',
            {
              title: 'Remove ' + text,
              'aria-label': 'Remove ' + text,
              disabled,
            },
          ),
        ),
      ),
      (measure || rules.length > n) &&
        filterButton('+' + (measure ? rules.length : rules.length - n), () => open(), 'vf-more', {
          key: 'more',
          title: labels.slice(n).join('\n'),
          disabled,
          'aria-label': 'Show all filters',
        }),
    ];
  }
  return h(
    'div',
    { className: 'vf-bar', ref },
    ...row(limit),
    h('div', { className: 'vf-measure', 'aria-hidden': true, inert: '' }, ...row(rules.length, true)),
  );
}

function filterSearch(label: string, value: string, set: (v: string) => void) {
  return h(
    'div',
    { className: 'vf-search' },
    libraryIcon('search', 16),
    h('input', {
      type: 'search',
      placeholder: label + '…',
      'aria-label': label,
      value,
      onChange: (e: any) => set(e.target.value),
      onKeyDown: (e: any) => {
        if (e.key === 'ArrowDown' || e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.closest('.vf-picker').querySelector('.vf-results button:enabled')?.focus();
        }
      },
    }),
  );
}
function fieldIcon(f: FilterField) {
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

function remainingFields(fields: FilterField[], rules: FilterRule[]) {
  const used = new Set(rules.map((r) => r.field));
  return fields.filter((f) => !used.has(f.key)).sort((a, b) => a.label.localeCompare(b.label));
}

// Both lists live in the top layer so a scrolling editor can't clip them.
// Prefer opening above the last few value fields to keep Apply reachable.
function dropdownPosition(box: DOMRect, body: DOMRect, entity: boolean, viewport: VisualViewport | null) {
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

function useFilterDropdown(kind: 'fields' | 'entity', open: boolean | string, close: () => void) {
  const anchorRef = useRef(null),
    menuRef = useRef(null);
  useLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current,
      anchor = anchorRef.current;
    if (!menu || !anchor) return;
    const body = anchor.closest('.vf-body');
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
      if (entity) {
        body.style.height = '';
        document.removeEventListener('click', outside, true);
        document.removeEventListener('keyup', outside, true);
      }
      menu.hidePopover?.();
    };
  }, [kind, open]);
  return [anchorRef, menuRef];
}

// One input owns the list and keeps keyboard focus. Opening it does not move
// the form, even when the editor itself is scrolling in a short viewport.
function FieldPicker({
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
  function keyDown(e: any) {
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
  return h(
    'div',
    { className: 'vf-add' },
    libraryIcon(open ? 'search' : 'plus', 16),
    h('input', {
      ref: input,
      role: 'combobox',
      'aria-label': 'Add filter',
      'aria-autocomplete': 'list',
      'aria-expanded': open,
      'aria-controls': open ? id : undefined,
      'aria-activedescendant': open && options[index] ? id + '-' + options[index].key : undefined,
      autoComplete: 'off',
      spellCheck: false,
      placeholder: open ? 'Find a filter…' : 'Add filter',
      value: query,
      onClick: () => (open && !query ? close() : show()),
      onBlur: close,
      onKeyDown: keyDown,
      onChange: (e: any) => {
        pointer.current = false;
        show();
        search(e.target.value);
        highlight(0);
      },
    }),
    libraryIcon('down', 14),
    open &&
      h(
        'div',
        {
          className: 'vf-fields',
          role: 'listbox',
          'aria-label': 'Available filters',
          id,
          ref: list,
          popover: 'manual',
          onMouseDown: (e: any) => e.preventDefault(),
        },
        ...options.map((f, i) =>
          h(
            'div',
            {
              key: f.key,
              id: id + '-' + f.key,
              role: 'option',
              'aria-selected': index === i,
              onMouseMove: () => {
                pointer.current = true;
                highlight(i);
              },
              onClick: () => add(f),
            },
            libraryIcon(fieldIcon(f), 16),
            f.label,
          ),
        ),
        !options.length && h('small', { role: 'status' }, 'No matching filters'),
      ),
  );
}

function EntityPicker({ source, rule, change, field, cache, menu, back }: any) {
  const [query, setQuery] = useState(''),
    [hidden, setHidden] = useState([]),
    [page, setPage] = useState(1);
  const [data, setData] = useState(null as any),
    [error, setError] = useState(''),
    [attempt, retry] = useState(0);
  const key = field.key;
  // Legacy studio rules select a subtree implicitly. Expand only in the picker,
  // and persist explicit children only if the user actually edits the selection.
  if (data?.tree && source.expandStudio) rule = source.expandStudio(rule, data.tree);
  const selection = [...rule.value, ...(rule.exclude || [])];
  const chosen = new Set(selection.map((v) => v.id));
  const search = (s: string) => {
    // When the list opens upward, keep the search input still as results narrow.
    if (data && !menu.current.style.height)
      menu.current.style.height = menu.current.getBoundingClientRect().height + 'px';
    setQuery(s);
    setPage(1);
    setData(null);
  };
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError('');
    const timer = setTimeout(
      async () => {
        try {
          const result = await source.lookup(key, query.trim(), hidden, page, signal, cache);
          if (!signal.aborted)
            setData((prev: any) => ({
              ...result,
              page,
              items: page === 1 ? result.items : [...prev.items, ...result.items],
            }));
        } catch (e) {
          if (!signal.aborted) setError(e.message);
        }
      },
      query && page === 1 ? 150 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, query, hidden, page, attempt, source.revision]);
  const rows = data?.items || [];
  const more = () => {
    if (data?.more && data.page === page) setPage(page + 1);
  };
  const move = (row: any, side: 'value' | 'exclude' | 'remove') => {
    const tree = data?.tree;
    const items =
      tree && tree.byId.has(row.id) ? tree.branch(row.id).map((id: string) => tree.byId.get(id)) : [row];
    change(changeSelection(rule, items, side));
    menu.current.querySelector('input')?.focus({ preventScroll: true });
  };
  const selected = (list: any[], negative: boolean) =>
    list.map((row) =>
      h(
        'div',
        { key: row.id, className: 'vf-option' },
        h(
          'span',
          { className: negative ? 'vf-minus' : 'vf-plus', title: negative ? 'Excluded' : 'Included' },
          negative ? '−' : libraryIcon('check'),
        ),
        h('span', { className: 'vf-name' }, row.name),
        (key !== 'studio' || data?.tree) && filterClose('Remove ' + row.name, () => move(row, 'remove')),
      ),
    );
  const available = rows.filter((row: any) => !chosen.has(row.id));
  return h(
    'div',
    {
      className: 'vf-picker',
      ref: menu,
      id: pluginId + '-entity-picker',
      role: 'dialog',
      'aria-label': 'Choose ' + field.label,
      popover: 'manual',
      onKeyDown: (e: any) => {
        if (e.key !== 'Escape' || e.nativeEvent?.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        back();
      },
    },
    filterSearch('Search ' + (key === 'performer' ? 'performers' : field.label.toLowerCase()), query, search),
    key === 'performer' &&
      h(PickerGenders, {
        genders: source.genders,
        excluded: hidden,
        setExcluded: (list: string[]) => {
          setHidden(list);
          search(query);
        },
      }),
    selection.length > 0 &&
      h(
        'div',
        { className: 'vf-pinned' },
        ...selected(rule.value, false),
        ...selected(rule.exclude || [], true),
      ),
    h(
      'div',
      {
        className: 'vf-results',
        onScroll: (e: any) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) more();
        },
      },
      ...available.map((row: any) =>
        h(
          'div',
          { className: 'vf-option', key: row.id, style: { paddingLeft: Math.min(row.depth || 0, 5) * 14 } },
          filterButton(
            h(
              React.Fragment,
              null,
              h('span', { className: 'vf-plus' }, '+'),
              h(
                'span',
                { className: 'vf-name' },
                row.gender && h(GenderIcon, { gender: row.gender }),
                row.name,
                row.disambiguation && ' (' + row.disambiguation + ')',
              ),
              row.total != null &&
                h('small', { className: row.detailClass }, row.detail || row.total.toLocaleString()),
            ),
            () => move(row, 'value'),
            'vf-quiet vf-include',
            { 'aria-label': 'Include ' + row.name },
          ),
          !field.noExclude &&
            filterButton('−', () => move(row, 'exclude'), 'vf-quiet vf-minus', {
              title: 'Exclude ' + row.name,
              'aria-label': 'Exclude ' + row.name,
            }),
        ),
      ),
      error
        ? h(
            'div',
            { role: 'alert' },
            error,
            ' ',
            filterButton('Retry', () => retry(attempt + 1)),
          )
        : !data || page !== data.page
          ? h('small', { role: 'status' }, 'Loading…')
          : data.more
            ? filterButton('Show more', more, 'vf-quiet')
            : !available.length && h('small', null, 'No more matches'),
    ),
    source.limit &&
      (rule.value.length > source.limit || rule.exclude?.length > source.limit) &&
      h('div', { role: 'alert' }, 'Choose up to ' + source.limit + ' items per list.'),
  );
}

function RuleInput({ field, rule, change }: any) {
  const values = field.options;
  if (field.type === 'choice') {
    return h(
      'div',
      { className: 'vf-choices' },
      ...Object.keys(values).map((v) => {
        const active = rule.value.includes(v);
        return filterButton(
          values[v],
          () =>
            change({
              ...rule,
              value: active ? rule.value.filter((x: string) => x !== v) : [...rule.value, v],
            }),
          active ? 'vf-active' : '',
          { key: v, 'aria-pressed': active },
        );
      }),
    );
  }
  if (field.type === 'flag')
    return h(
      'select',
      {
        'aria-label': field.label,
        value: String(rule.value),
        onChange: (e: any) => change({ ...rule, value: e.target.value === 'true' }),
      },
      h('option', { value: 'true' }, 'Yes'),
      h('option', { value: 'false' }, 'No'),
    );
  const time = field.type === 'duration',
    range = rule.op === 'BETWEEN';
  function input(k: string) {
    const value = rule[k],
      label = field.label + (range ? (k === 'value' ? ' from' : ' to') : ' value');
    return h('input', {
      value: time && typeof value === 'number' ? filterTime(value) : (value ?? ''),
      type: ['number', 'date'].includes(field.type) ? field.type : 'text',
      min: field.type === 'number' ? field.min || 0 : undefined,
      max: field.max,
      maxLength: 300,
      placeholder: time ? 'm:ss' : field.type === 'number' ? (field.max === 100 ? '1–100' : '0') : 'Value',
      title: time ? 'Seconds, m:ss or h:mm:ss' : label,
      'aria-label': label,
      onChange: (e: any) => change({ ...rule, [k]: e.target.value }),
    });
  }
  return h(
    'div',
    { className: 'vf-values' + (range ? ' vf-range' : '') },
    input('value'),
    range && input('value2'),
  );
}

function incompleteHint(field: FilterField, rule: FilterRule) {
  if (rule.op === 'BETWEEN') return 'Enter both ends of the range, lowest first';
  if (field.type === 'duration') return 'Use seconds, m:ss or h:mm:ss';
  if (field.key === 'rating100') return 'Enter a rating from 1 to 100';
  if (field.type === 'entity') return 'Choose a ' + field.key;
  if (field.type === 'choice') return 'Choose at least one option';
  if (field.type === 'date') return 'Enter a valid date';
  if (field.type === 'number') return 'Enter a whole number of 0 or more';
  if (field.type === 'search') return 'Enter a search term';
  return 'Enter a value for ' + field.label;
}
function selectionLabel(r: FilterRule) {
  const included = r.value.length,
    excluded = r.exclude?.length || 0;
  if (!included && !excluded) return 'Choose…';
  if (included + excluded === 1) return included ? r.value[0].name : 'Except ' + r.exclude![0].name;
  return [included && included + ' included', excluded && excluded + ' excluded'].filter(Boolean).join(', ');
}
type Creation = {
  title: string;
  kind?: string;
  folders: any[];
  folder: string;
  tracker?: (reset: () => void, hasRules: boolean) => any;
  needsTracker?: boolean;
  submit: (name: string, folder: string, rules: FilterRule[]) => void;
};

function FilterEditor({
  source,
  rules,
  focus,
  apply,
  close,
  error,
  create,
  currentName,
  busy = false,
}: {
  source: FilterSource;
  rules: FilterRule[];
  focus?: string;
  apply?: (next: FilterRule[], suggested?: string) => void;
  close: () => void;
  error?: string;
  create?: Creation;
  currentName?: string;
  busy?: boolean;
}) {
  const [draft, setDraft] = useState(rules);
  const [customName, setCustomName] = useState(null as string | null),
    [folder, setFolder] = useState(create?.folder || ''),
    [adopt, setAdopt] = useState(false);
  const ready = !create?.needsTracker;
  const fields = new Map(source.fields.map((f) => [f.key, f]));
  const fieldFor = (key: string) => fields.get(key) || nativeField;
  const [picker, setPicker] = useState(focus && fieldFor(focus).type === 'entity' ? focus : '');
  const [count, setCount] = useState(''),
    [target, setTarget] = useState(focus);
  const body = useRef(null),
    cache = useMemo(() => new Map(), []);
  const available = remainingFields(source.fields, draft);
  const normalized = draft.map((r: FilterRule) => {
    const field = fieldFor(r.field);
    if (
      field.type === 'entity' &&
      source.limit &&
      (r.value.length > source.limit || (r.exclude || []).length > source.limit)
    )
      return null;
    return cleanRule(field, r);
  });
  const incomplete = draft.find((_: FilterRule, i: number) => !normalized[i]);
  const valid = ready && !incomplete;
  const suggestion = ready ? shortViewName(source.suggest(normalized.filter(Boolean))) : '';
  const name = customName ?? suggestion;
  const changed = valid && filterIdentity(normalized) !== filterIdentity(rules);
  const offer = !create && changed && !!suggestion && currentName !== suggestion;
  const canSubmit = valid && !busy && (!create || !!name.trim());
  const previewKey = valid ? JSON.stringify(normalized) : '';
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController(),
      { signal } = controller;
    setCount('Counting…');
    const timer = setTimeout(async () => {
      try {
        const total = await source.preview(normalized, signal);
        if (!signal.aborted)
          setCount(total.toLocaleString() + ' matching ' + source.noun + (total === 1 ? '' : 's'));
      } catch {
        if (!signal.aborted) setCount('Count unavailable');
      }
    }, 280);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [previewKey, source.revision, ready]);
  useLayoutEffect(() => {
    const el = body.current;
    const row = Array.from(el.querySelectorAll('[data-rule]')).find(
      (x: any) => x.dataset.rule === target,
    ) as HTMLElement;
    const input =
      el.querySelector('[data-focus]') ||
      row?.querySelector('.vf-values input,.vf-value select,.vf-value button') ||
      row?.querySelector('.vf-operator') ||
      (!draft.length && !window.matchMedia('(pointer:coarse)').matches
        ? el.querySelector('.vf-add input')
        : null);
    input?.focus({ preventScroll: true });
    (row || input)?.scrollIntoView?.({ block: 'nearest' });
  }, [picker, target, ready]);
  const back = () => setPicker('');
  // Escape returns to the value button. Clicking or tabbing away keeps the new focus.
  function dismissPicker() {
    setPicker('');
    setTarget('');
  }
  const [entityAnchor, entityMenu] = useFilterDropdown('entity', picker, dismissPicker);
  function pick(f: FilterField, replace?: string) {
    const next = emptyRule(f);
    setDraft(replace ? draft.map((r: FilterRule) => (r.field === replace ? next : r)) : [...draft, next]);
    setTarget(f.key);
    setPicker(f.type === 'entity' ? f.key : '');
  }
  function remove(key?: string) {
    setDraft(key ? draft.filter((r: FilterRule) => r.field !== key) : []);
    setPicker('');
    setTarget('');
  }
  const done = () => {
    if (!canSubmit) return;
    if (create) create.submit(name.trim(), folder, normalized);
    else apply!(normalized, offer && adopt ? suggestion : undefined);
  };
  return h(
    FilterDialog,
    {
      title: create?.title || (source.noun === 'scene' ? 'Scene' : 'Performer') + ' filters',
      busy,
      close,
      error,
      back: picker ? back : null,
      clearFilters: draft.length > 1 ? () => remove() : undefined,
    },
    h(
      'div',
      {
        className: 'vf-body',
        ref: body,
        inert: busy ? '' : undefined,
        onKeyDown: (e: any) => {
          if (
            !e.nativeEvent?.isComposing &&
            e.key === 'Enter' &&
            e.target.tagName === 'INPUT' &&
            !['search', 'checkbox'].includes(e.target.type)
          ) {
            e.preventDefault();
            done();
          }
          const results = e.target.closest('.vf-results');
          if (!results || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
          const buttons = Array.from(results.querySelectorAll('button:enabled')) as HTMLElement[];
          const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
          const next = buttons[buttons.indexOf(e.target) + step];
          e.preventDefault();
          (next || e.target.closest('.vf-picker').querySelector('input'))?.focus();
        },
      },
      create &&
        h(
          'div',
          { className: 'vf-creation' },
          create.tracker?.(() => {
            setDraft([]);
            setPicker('');
            setTarget('');
            cache.clear();
          }, !!draft.length),
          h(
            'label',
            null,
            'Name',
            h('input', {
              value: name,
              maxLength: 120,
              placeholder: ready ? 'Name' : 'Choose a tracker for a suggestion',
              onChange: (e: any) => setCustomName(e.target.value),
            }),
          ),
          folderSelector(create.folders, create.kind, folder, setFolder),
          ready &&
            customName !== null &&
            h(
              'div',
              { className: 'vf-auto' },
              filterButton('Use suggested name', () => setCustomName(null), 'vf-quiet', {
                title: suggestion,
              }),
              h('span', null, suggestion),
            ),
        ),
      !create && source.scope && h('div', { className: 'vf-context' }, scopeChip(source.scope), 'Tracker'),
      ready &&
        h(
          'div',
          { className: 'vf-rules' },
          ...draft.map((r: FilterRule) => {
            const field = fieldFor(r.field),
              locked = field.type === 'locked',
              entity = field.type === 'entity';
            const change = (next: FilterRule) =>
              setDraft(draft.map((old: FilterRule) => (old === r ? next : old)));
            const opList = fieldOps(field);
            return h(
              'div',
              { key: r.field, 'data-rule': r.field, className: 'vf-rule' },
              h(
                'div',
                { className: 'vf-line' + (locked ? ' vf-locked' : '') },
                locked
                  ? h('span', null, ruleText(field, r), h('small', null, 'Read only'))
                  : h(
                      React.Fragment,
                      null,
                      h(
                        'select',
                        {
                          value: r.field,
                          disabled: !available.length,
                          'aria-label': 'Change field ' + field.label,
                          onChange: (e: any) => pick(fieldFor(e.target.value), r.field),
                        },
                        ...[field, ...available].map((f) =>
                          h('option', { key: f.key, value: f.key }, f.label),
                        ),
                      ),
                      opList.length === 1
                        ? h('span', { className: 'vf-fixed' }, opLabel(field, r.op))
                        : h(
                            'select',
                            {
                              className: 'vf-operator',
                              value: r.op,
                              'aria-label': field.label + ' comparison',
                              onChange: (e: any) => change({ ...r, op: e.target.value }),
                            },
                            ...opList.map((op) => h('option', { key: op, value: op }, opLabel(field, op))),
                          ),
                      h(
                        'div',
                        { className: 'vf-value' },
                        !presenceOp(r.op) &&
                          (entity
                            ? filterButton(
                                h(
                                  React.Fragment,
                                  null,
                                  h('span', null, selectionLabel(r)),
                                  libraryIcon('down', 14),
                                ),
                                () => {
                                  setTarget(r.field);
                                  setPicker(picker === r.field ? '' : r.field);
                                },
                                'vf-field',
                                {
                                  ref: picker === r.field ? entityAnchor : undefined,
                                  title: ruleText(field, r),
                                  onKeyDown: (e: any) => {
                                    if (e.key === 'ArrowDown' && picker !== r.field) {
                                      e.preventDefault();
                                      e.currentTarget.click();
                                    }
                                  },
                                  'aria-haspopup': 'dialog',
                                  'aria-controls':
                                    picker === r.field ? pluginId + '-entity-picker' : undefined,
                                  'aria-label': 'Choose ' + field.label,
                                  'aria-expanded': picker === r.field,
                                },
                              )
                            : h(RuleInput, { rule: r, field, change })),
                      ),
                    ),
                filterClose('Remove ' + field.label, () => remove(r.field)),
              ),
              picker === r.field &&
                entity &&
                h(EntityPicker, { source, rule: r, change, field, cache, menu: entityMenu, back }),
            );
          }),
          !!available.length &&
            h(FieldPicker, {
              fields: available,
              pick,
              onOpen: dismissPicker,
            }),
        ),
      offer &&
        h(
          'div',
          { className: 'vf-suggestion' },
          currentName
            ? h(
                'label',
                null,
                h('input', {
                  type: 'checkbox',
                  checked: adopt,
                  onChange: (e: any) => setAdopt(e.target.checked),
                }),
                h('span', null, 'Use suggested name on save', h('strong', null, suggestion)),
              )
            : h('span', null, 'Suggested name', h('strong', null, suggestion)),
        ),
    ),
    h(
      'div',
      { className: 'vf-footer' },
      h(
        'span',
        { role: 'status' },
        !ready ? '' : incomplete ? incompleteHint(fieldFor(incomplete.field), incomplete) : count,
      ),
      filterButton('Cancel', close, 'vf-quiet', { disabled: busy }),
      filterButton(create ? 'Create ' + listNoun : 'Apply', done, 'vf-primary', { disabled: !canSubmit }),
    ),
  );
}

// React Router v5 asks synchronously. Block first, then replay the destination after
// the async decision. Writes and intra-view draft changes can navigate explicitly.
function useViewGuard(history: any, dirty: boolean, prompt: (resume: () => void) => void) {
  const allowing = useRef(false);
  function proceed(run: () => void) {
    allowing.current = true;
    try {
      run();
    } finally {
      allowing.current = false;
    }
  }
  useEffect(() => {
    if (!history?.block || !dirty) return;
    return history.block((dest: any, action: string) => {
      if (allowing.current) return;
      if (pluginId === 'stash-completionist' && action === 'POP' && dest.pathname === PATH) return;
      if (
        action === 'REPLACE' &&
        dest.pathname === history.location.pathname &&
        dest.hash === history.location.hash
      )
        return;
      prompt(() => proceed(() => history[action === 'PUSH' ? 'push' : 'replace'](dest)));
      return false;
    });
  }, [history, dirty]);
  return proceed;
}

function leaveDialog(
  resume: (saved: boolean) => void,
  close: () => void,
  save: () => Promise<boolean>,
  busy: boolean,
  error: string,
) {
  const leave = (saved: boolean) => {
    close();
    resume(saved);
  };
  return h(
    FilterDialog,
    { title: 'Unsaved changes', close, busy, error, compact: true },
    h('div', { className: 'vf-body' }, 'Save your changes to this ' + listNoun + ' before leaving?'),
    h(
      'div',
      { className: 'vf-footer' },
      filterButton('Keep editing', close, 'vf-quiet', { disabled: busy }),
      filterButton('Discard changes', () => leave(false), '', { disabled: busy }),
      filterButton(
        'Save and leave',
        async () => {
          if (await save()) leave(true);
        },
        'vf-primary',
        { disabled: busy },
      ),
    ),
  );
}
