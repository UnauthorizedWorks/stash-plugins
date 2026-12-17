function describe(kind: Kind, filters: any) {
  const tags = [
    filters.q,
    kind === 'performers' && filters.genders?.map((g: string) => genderLabels[g]).join(' or '),
    filters.rating === 'yes' ? 'Rated' : filters.rating === 'no' ? 'Unrated' : '',
    filters.played === 'yes' ? 'Played' : filters.played === 'no' ? 'Unplayed' : '',
    filters.o === 'yes' ? 'O-count ≥ 1' : filters.o === 'no' ? 'O-count 0' : '',
    ...['studios', 'performers', 'tags'].flatMap((k) => (filters[k] || []).map((x: any) => x.name)),
    Object.keys(filters.base || {}).length ? 'Stash search' : '',
  ].filter(Boolean);
  return tags.join(' · ') || 'All ' + kind;
}
// A history traversal can happen while a drag is being saved. Let it finish before
// opening the next board, keeping each board's optimistic state local to its route.
let pendingWrites = Promise.resolve();
function orderedRequest(args: any) {
  const result = pendingWrites.then(() => rpc(args));
  pendingWrites = result.then(() => {}, () => {});
  return result;
}
function EditableTitle({ title, locked, rename }: any) {
  const [editing, edit] = useState(false);
  if (!editing)
    return h('button', {
      type: 'button', className: 'tm-rename', disabled: locked,
      title: 'Click to rename saved view', onClick: () => edit(true),
    }, h('span', null, title), icon('Pen'));
  return h('input', {
    className: 'tm-rename-input',
    'aria-label': 'Saved view name',
    autoFocus: true,
    maxLength: 120,
    defaultValue: title,
    onFocus: (e: any) => e.currentTarget.select(),
    onKeyDown: (e: any) => {
      if (e.nativeEvent.isComposing || !['Escape', 'Enter'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') e.currentTarget.value = title;
      e.currentTarget.blur();
    },
    onBlur: (e: any) => {
      const name = e.currentTarget.value.trim();
      edit(false);
      if (name && name !== title) rename(name);
    },
  });
}
const viewDragType = 'application/x-tier-maker-view';
function App() {
  const { useHistory, useLocation, Redirect } = api.libraries.ReactRouterDOM;
  const history = useHistory(), location = useLocation();
  const [library, setLibrary] = useState(null);
  const [collapsed, setCollapsed] = useState(sidebarCollapsed);
  const [folded, setFolded] = useState(foldedFolders);
  function collapse(value: boolean) {
    setCollapsed(value);
    try { localStorage.setItem('tm-sidebar-collapsed', String(value)); } catch {}
  }
  function fold(id: string, value: boolean) {
    setFolded((current: Set<string>) => {
      const next = new Set(current);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  useLayoutEffect(() => {
    try { localStorage.setItem('tm-sidebar-folders', JSON.stringify([...folded])); } catch {}
  }, [folded]);
  const selection = useMemo(() => readView(location), [location]);
  if (!selection) {
    const path = location.pathname.replace(/\/$/, '');
    const to = path === PATH ? landingPath(location.search)
      : viewPath(path.startsWith(PATH + '/performers/') ? 'performers' : 'scenes');
    return h(Redirect, { to });
  }
  return h(Workspace, {
    key: location.pathname + location.hash,
    history, selection, library, setLibrary, collapsed, collapse, folded, fold,
  });
}
function Workspace({
  history, selection, library, setLibrary, collapsed, collapse, folded, fold,
}: any) {
  const { kind, view, filters } = selection;
  const [board, setBoard] = useState(null),
    [matches, setMatches] = useState({ ids: new Set<string>(), playTimes: null });
  const eligible = matches.ids;
  const [dialog, setDialog] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [attempt, retry] = useState(0);
  const confirmed = useRef(null),
    draggedView = useRef(null),
    sequence = useRef(0),
    epoch = useRef(0);
  const locked = busy || saving;
  const saved = library?.views.find((v: any) => v.kind === kind && v.id === view);
  const editing = saved || library?.views.find((v: any) => v.kind === kind && v.id === selection.edited);
  const activeFilters = saved?.filters || filters;
  const signature = filterKey(activeFilters);
  const close = () => setDialog('');
  const report = (e: any) => setError(errorText(e));
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setError('');
    setBoard(null);
    (async () => {
      await pendingWrites;
      if (signal.aborted) return;
      const lib = await rpc({ op: 'library', kind });
      if (signal.aborted) return;
      setLibrary(lib);
      const found = lib.views.find((v: any) => v.kind === kind && v.id === view);
      if (view !== 'all' && view !== 'draft' && !found) {
        history.replace(viewPath(kind));
        return;
      }
      try {
        sessionStorage.setItem('tm-active', JSON.stringify(selection));
      } catch {}
      const query = found?.filters || filters;
      const order = lib.orders?.[view] || '';
      const pool = await matching(kind, query, signal, order);
      if (signal.aborted) return;
      const data = await orderedRequest({ op: 'open', kind, view, order, ids: [...pool.ids], signature: filterKey(query) });
      if (signal.aborted) return;
      setMatches(pool);
      confirmed.current = data;
      setBoard(data);
    })()
      .catch((e) => {
        if (!signal.aborted) report(e);
      })
      .finally(() => {
        if (!signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    const warn = (e: any) => {
      e.preventDefault();
      e.returnValue = '';
    };
    if (saving) window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saving]);
  function optimistic(b: any, m: Move) {
    const hand = b.hand.filter((id: string) => id !== m.item);
    if (!m.tier) hand.unshift(m.item);
    return { ...b, hand, rows: moveRows(b.rows, m) };
  }
  function commit(op: string, args: any) {
    if (busy || !confirmed.current || (saving && op !== 'move')) return;
    const ticket = ++sequence.current,
      run = epoch.current;
    setError('');
    if (op === 'move') {
      setSaving(true);
      setBoard((b: any) => optimistic(b, args));
    } else setBusy(true);
    pendingWrites = pendingWrites
      .then(async () => {
        if (run !== epoch.current) return;
        const base = confirmed.current;
        const request: any = { ...args, kind, view, op, rev: base.rev, generation: base.generation };
        let pool;
        if (op === 'next' || op === 'sort' || op === 'unskip') {
          request.order = op === 'sort' ? args.order : base.order || '';
          pool = await matching(kind, activeFilters, undefined, request.order);
          request.signature = signature;
          request.ids = [...pool.ids];
        }
        if (op === 'undo') request.visible = eligible.has(base.undo.item);
        const data = await rpc(request);
        if (data.move) data.rows = moveRows(base.rows, data.move);
        const result = { ...base, ...data };
        confirmed.current = result;
        if (ticket === sequence.current) {
          if (pool) setMatches(pool);
          setBoard(result);
          setDialog('');
          setBusy(false);
          setSaving(false);
        }
      })
      .catch((e: any) => {
        epoch.current++;
        setBoard(confirmed.current);
        setSaving(false);
        setBusy(false);
        close();
        report(e);
        confirmed.current = null;
      });
  }
  async function manage(op: string, args: any) {
    if (locked) return;
    if (
      op === 'deleteView' &&
      !confirm('Delete this view and its candidate progress? All placements will remain.')
    )
      return;
    if (op === 'deleteFolder' && !confirm('Remove this folder? Saved views will move to the top level.'))
      return;
    setError('');
    setBusy(true);
    const source = history.location;
    try {
      const data = await orderedRequest({
        ...args,
        op,
        kind: args.kind || kind,
        fromView: view,
        signature: op === 'saveView' ? filterKey(args.filters) : signature,
      });
      if (source !== history.location) return;
      setLibrary(data);
      close();
      if (op === 'saveView') {
        if (data.id !== view) history.push(viewPath(kind, data.id));
        else if (filterKey(args.filters) !== signature) retry((n: number) => n + 1);
      }
      if (op === 'deleteView') history.replace(viewPath(kind));
      if (op === 'moveView' && args.folder) fold(args.folder, false);
      if (op === 'deleteFolder') fold(args.id, false);
    } catch (e) {
      close();
      report(e);
    } finally {
      setBusy(false);
    }
  }
  function folder(row?: any, section = kind) {
    const name = prompt(row ? 'Rename folder' : 'New folder for ' + section, row?.name || '');
    if (name?.trim()) manage('saveFolder', { kind: section, id: row?.id, name });
  }
  function section(k: Kind) {
    const views = library.views.filter((v: any) => v.kind === k);
    function dropTarget(folder: string | null) {
      const accepts = () => !locked && draggedView.current?.kind === k && draggedView.current.folder !== folder;
      return {
        onDragOver: (e: any) => {
          if (!accepts()) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          e.currentTarget.classList.add('tm-drop-target');
        },
        onDragLeave: (e: any) => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('tm-drop-target');
        },
        onDrop: (e: any) => {
          e.currentTarget.classList.remove('tm-drop-target');
          if (!accepts() || e.dataTransfer.getData(viewDragType) !== draggedView.current.id) return;
          e.preventDefault();
          const { id } = draggedView.current;
          draggedView.current = null;
          manage('moveView', { kind: k, id, folder });
        },
      };
    }
    const link = (v: any) => {
      const active = kind === k && view === v.id;
      return h(
        api.libraries.ReactRouterDOM.Link,
        {
          key: v.id,
          to: viewPath(k, v.id),
          className: 'tm-btn tm-link' + (active ? ' tm-active' : ''),
          'aria-current': active ? 'page' : undefined,
          draggable: v.id !== 'all' && !locked,
          onDragStart: (e: any) => {
            if (v.id === 'all' || locked) return e.preventDefault();
            draggedView.current = v;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData(viewDragType, v.id);
          },
          onDragEnd: (e: any) => {
            draggedView.current = null;
            e.currentTarget.closest('aside')?.querySelectorAll('.tm-drop-target')
              .forEach((el: Element) => el.classList.remove('tm-drop-target'));
          },
          onClick: (e: any) => {
            if (active && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) e.preventDefault();
          },
        },
        icon(v.id !== 'all' ? 'Bookmark' : k === 'scenes' ? 'Film' : 'User'),
        v.name,
      );
    };
    return h(
      'section',
      { key: k },
      h('div', { className: 'tm-top-level', ...dropTarget(null) },
        h(
          'div',
          { className: 'tm-heading' },
          label(k) + 's',
          btn('New ' + k + ' folder', () => folder(null, k), 'FolderPlus', '', locked, true),
        ),
        link({ id: 'all', name: 'All ' + k }),
        ...views.filter((v: any) => !v.folder).map(link),
      ),
      ...library.folders
        .filter((f: any) => f.kind === k)
        .map((f: any) =>
          h(
            'div',
            { key: f.id, ...dropTarget(f.id) },
            h(
              'div',
              { className: 'tm-folder' },
              btn(
                f.name,
                () => fold(f.id, !folded.has(f.id)),
                folded.has(f.id) ? 'Folder' : 'FolderOpen',
                'tm-link',
                false, false, { 'aria-expanded': !folded.has(f.id) },
              ),
              btn('Rename ' + f.name, () => folder(f, k), 'Pen', '', locked, true),
              btn('Delete ' + f.name, () => manage('deleteFolder', f), 'Times', '', locked, true),
            ),
            !folded.has(f.id) &&
              h(
                'div',
                { className: 'tm-folder-views' },
                ...views.filter((v: any) => v.folder === f.id).map(link),
              ),
          ),
        ),
    );
  }
  const title = saved?.name || describe(kind, filters);
  const disabled = locked || !board || !confirmed.current;
  const hasFilters = describe(kind, activeFilters) !== 'All ' + kind;
  return h(
    'div',
    { className: 'tm-root' + (collapsed ? ' tm-collapsed' : '') },
    !collapsed &&
      h(
        Sidebar,
        { ready: !!library },
        h('h2', null, icon('LayerGroup'), 'Tier Maker'),
        library && section('scenes'),
        library && section('performers'),
        btn('New view', () => setDialog('new'), 'Plus', 'tm-link tm-new', locked),
      ),
    h(
      'main',
      null,
      h(
        'header',
        { className: 'tm-head' },
        btn(collapsed ? 'Show sidebar' : 'Hide sidebar', () => collapse(!collapsed), 'Bars', '', false, true,
          { 'aria-expanded': !collapsed }),
        h('div', { className: 'tm-title' }, h('small', null, kind),
          h('h1', { title }, saved ? h(EditableTitle, {
            title, locked, rename: (name: string) => manage('renameView', { id: saved.id, name }),
          }) : title)),
        saving && h('small', { role: 'status' }, 'Saving…'),
        btn(
          editing ? 'Edit view' : 'Filter & save',
          () => setDialog('view'),
          'Filter',
          hasFilters ? 'tm-active' : '',
          locked,
        ),
        btn('Refresh board', () => retry(attempt + 1), 'Sync', '', locked, true),
        btn('Undo', () => commit('undo', {}), 'Undo', '', disabled || !board?.undo),
        btn('Edit tiers', () => setDialog('tiers'), 'SlidersH', '', disabled),
        btn('Review ratings…', () => setDialog('ratings'), 'Eye', 'tm-review', disabled, false,
          { 'aria-haspopup': 'dialog' }),
      ),
      error &&
        h(
          'div',
          { className: 'tm-error', role: 'alert' },
          error,
          btn('Reload', () => retry(attempt + 1), 'Sync', '', locked),
        ),
      board
        ? h(Board, {
            key: kind + view,
            entry: history.location.key || kind + '-' + view,
            kind,
            board,
            visible: eligible,
            playTimes: matches.playTimes,
            busy: busy || !confirmed.current,
            saving,
            act: commit,
            showFilters: () => setDialog('view'),
          })
        : !error &&
            h(
              'div',
              { className: 'tm-loading', role: 'status' },
              icon('LayerGroup'),
              'Loading ' + kind + '…',
            ),
    ),
    (dialog === 'view' || dialog === 'new') && library &&
      h(ViewEditor, {
        kind,
        view: dialog === 'new' ? undefined : editing,
        draft: dialog === 'view' && view === 'draft' ? history.location.state?.tierMaker : undefined,
        folders: library.folders,
        filters: dialog === 'new' ? {} : activeFilters,
        locked,
        apply: (f: any, draft: any) => {
          const source = dialog === 'new' ? undefined : editing;
          const unchanged = (source?.name || '') === draft.name && (source?.folder || '') === draft.folder;
          const target = unchanged && source && filterKey(source.filters) === filterKey(f)
            ? viewPath(kind, source.id)
            : unchanged && describe(kind, f) === 'All ' + kind && !source
              ? viewPath(kind)
              : viewPath(kind, 'draft', f, source?.id);
          close();
          if (target !== history.location.pathname + history.location.hash) history.push(target, { tierMaker: draft });
          else if (view === 'draft') history.replace(target, { tierMaker: draft });
        },
        save: (a: any) => manage('saveView', a),
        manage,
        close,
      }),
    dialog === 'tiers' && board && h(Editor, { board, close, save: (a: any) => commit('configure', a) }),
    dialog === 'ratings' && board && h(Ratings, { kind, board, eligible, close }),
  );
}
function OpenInTierMaker({ kind, filter }: any) {
  const history = api.libraries.ReactRouterDOM.useHistory();
  return btn('Open in Tier Maker', () => {
    const filters = { base: filter.makeFilter(), q: filter.makeFindFilter().q || '' };
    history.push(viewPath(kind, 'draft', filters));
  }, 'LayerGroup');
}
function NavItem() {
  const { Nav, Button } = api.libraries.Bootstrap,
    Link = api.libraries.ReactRouterDOM.NavLink;
  return h(
    Nav.Link,
    { as: 'div', eventKey: PATH, className: 'col-4 col-sm-3 col-md-2 col-lg-auto' },
    h(
      Button,
      {
        as: Link,
        to: PATH,
        className:
          'minimal p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center',
      },
      icon('LayerGroup', 'fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0'),
      h('span', null, 'Tier Maker'),
    ),
  );
}
api.register.route(PATH, App);
api.patch.before('MainNavBar.MenuItems', (...args: any[]) => {
  const props = args[0];
  if (props) {
    const children = React.Children.toArray(props.children);
    if (!children.some((x: any) => x.type === NavItem))
      children.push(h(NavItem, { key: 'stash-tier-maker' }));
    args[0] = { ...props, children };
  }
  return args;
});
for (const kind of ['scenes', 'performers'] as Kind[]) {
  api.patch.after(label(kind) + 'List', (props: any, ...rest: any[]) => {
    const list = rest.at(-1),
      filter = props?.filter;
    if (!props?.[kind]?.length || !filter?.makeFilter || !filter?.makeFindFilter) return list;
    return h(
      React.Fragment,
      null,
      h('div', { className: 'tm-import' }, h(OpenInTierMaker, { kind, filter })),
      list,
    );
  });
}
