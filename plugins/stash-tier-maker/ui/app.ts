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
function orderedRequest(task: () => Promise<any>) {
  const result = pendingWrites.then(task);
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
function tierEntries(library: any, kind: Kind, view: string): LibraryEntry[] {
  if (!library) return [];
  const folders = (library.folders || []).map((f: any) => ({...f, group:f.kind, directory:true}));
  return folders.concat(library.views.map((v: any) => {
    const subjects: ArtSubject[] = [];
    for (const entity of ['performer','studio','tag'] as const) {
      const field = entity + 's', criterion = v.filters.base?.[field];
      for (const item of v.filters[field] || []) subjects.push({kind:entity,id:String(item.id),name:item.name});
      // Only explicit positive criteria from imported Stash searches can feature in the cover.
      if (['INCLUDES','INCLUDES_ALL'].includes(criterion?.modifier) && Array.isArray(criterion.value)) {
        const excluded = new Set((criterion.excludes || []).map(String));
        for (const id of criterion.value.map(String)) {
          if (!excluded.has(id)) subjects.push({kind:entity,id});
        }
      }
    }
    return {id:v.id, name:v.name, group:v.kind, parent:v.folder, active:v.kind===kind && v.id===view,
      subjects:uniqueSubjects(subjects), search:describe(v.kind,v.filters)};
  }));
}
function App() {
  const { useHistory, useLocation, Redirect } = api.libraries.ReactRouterDOM;
  const history = useHistory(), location = useLocation();
  const [library, setLibrary] = useState(null);
  const selection = useMemo(() => readView(location), [location]);
  const path = location.pathname.replace(/\/$/, '');
  const home = path === PATH;
  if (home && new URLSearchParams(location.search).has('selection')) return h(Redirect, {to:importedPath()});
  if (!selection && !home)
    return h(Redirect, {to:viewPath(path.startsWith(PATH + '/performers/') ? 'performers' : 'scenes')});
  return h(Workspace, {
    key: location.pathname + location.hash,
    history, home, selection:selection || {kind:'scenes',view:'',filters:{}}, library, setLibrary,
  });
}
function Workspace({history, home = false, selection, library, setLibrary}: any) {
  const { kind, view, filters } = selection;
  const [board, setBoard] = useState(null),
    [matches, setMatches] = useState({ ids: new Set<string>(), playTimes: null });
  const eligible = matches.ids;
  const [dialog, setDialog] = useState(''),
    [error, setError] = useState(''),
    [opening, setOpening] = useState(true),
    [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempt, retry] = useState(0);
  const confirmed = useRef(null),
    sequence = useRef(0),
    epoch = useRef(0);
  const locked = opening || busy || saving;
  // A failed library check must keep the provisional board read-only even
  // when a drag that was already saving subsequently succeeds.
  const readOnly = busy || !confirmed.current || (!opening && board?.remaining == null);
  const saved = library?.views.find((v: any) => v.kind === kind && v.id === view);
  const editing = saved || library?.views.find((v: any) => v.kind === kind && v.id === selection.edited);
  const activeFilters = saved?.filters || filters;
  const signature = useMemo(() => filterKey(activeFilters), [activeFilters]);
  const close = () => setDialog('');
  const report = (e: any) => setError(errorText(e));
  function stopWrites(e: any) {
    epoch.current++;
    setBoard(confirmed.current);
    confirmed.current = null;
    setSaving(false);
    setBusy(false);
    close();
    report(e);
  }
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const run = epoch.current;
    setOpening(true);
    setError('');
    setBoard(null);
    confirmed.current = null;
    (async () => {
      await pendingWrites;
      if (signal.aborted) return;
      const { snapshot, ...lib } = await rpc({ op: 'library', kind, view, snapshot: view === 'all' }, signal);
      if (signal.aborted) return;
      setLibrary(lib);
      if (home) return;
      const found = lib.views.find((v: any) => v.kind === kind && v.id === view);
      if (view !== 'all' && view !== 'draft' && !found) {
        history.replace(viewPath(kind));
        return;
      }

      const query = found?.filters || filters;
      const order = lib.orders?.[view] || '';
      if (snapshot) {
        const ids = new Set<string>(snapshot.hand);
        for (const tier of snapshot.tiers)
          for (const id of snapshot.rows[tier.id]) ids.add(id);
        setMatches({ ids, playTimes: null });
        if (snapshot.generation != null) confirmed.current = snapshot;
        setBoard(snapshot);
      }
      const pool = await matching(kind, query, signal, order);
      if (signal.aborted) return;
      // Only the final reconciliation shares the write queue. Drags can save
      // against the server snapshot while Stash is still finding matches.
      await orderedRequest(async () => {
        if (signal.aborted || run !== epoch.current) return;
        const base = confirmed.current, ticket = sequence.current;
        const data = await rpc({
          op: 'open', kind, view, order, ids: [...pool.ids], signature: filterKey(query),
          ...(base && { resume: true, rev: base.rev, generation: base.generation, include_rows: false }),
        }).catch(stopWrites);
        if (!data) return;
        confirmed.current = { ...base, ...data };
        if (signal.aborted) return;
        setMatches(pool);
        // A newer drag already updated the displayed rows and will save next.
        if (ticket === sequence.current) setBoard(confirmed.current);
      });
    })()
      .catch((e) => {
        if (!signal.aborted && run === epoch.current) report(e);
      })
      .finally(() => {
        if (!signal.aborted) setOpening(false);
      });
    return () => controller.abort();
  }, [attempt]);
  useUnloadWarning(saving);
  function optimistic(b: any, m: Move) {
    const hand = b.hand.filter((id: string) => id !== m.item);
    if (!m.tier) hand.unshift(m.item);
    return { ...b, hand, rows: moveRows(b.rows, m) };
  }
  function commit(op: string, args: any) {
    const advance = op === 'next' && board.upcoming?.length;
    if (readOnly || !confirmed.current || (op !== 'move' && (opening || (saving && !advance)))) return;
    const ticket = ++sequence.current,
      run = epoch.current;
    setError('');
    if (advance) {
      // Show the prefetched hand now. The normal draw still rechecks Stash
      // and serializes any new drags behind its revision check.
      setSaving(true);
      setBoard((b: any) => ({
        ...b, hand: b.upcoming, upcoming: [], remaining: b.remaining - b.upcoming.length,
        skipped: b.skipped + b.hand.length, back: b.hand.length ? 'batch' : b.back,
      }));
    } else if (op === 'move') {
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
          request.include_rows = false;
          request.ids = [...pool.ids];
        }
        if (op === 'undo') request.visible = eligible.has(base.undo.item);
        const data = await rpc(request);
        // A resumed hand already excludes items placed in another view.
        // The stored session catches up when the full matches arrive.
        if (data.move && base.remaining == null) {
          const moved = optimistic(base, data.move);
          data.rows = moved.rows;
          data.hand = moved.hand;
        } else if (data.move) data.rows = moveRows(base.rows, data.move);
        const result = { ...base, ...data };
        confirmed.current = result;
        if (pool) setMatches(pool);
        if (ticket === sequence.current) {
          // The server confirmed our last optimistic move. Keep the rendered rows.
          setBoard((current: any) => op === 'move' ? { ...result, rows: current.rows } : result);
          setDialog('');
          setBusy(false);
          setSaving(false);
        }
      })
      .catch(stopWrites);
  }
  async function manage(op: string, args: any) {
    if (locked) return;
    if (
      op === 'deleteView' &&
      !confirm('Delete this view and its candidate progress? All placements will remain.')
    )
      return;

    setError('');
    setBusy(true);
    const source = history.location;
    try {
      const data = await orderedRequest(() => rpc({
        ...args,
        op,
        kind: args.kind || kind,
        fromView: home || (args.kind && args.kind !== kind) ? undefined : view,
        signature: op === 'saveView' ? filterKey(args.filters) : signature,
      }));
      if (source !== history.location) return;
      setLibrary(data);
      close();
      if (op === 'saveView') {
        if (data.id !== view) history.push(viewPath(args.kind || kind, data.id), {libraryPath:path});
        else if (filterKey(args.filters) !== signature) retry((n: number) => n + 1);
      }
      if (op === 'deleteView') history.replace(viewPath(kind));

    } catch (e) {
      close();
      report(e);
    } finally {
      setBusy(false);
    }
  }
  const path: LibraryPath = home ? readLibraryPath(history.location.search)
    : history.location.state?.libraryPath || (saved?.folder ? {[kind]:saved.folder} : {});
  const entries = useMemo(() => tierEntries(library,kind,view),[library,kind,view]);
  const newKind = dialog === 'new-performers' ? 'performers' : dialog === 'new-scenes' ? 'scenes' : kind;
  const creating = dialog.startsWith('new');
  const browser = useLibraryBrowser({
    title:'Tier Maker', home, path, entries, ready:!!library, locked,
    groups: (['scenes','performers'] as Kind[]).map(k=>({
      id:k,label:label(k)+'s',glyph:k==='scenes'?'scene':'performer',
      fixed:{id:'all',group:k,name:'All '+k,active:kind===k&&view==='all'},
      createView:()=>setDialog('new-'+k),
    })),
    navigate(next, replace) {
      if(replace&&!home) {
        history.replace({...history.location,state:{...history.location.state,libraryPath:next}});
        return;
      }
      const query = libraryQuery(next);
      const target = PATH + (query ? '?' + query : '');
      if (target !== history.location.pathname + history.location.search)
        history[replace?'replace':'push'](target);
    },
    open(x) {
      const libraryPath=x.id==='all'?path:{...path,[x.group]:x.parent||''};
      history.push(viewPath(x.group as Kind,x.id), {libraryPath});
    },
    async change(action,args) {
      const op = action==='move' ? 'moveItems' : action==='remove' ? 'deleteFolder'
        : action==='rename' && !entries.find(x=>x.id===args.id)?.directory ? 'renameView' : 'saveFolder';
      const lib = await orderedRequest(()=>rpc({...args,op}));
      setLibrary(lib);
    },
  });
  const sidebar = librarySidebar(browser, !home && h('div',{className:'lb-footer'},
    btn('New view',()=>setDialog('new'),'Plus','tm-new',locked)));
  const editor = (dialog === 'view' || creating) && library && h(ViewEditor, {
    kind:newKind, view:creating ? undefined : editing,
    draft:dialog==='view' && view==='draft' ? history.location.state?.tierMaker : undefined,
    folders:library.folders, defaultFolder:browser.here(newKind),
    filters:creating ? {} : activeFilters, locked,
    apply:(f:any, draft:any)=>{
      const source = creating ? undefined : editing;
      const unchanged = (source?.name || '') === draft.name && (source?.folder || '') === draft.folder;
      const target = unchanged && source && filterKey(source.filters) === filterKey(f)
        ? viewPath(newKind,source.id)
        : unchanged && describe(newKind,f) === 'All '+newKind && !source
          ? viewPath(newKind) : viewPath(newKind,'draft',f,source?.id);
      close();
      const state = {tierMaker:draft,libraryPath:path};
      if (target !== history.location.pathname + history.location.hash) history.push(target,state);
      else if (view === 'draft') history.replace(target,state);
    },
    save:(a:any)=>manage('saveView',{...a,kind:newKind}),manage,close,
  });
  if (home) return h('div',{className:'tm-root'},sidebar,
    h('main',null,error && h('div',{className:'tm-error',role:'alert'},error,
      btn('Retry',()=>retry(attempt+1),'Sync','',locked)),
      (!error || library) && h(LibraryPane,{browser})),
    libraryDialogs(browser),editor);
  const title = saved?.name || describe(kind, filters);
  const disabled = locked || readOnly;
  const hasFilters = describe(kind, activeFilters) !== 'All ' + kind;
  return h(
    'div',
    { className: 'tm-root' },
    sidebar, libraryDialogs(browser),
    h(
      'main',
      null,
      h(
        'header',
        { className: 'tm-head' },
        browser.expand,
        browser.hidden && lbButton('Library home',()=>browser.navigate(path),'home'),
        h('div', { className: 'tm-title' }, saved?.folder ? libraryBread(browser,browser.config.groups.find(g=>g.id===kind)!,saved.folder) : h('small', null, kind),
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
            busy: readOnly,
            opening,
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
    editor,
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
register('Tier Maker', 'faLayerGroup');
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
