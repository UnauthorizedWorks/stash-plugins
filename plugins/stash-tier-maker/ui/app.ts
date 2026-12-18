function describe(kind: Kind, filters: any) {
  const tags = [
    filters.q, ruleSummary(boardFields(kind),filters.rules||[]),
    ...filterEntityKeys.flatMap(k=>(filters[k+'_exclude']||[]).map((x:any)=>'except '+x.name)),
    kind === 'performers' && filters.genders?.map((g: string) => genderLabels[g]).join(' or '),
    filters.rating === 'yes' ? 'Rated' : filters.rating === 'no' ? 'Unrated' : '',
    filters.played === 'yes' ? 'Played' : filters.played === 'no' ? 'Unplayed' : '',
    filters.o === 'yes' ? 'O-count ≥ 1' : filters.o === 'no' ? 'O-count 0' : '',
    ...['studios', 'performers', 'tags'].flatMap((k) => (filters[k] || []).map((x: any) => x.name)),
    Object.keys(filters.base || {}).length ? 'Stash search' : '',
  ].filter(Boolean);
  return tags.join(', ') || 'All ' + kind;
}
// A history traversal can happen while a drag is being saved. Let it finish before
// opening the next board, keeping each board's optimistic state local to its route.
let pendingWrites = Promise.resolve();
function orderedRequest(task: () => Promise<any>) {
  const result = pendingWrites.then(task);
  pendingWrites = result.then(() => {}, () => {});
  return result;
}

function tierEntries(library: any, kind: Kind, view: string): LibraryEntry[] {
  if (!library) return [];
  const folders = (library.folders || []).map((f: any) => ({...f, group:f.kind, directory:true}));
  return folders.concat(library.views.map((v: any) => {
    const subjects: ArtSubject[] = [];
    for (const entity of ['performer','studio','tag'] as const) {
      const field = entity + 's', criterion = v.filters.base?.[field];
      const excluded=new Set([...(v.filters[entity+'_exclude']||[]).map((x:any)=>x.id),
        ...(Array.isArray(criterion?.excludes)?criterion.excludes.map(String):[]),
        ...(criterion?.modifier==='EXCLUDES'&&Array.isArray(criterion.value)?criterion.value.map(String):[])]);
      for (const item of v.filters[field] || []) if(!excluded.has(String(item.id)))subjects.push({kind:entity,id:String(item.id),name:item.name});
      // Only explicit positive criteria from imported Stash searches can feature in the cover.
      if (['INCLUDES','INCLUDES_ALL'].includes(criterion?.modifier) && Array.isArray(criterion.value)) {
        for (const id of criterion.value.map(String)) {
          if (!excluded.has(id)) subjects.push({kind:entity,id});
        }
      }
    }
    const search=ruleSummary(boardFields(v.kind),boardRules(v.kind,v.filters));
    return {id:v.id, name:v.name, group:v.kind, parent:v.folder, active:v.kind===kind && v.id===view,
      subjects:uniqueSubjects(subjects), search};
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
      const orderFrom = view==='draft' && history.location.state?.orderFrom;
      const order = lib.orders?.[orderFrom || view] || '';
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
          ...(orderFrom && {orderFrom}),
          ...(base && { resume: true, rev: base.rev, generation: base.generation, include_rows: false }),
        }).catch(stopWrites);
        if (!data) return;
        if(orderFrom&&!signal.aborted){
          const {orderFrom:_,...state}=history.location.state;
          history.replace({...history.location,state});
        }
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
  const names=useNativeLabels(activeFilters.base);
  const rules=useMemo(()=>boardRules(kind,activeFilters,names),[kind,activeFilters,names]);
  const [proposedTitle,setProposedTitle]=useState(history.location.state?.proposedTitle || '');
  const dirty=!!editing&&!saved&&filterIdentity(rules)!==filterIdentity(boardRules(kind,editing.filters));
  const [leaving,setLeaving]=useState(null);
  const proceed=useViewGuard(history,dirty,resume=>setLeaving(()=>resume));
  useUnloadWarning(saving||dirty);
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
  async function manage(op: string, args: any, stay=false, fresh=false) {
    if (locked) return;
    if (
      op === 'deleteView' &&
      !confirm('Delete this tier list and its candidate progress? All placements will remain.')
    )
      return;

    setError('');
    setBusy(true);
    const source = history.location;
    const targetKind = args.kind || kind;
    try {
      const data = await orderedRequest(() => rpc({
        ...args,
        op,
        kind: targetKind,
        fromView: fresh || home || targetKind !== kind ? undefined : view,
        signature: op === 'saveView' ? filterKey(args.filters) : signature,
      }));
      if (source !== history.location) return;
      setLibrary(data);
      close();
      if(op==='renameView' || op==='saveView') resetTitle();
      if (op==='saveView'&&!stay) {
        const libraryPath={...path,[targetKind]:args.folder||''};
        proceed(()=>history[!fresh&&view==='draft'?'replace':'push'](viewPath(targetKind,data.id),{libraryPath}));
      }
      if (op==='deleteView') proceed(()=>history.replace(viewPath(kind)));
      return true;
    } catch (e) {
      if(op!=='saveView')close();
      report(e);
    } finally {
      setBusy(false);
    }
  }
  const path: LibraryPath = home ? readLibraryPath(history.location.search)
    : history.location.state?.libraryPath || (editing?.folder ? {[kind]:editing.folder} : {});
  const entries = useMemo(() => tierEntries(library,kind,editing?.id||view),[library,kind,view,editing?.id]);
  const newKind = dialog === 'new-performers' ? 'performers' : dialog === 'new-scenes' ? 'scenes' : kind;
  const creating = dialog.startsWith('new');
  const title = (editing && proposedTitle) || editing?.name || (filters.base && rules.length ? ruleSummary(boardFields(kind),rules) : describe(kind,filters));
  const [focused,setFocused]=useState('');
  const source=boardSource(kind);
  function resetTitle(){
    setProposedTitle('');
    if(history.location.state?.proposedTitle){
      const {proposedTitle:_,...state}=history.location.state;
      history.replace({...history.location,state});
    }
  }
  function showFilters(key=''){setError('');setFocused(key);setDialog('view');}
  function createView(group:Kind) {
    const start=()=>{setError('');setFocused('');setDialog('new-'+group);};
    if(dirty)setLeaving(()=>()=>proceed(()=>history.replace(viewPath(kind,editing.id),{libraryPath:path,newList:group})));
    else start();
  }
  useEffect(()=>{
    const group=history.location.state?.newList;
    if(group==='scenes'||group==='performers'){
      history.replace({...history.location,state:{libraryPath:path}});
      setDialog('new-'+group);
    }
  },[]);
  const browser = useLibraryBrowser({
    title:'Tier Maker', pageTitle:title, home, path, entries, ready:!!library, locked,
    groups: (['scenes','performers'] as Kind[]).map(k=>({
      id:k,label:label(k)+'s',glyph:k==='scenes'?'scene':'performer',
      fixed:{id:'all',group:k,name:'All '+k,active:kind===k&&view==='all'},
      createView:()=>createView(k),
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
      if(op==='renameView' && args.id===editing?.id)resetTitle();
    },
  });
  const sidebar = librarySidebar(browser, !home && h('div',{className:'lb-footer'},
    btn('New tier list',()=>createView(kind),'Plus','tm-new',locked)));
  function applyRules(next:FilterRule[], suggested?:string){
    if(filterIdentity(next)===filterIdentity(rules)){close();return;}
    const f=boardFilters(next);
    if(filterKey(f).length>200000){setError('This filter is too large. Remove some selections.');return;}
    const same=editing&&filterIdentity(next)===filterIdentity(boardRules(kind,editing.filters));
    const target=same?viewPath(kind,editing.id):!editing&&!next.length?viewPath(kind):
      viewPath(kind,'draft',f,editing?.id);
    close();
    if(target!==history.location.pathname+history.location.hash)
      proceed(()=>history[view==='draft'?'replace':'push'](target,{libraryPath:path,
        ...(suggested && !same && {proposedTitle:suggested}),
        ...(view!=='draft'&&!same&&{orderFrom:view})}));
  }
  const editor=(dialog==='view'||creating)&&library&&h(FilterEditor,{
    source:creating?boardSource(newKind):source,rules:creating?[]:rules,focus:focused,
    apply:applyRules,close,error,busy:locked,currentName:editing&&title,
    create:creating?{
      title:'New '+label(newKind).toLowerCase()+' tier list',kind:newKind,
      folders:library.folders,folder:browser.here(newKind),
      submit:(name:string,folder:string,next:FilterRule[])=>
        manage('saveView',{kind:newKind,name,folder,filters:boardFilters(next)},false,true),
    }:undefined,
  });
  const update=async(stay=false)=>!!(await manage('saveView',{id:editing.id,name:proposedTitle||editing.name,
    folder:editing.folder||'',filters:activeFilters},stay));
  const saveAs=()=>{setError('');setDialog('save');};
  const items=editing?[
    {label:'Save as…',run:saveAs,disabled:locked},
    ...(dirty?[{label:'Revert changes',run:()=>proceed(()=>history.replace(viewPath(kind,editing.id),{libraryPath:path})),disabled:locked}]:[]),
    {label:'Move…',run:()=>browser.promptFor('move',kind,browser.index.byId.get(editing.id)),disabled:locked},
    {label:'Delete tier list…',run:()=>manage('deleteView',{id:editing.id}),danger:true,disabled:locked},
  ]:[];
  if (home) return h('div',{className:'tm-root'},sidebar,
    h('main',null,error && h('div',{className:'tm-error',role:'alert'},error,
      btn('Retry',()=>retry(attempt+1),'Sync','',locked)),
      (!error || library) && h(LibraryPane,{browser})),
    libraryDialogs(browser),editor);
  const disabled = locked || readOnly;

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
        h('div', { className: 'tm-title' }, editing?.folder ? libraryBread(browser,browser.config.groups.find(g=>g.id===kind)!,editing.folder) : h('small', null, kind),
          h('h1', { title }, editing ? h(EditableTitle, {
            title, locked, rename: (name: string) => manage('renameView', { id: editing.id, name }),
          }) : title)),
        saving && h('small', { role: 'status' }, 'Saving…'),
        dirty&&h('small',{className:'vf-unsaved'},'Unsaved'),
        filterButton('Save',()=>editing?update():saveAs(),dirty||!editing?'vf-primary':'',{disabled:locked||!!editing&&!dirty}),
        editing&&h(ActionsMenu,{items,id:'tm-view-actions'}),
        btn('Refresh board', () => retry(attempt + 1), 'Sync', '', locked, true),
        btn('Undo', () => commit('undo', {}), 'Undo', '', disabled || !board?.undo, 'adaptive'),
        btn('Edit tiers', () => setDialog('tiers'), 'SlidersH', '', disabled,'adaptive'),
        btn('Review ratings…', () => setDialog('ratings'), 'Eye', 'tm-review', disabled, 'adaptive',
          { 'aria-haspopup': 'dialog' }),
      ),
      h('div',{className:'tm-filters'},h(FilterBar,{source,rules,open:showFilters,apply:applyRules,disabled:locked})),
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
            showFilters: () => showFilters(),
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
    dialog==='save'&&h(NameDialog,{
      title:'Save tier list as',initialName:suggestedTitle(kind,boardFilters(rules)),kind,folders:library.folders,
      initialFolder:editing?editing.folder||'':browser.here(kind),close,busy,error,
      submit:(name:string,folder:string)=>manage('saveView',{name,folder,filters:activeFilters}),
    }),
    leaving&&leaveDialog(leaving,()=>setLeaving(null),()=>update(true),locked,error),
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
