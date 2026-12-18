// Shared library browser. An adapter supplies the entries and owns navigation
// and mutations. Folder IDs and saved IDs are stable across renames and moves.
const listNoun = pluginId === 'stash-tier-maker' ? 'tier list' : 'view';
const listLabel = listNoun[0].toUpperCase()+listNoun.slice(1);
type LibraryEntry = {
  id: string; group: string; name: string; parent?: string | null;
  directory?: boolean; subjects?: ArtSubject[]; search?: string;
  // Special entries are read-only. Their children reference the original
  // entries without changing the index of real parents or search results.
  special?: {icon:any; links?:LibraryEntry[]; empty?:string};
  detail?: string; meter?: any; complete?: boolean; partial?: boolean; active?: boolean;
};
type LibraryGroup = {
  id: string; label: string; glyph: string; fixed?: LibraryEntry;
  trackers?: boolean; createView?: () => void;
};
type LibraryPath = Record<string, string>;
type LibraryConfig = {
  title: string; pageTitle?: string; home: boolean; ready: boolean; locked: boolean;
  entries: LibraryEntry[]; groups: LibraryGroup[]; path: LibraryPath;
  navigate: (path: LibraryPath, replace?: boolean) => void;
  open: (entry: LibraryEntry, via?: string) => void;
  switchTab?: (tab:string) => void;
  change: (op: string, args: any) => Promise<void>;
};
function readLibraryPath(search: string) {
  const path: LibraryPath = {};
  if (!search) return path;
  const query = new URLSearchParams(search);
  for (const key of ['saved', 'scenes', 'performers']) {
    const id = query.get(key);
    if (id && /^[\w-]+$/.test(id)) path[key] = id;
  }
  if (query.get('tab') === 'trackers') path.tab = 'trackers';
  return path;
}
function libraryQuery(path: LibraryPath) {
  return Object.entries(path).filter(([, id]) => id).map(([key,id]) => key + '=' + encodeURIComponent(id)).join('&');
}
const libraryCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
function libraryIndex(entries: LibraryEntry[], reverse = false) {
  const byId = new Map(entries.map(x => [x.id, x]));
  const children = new Map<string, LibraryEntry[]>();
  // Keep pinned files above expandable virtual folders in either sort direction.
  const rank = (x: LibraryEntry) => x.special ? (x.directory ? 1 : 0) : (x.directory ? 2 : 3);
  const sort = (a: LibraryEntry, b: LibraryEntry) => rank(a) - rank(b)
    || (reverse ? -1 : 1) * libraryCollator.compare(a.name, b.name);
  for (const x of entries) {
    if(x.special?.links)children.set(x.id,[...x.special.links]);
    const key = x.parent && byId.get(x.parent)?.directory ? x.parent : x.group;
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(x);
  }
  children.forEach(list => list.sort(sort));
  function trail(id?: string | null) {
    const result: LibraryEntry[] = [], seen = new Set();
    let next = id && byId.get(id);
    while (next && next.directory && !seen.has(next.id)) {
      result.push(next);
      seen.add(next.id);
      next = next.parent && byId.get(next.parent);
    }
    return result.reverse();
  }
  return { byId, children, trail, sort };
}
type BrowserIndex = ReturnType<typeof libraryIndex>;
function folderChoices(folders: any[], kind?: string) {
  const index = libraryIndex(folders.filter(f => !kind || f.kind === kind)
    .map(f => ({...f, directory: true, group: 'root'})));
  return [...index.byId.keys()].map(id => [id, index.trail(id).map(f => f.name).join(' / ')])
    .sort((a,b) => libraryCollator.compare(a[1],b[1]));
}
function moveRoots(index: BrowserIndex, ids: string[]) {
  // Moving a folder already takes all selected descendants along with it.
  const selected = new Set(ids);
  return ids.map(id => index.byId.get(id)).filter((x): x is LibraryEntry =>
    !!x && !x.special && !index.trail(x.parent).some(parent => selected.has(parent.id)));
}
function canFile(index: BrowserIndex, items: LibraryEntry[], group: string, target: string) {
  if (!items.length || items.some(x => x.special || x.group !== group)) return false;
  const folder = target && index.byId.get(target);
  if (target && (!folder || !folder.directory || folder.special || folder.group !== group)) return false;
  const ancestors = new Set(index.trail(target).map(f => f.id));
  return !items.some(x => ancestors.has(x.id)) && items.some(x => (x.parent || '') !== target);
}
function selectLibraryRange(order: string[], selected: string[], anchor: string, id: string, shift: boolean, add: boolean) {
  const start = order.indexOf(anchor), end = order.indexOf(id);
  if (shift && start >= 0 && end >= 0) {
    const range = order.slice(Math.min(start,end), Math.max(start,end)+1);
    return add ? [...new Set([...selected, ...range])] : range;
  }
  return selected.includes(id) ? selected.filter(x => x !== id) : [...selected,id];
}

const browserPrefix = pluginId + '.browser.';
function getBrowserSetting(key: string) {
  try { return localStorage.getItem(browserPrefix + key); } catch { return null; }
}
function useBrowserSetting(key: string, fallback: string, options?: string[]) {
  const [value,set] = useState(() => {
    const saved = getBrowserSetting(key);
    return saved && (!options || options.includes(saved)) ? saved : fallback;
  });
  return [value, (next: string) => {
    set(next);
    try { localStorage.setItem(browserPrefix + key, next); } catch {}
  }] as const;
}
function sidebarCollapsed() {
  try {
    const saved = getBrowserSetting('collapsed') ?? (pluginId === 'stash-tier-maker' ? localStorage.getItem('tm-sidebar-collapsed') : null);
    if (saved === 'true' || saved === 'false') return saved === 'true';
  } catch {}
  return window.innerWidth < 900;
}
// Store exceptions to the default. Virtual folders start closed so links
// don't duplicate the whole collection when a tree first opens.
function isFolded(item:LibraryEntry, toggles:Set<string>) {
  return item.special ? !toggles.has('open:'+item.id) : toggles.has(item.id);
}
function foldedFolders(): Set<string> {
  try {
    const legacy = pluginId === 'stash-tier-maker' ? 'tm-sidebar-folders' : 'stash-completionist.closedFolders';
    const ids = JSON.parse(getBrowserSetting('folded') ?? localStorage.getItem(legacy) ?? '[]');
    if (Array.isArray(ids)) return new Set(ids.filter(id => typeof id === 'string' && /^(?:[a-f0-9-]{32,36}|open:[\w-]+)$/.test(id)));
  } catch {}
  return new Set();
}
// Restoring scroll after a workspace remount must wait for the rows.
function Sidebar({ ready, children, scope = '', className, ...props }: any) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!ready) return;
    const el = ref.current, key = browserPrefix + 'scroll.' + scope;
    try { el.scrollTop = Number(sessionStorage.getItem(key)) || 0; } catch {}
    const remember = () => {
      try { sessionStorage.setItem(key, String(el.scrollTop)); } catch {}
    };
    window.addEventListener('pagehide', remember);
    return () => { remember(); window.removeEventListener('pagehide', remember); };
  }, [ready, scope]);
  return h('div', { ...props, className: 'lb-scroll ' + (className || ''), ref }, children);
}
function libraryIcon(key: string, size = 17) {
  const paths: Record<string,string> = {
    lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
    tag:'M3 3h8l10 10-8 8L3 11zM8 8h.1',
    calendar:'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18',
    clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l4 2',
    text:'M4 5h16M4 12h16M4 19h10',
    star:'m12 3 3 6 6 1-4.5 4.5 1 6-5.5-3-5.5 3 1-6L3 10l6-1z',
    count:'M10 3 6 21M18 3l-4 18M4 9h17M3 15h17',
    filter:'M3 4h18l-7 8v7l-4 2v-9z',
    pen:'M16 4l4 4M3 21l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16z',
    tree:'M4 3v15h5M4 7h5M10 4h10v6H10zM10 15h10v6H10z',
    covers:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    right:'m9 6 6 6-6 6', down:'m6 9 6 6 6-6', check:'m4 12 5 5L20 6',
    home:'M3 10 12 3l9 7v11h-6v-8H9v8H3z',
    panel:'M3 3h18v18H3zM9 3v18', close:'M6 6l12 12M6 18 18 6',
    plus:'M12 5v14M5 12h14', search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    newFolder:'M3 6V4h7l3 3h8v13H3V6ZM9 13h6m-3-3v6',
    asc:'M5 3v17m-3-3 3 3 3-3M11 5h10M11 11h7M11 17h4',
    desc:'M5 3v17m-3-3 3 3 3-3M11 5h4M11 11h7M11 17h10',
    scene:'M3 3h18v18H3zM7 3v18M17 3v18M3 9h4M3 15h4M17 9h4M17 15h4',
    performer:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0',
    studio:'M3 6h12v12H3zM15 10l6-3v10l-6-3', more:'M5 12h.2M12 12h.2M19 12h.2',
    move:'M2 5h7l3 3h9v12H2ZM7 14h9m-3-3 3 3-3 3',
  };
  if (key === 'folder' || key === 'open') return h('svg', { viewBox:'0 0 42 35', className:'lb-folder', 'aria-hidden':true },
    h('path',{fill:'#4088c5',d:'M1 6a4 4 0 014-4h10l6 5h15a4 4 0 014 4v17a4 4 0 01-4 4H5a4 4 0 01-4-4Z'}),
    h('rect',{x:4,y:9,width:33,height:13,rx:2,fill:'#d2eaff'}),
    h('path',{fill:'#75b9ee',d:key==='open'?'M1.5 29 6 14q.7-2 3-2h30q3 0 2.5 3l-4 14q-.7 3-4 3H5q-4 0-3.5-3':'M1 15a4 4 0 014-4h31a4 4 0 014 4v13a4 4 0 01-4 4H5a4 4 0 01-4-4Z'}));
  return h('svg', {viewBox:'0 0 24 24',width:size,height:size,fill:'none',stroke:'currentColor',
    strokeWidth:key==='more'?4:1.9,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:paths[key]}));
}
function lbButton(label: string, action: any, glyph: string, extra: any = {}) {
  return h('button', { type:'button', title:label, 'aria-label':label, className:'lb-btn', onClick:action, ...extra }, libraryIcon(glyph));
}
function EditableTitle({ title, locked, rename }: { title:string; locked:boolean; rename:(name:string)=>void }) {
  const [editing, edit] = useState(false);
  if (!editing)
    return h('button', {
      type: 'button', className: 'lb-rename', disabled: locked,
      title: 'Click to rename '+listNoun, onClick: () => edit(true),
    }, h('span', null, title), libraryIcon('pen', 14));
  return h('input', {
    className: 'lb-rename-input',
    'aria-label': listLabel+' name',
    autoFocus: true,
    maxLength: 120,
    defaultValue: title,
    onFocus: (e: any) => e.currentTarget.select(),
    onKeyDown: (e: any) => {
      if (e.nativeEvent?.isComposing || !['Escape', 'Enter'].includes(e.key)) return;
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

function LayoutPicker({side, mode, change}: any) {
  const [open,set] = useState(false), picker=useRef(null);
  useEffect(()=>{
    if(!open)return;
    const dismiss=(e:PointerEvent)=>{if(!picker.current?.contains(e.target))set(false);};
    document.addEventListener('pointerdown',dismiss);
    return ()=>document.removeEventListener('pointerdown',dismiss);
  },[open]);
  return h('div',{ref:picker,className:'lb-picker',onBlur:(e:any)=>{if(!e.currentTarget.contains(e.relatedTarget))set(false);},
    onKeyDown:(e:any)=>{if(e.key==='Escape'){set(false);e.currentTarget.firstElementChild.focus();}}},
    h('button',{type:'button',className:'lb-btn lb-layout',onClick:()=>set(!open),'aria-expanded':open,
      'aria-label':(side?'Sidebar':'Home')+' layout',title:'Change layout'},libraryIcon(mode),libraryIcon('down',12)),
    open && h('div',{className:'lb-options'},
      ...['tree','covers'].map(k=>h('button',{key:k,type:'button',className:'lb-option','aria-pressed':k===mode,
        onMouseDown:(e:any)=>e.preventDefault(),onClick:()=>{change(k);set(false);}},
        libraryIcon(k),k==='tree'?'Tree':'Covers',mode===k&&libraryIcon('check',14)))));
}

function LibraryDivider({width, save}: any) {
  const start = useRef(null);
  const clamp = (n:number) => Math.round(Math.max(208, Math.min(n, 560, window.innerWidth * .48)));
  return h('div',{className:'lb-divider',role:'separator','aria-orientation':'vertical',tabIndex:0,
    'aria-label':'Resize sidebar','aria-valuenow':clamp(width),'aria-valuemin':208,'aria-valuemax':clamp(560),
    title:'Drag to resize or double-click to reset',
    onDoubleClick:()=>save('268'),
    onKeyDown:(e:any)=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      e.preventDefault();
      save(String(clamp(e.key==='Home'?208:e.key==='End'?560:e.currentTarget.parentElement.offsetWidth+(e.key==='ArrowRight'?12:-12))));
    },
    onPointerDown:(e:any)=>{
      if(e.button!==0)return;
      const el=e.currentTarget;
      start.current={x:e.clientX, width:el.parentElement.offsetWidth};
      el.setPointerCapture(e.pointerId);
    },
    onPointerMove:(e:any)=>{
      if(!start.current)return;
      const size=clamp(start.current.width+e.clientX-start.current.x);
      e.currentTarget.parentElement.style.setProperty('--lb-width', size+'px');
    },
    onLostPointerCapture:(e:any)=>{
      if(!start.current)return;
      start.current=null;
      save(String(e.currentTarget.parentElement.offsetWidth));
    }});
}

function useLibraryBrowser(config: LibraryConfig) {
  const [sidebar, setSidebar] = useBrowserSetting('sidebar', 'tree', ['tree','covers']);
  const [home, setHome] = useBrowserSetting('home', 'covers', ['tree','covers']);
  const [width, setWidth] = useBrowserSetting('width', '268');
  const [order, setOrder] = useBrowserSetting('sort', 'asc', ['asc','desc']);
  const [collapsed, setCollapsed] = useBrowserSetting('collapsed', String(sidebarCollapsed()), ['true','false']);
  const [folded, setFolded] = useState(foldedFolders);
  const [selected, select] = useState([] as string[]);
  const [dialog, show] = useState(null as any);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState('');
  const drag = useRef(null), anchor = useRef(''), hover = useRef(null), scroll = useRef(null);
  const index = useMemo(() => libraryIndex(config.entries, order === 'desc'), [config.entries,order]);
  // Row markup can stay mounted while a scene filter or board changes. Route
  // events through the latest adapter so unsaved edits still guard navigation.
  const adapter = useRef(config);
  useEffect(()=>{adapter.current=config;},[config]);
  const locked = working || config.locked || !config.ready;
  const path = config.path;
  const here = (group:string) => index.byId.get(path[group])?.group === group && index.byId.get(path[group])?.directory ? path[group] : '';
  const page = config.home
    ? path.tab === 'trackers' ? 'Trackers' : config.groups.map(g=>index.byId.get(here(g.id))?.name).filter(Boolean).join(', ')
    : config.pageTitle;
  usePluginTitle(config.title, page);
  function fold(ids: string[], close: boolean) {
    setFolded((prev:Set<string>)=>{
      const next = new Set(prev);
      for(const id of ids) {
        const special=index.byId.get(id)?.special;
        const key=special?'open:'+id:id;
        if(special?!close:close)next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }
  useEffect(()=>{
    try { localStorage.setItem(browserPrefix+'folded', JSON.stringify([...folded])); } catch {}
  },[folded]);
  function clearSelection() { select((ids:string[])=>ids.length?[]:ids); anchor.current=''; }
  function stopHover() {
    if (hover.current) {
      clearTimeout(hover.current.timer);
      hover.current.node.classList.remove('lb-target');
      hover.current = null;
    }
  }
  function stopScroll() {
    if (scroll.current) cancelAnimationFrame(scroll.current.frame);
    scroll.current = null;
  }
  function finishDrag() { stopScroll(); stopHover(); drag.current=null; }
  useEffect(()=>{
    // Spring-loading a folder can unmount the original drag handle.
    if(typeof document==='undefined'||!document.addEventListener)return;
    document.addEventListener('drop',finishDrag);
    document.addEventListener('dragend',finishDrag);
    return ()=>{
      document.removeEventListener('drop',finishDrag);
      document.removeEventListener('dragend',finishDrag);
      finishDrag();
    };
  },[]);
  useEffect(()=>{ clearSelection(); setFailure(''); },[libraryQuery(path),config.home,order]);
  function createView(group:string){
    adapter.current.groups.find((g:LibraryGroup)=>g.id===group)?.createView?.();
  }
  function navigate(next:LibraryPath,replace=false) {
    clearSelection();
    adapter.current.navigate(next,replace);
  }
  function visit(group:string, id:string) {
    const next = config.groups.find(g=>g.id===group)?.trackers ? {...path} : {...path, [group]:id};
    if (group==='saved') delete next.tab;
    fold(index.trail(id).map((x:LibraryEntry)=>x.id), false);
    navigate(next);
    if(window.innerWidth<=720)setCollapsed('true');
  }
  function choose(e:any, x:LibraryEntry, rows:LibraryEntry[], canMove:boolean, via?:string) {
    if (canMove && (e?.metaKey || e?.ctrlKey || e?.shiftKey)) {
      e.preventDefault();
      const previous = selected.filter((id:string)=>index.byId.get(id)?.group===x.group);
      select(selectLibraryRange(rows.map(y=>y.id),previous,anchor.current,x.id,e.shiftKey,e.ctrlKey||e.metaKey));
      if(!e.shiftKey || !anchor.current) anchor.current=x.id;
      return;
    }
    clearSelection();
    if (x.directory) visit(x.group,x.id);
    else open(x,via);
  }
  function open(x:LibraryEntry, via?:string) {
    if(window.innerWidth<=720)setCollapsed('true');
    if(!x.active || via || index.byId.get(here(x.group))?.special)adapter.current.open(x,via);
  }
  function promptFor(action:string, group:string, item?:LibraryEntry, parent='') {
    setFailure('');
    show({action,group,item,parent,ids:item?[item.id]:selected});
  }
  async function mutate(action:string, group:string, args:any) {
    if(locked||index.byId.get(args.folder)?.special||index.byId.get(args.id)?.special)return;
    setWorking(true); setFailure('');
    try {
      await adapter.current.change(action,{...args,kind:group});
      if(action==='move' || action==='create') fold(index.trail(args.folder).map((x:LibraryEntry)=>x.id),false);
      if(action==='remove' && here(group)===args.id) {
        navigate({...path,[group]:index.byId.get(args.id)?.parent||''},true);
      }
      clearSelection(); show(null);
    } catch (e:any) { setFailure(e.message || 'Could not save your changes.'); }
    finally { setWorking(false); }
  }
  function move(items:LibraryEntry[], group:string, target:string) {
    if(!canFile(index,items,group,target))return;
    return mutate('move',group,{folder:target,
      folders:items.filter(x=>x.directory).map(x=>x.id),views:items.filter(x=>!x.directory).map(x=>x.id)});
  }
  function startDrag(e:any, x:LibraryEntry) {
    if(locked||x.special){e.preventDefault();return;}
    const ids=selected.includes(x.id)?selected:[x.id];
    const items=moveRoots(index,ids);
    if(!items.length)return;
    // Do not insert the selection bar on dragstart. It would move every
    // target down under the pointer in both panes.
    drag.current=items;
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('application/x-'+pluginId+'-library',x.id);
  }
  function autoScroll(e:any) {
    if(!drag.current)return;
    const node=e.currentTarget;
    const bounds=node.getBoundingClientRect();
    const speed=e.clientY<bounds.top+36?-9:e.clientY>bounds.bottom-36?9:0;
    if(!speed){stopScroll();return;}
    if(scroll.current?.node===node && scroll.current.speed===speed)return;
    stopScroll();
    const tick=()=>{
      if(!scroll.current || !drag.current)return;
      node.scrollTop+=speed;
      scroll.current.frame=requestAnimationFrame(tick);
    };
    scroll.current={node,speed,frame:requestAnimationFrame(tick)};
  }
  function drop(group:string, target='', expand?:()=>void) {
    if(index.byId.get(target)?.special)return {};
    const over=(e:any)=>{
      if(locked||!drag.current||!canFile(index,drag.current,group,target))return;
      e.preventDefault(); e.dataTransfer.dropEffect='move';
      if(hover.current?.node===e.currentTarget)return;
      stopHover();
      const node=e.currentTarget;
      node.classList.add('lb-target');
      hover.current={node,timer:expand?setTimeout(expand,560):null};
    };
    return {
      onDragEnter:over,onDragOver:over,
      onDragLeave:(e:any)=>{if(hover.current?.node===e.currentTarget&&!e.currentTarget.contains(e.relatedTarget))stopHover();},
      onDrop:(e:any)=>{
        if(!drag.current||locked)return;
        e.preventDefault();
        const items=drag.current;
        finishDrag();
        move(items,group,target);
      }
    };
  }
  const expand = collapsed==='true' && lbButton('Show sidebar',()=>setCollapsed('false'),'panel',{'aria-expanded':false});
  return {config,index,locked,here,sidebar,setSidebar,home,setHome,width,setWidth,order,setOrder,
    hidden:collapsed==='true',setCollapsed,folded,fold,selected,clearSelection,visit,choose,navigate,open,createView,
    promptFor,dialog,show,working,failure,setFailure,move,mutate,startDrag,finishDrag,autoScroll,stopScroll,drop,expand};
}
type LibraryBrowser = ReturnType<typeof useLibraryBrowser>;

function LibraryDialog({browser:b}: {browser:LibraryBrowser}) {
  const {action,group,item,parent,ids}=b.dialog;
  const [name,setName]=useState(item?.name||''), [target,setTarget]=useState('');
  const ref=useRef(null);
  useEffect(()=>{
    const el=ref.current;
    el.showModal();
    const field=el.querySelector('input,select');
    field?.focus();
    if(action==='rename')field?.select();
    return ()=>el.close();
  },[]);
  const items=moveRoots(b.index,ids);
  const title=action==='move'?(items.length===1?'Move “'+items[0].name+'”':'Move '+items.length+' items')
    :action==='create'?'New folder':action==='remove'?'Remove “'+item.name+'”?'
    :action==='actions'?item.name:item.directory?'Rename folder':'Rename '+listNoun;
  function close(){if(!b.working){b.show(null);b.setFailure('');}}
  const submit=(e:any)=>{
    e.preventDefault();
    if(action==='move')b.move(items,group,target);
    else b.mutate(action, group, {id:item?.id,folder:parent,name:name.trim()});
  };
  const change=(next:string)=>b.promptFor(next,group,item,next==='create'?item.id:'');
  const choices = action==='move' ? [...b.index.byId.values()].filter((x:any)=>x.directory && !x.special && x.group===group)
    .map((x:any)=>[x.id,b.index.trail(x.id).map((f:any)=>f.name).join(' / ')])
    .sort((a,b)=>libraryCollator.compare(a[1],b[1])) : [];
  const root=b.config.groups.find(g=>g.id===group)?.label;
  return h('dialog',{className:'lb-dialog',ref,'aria-label':title,onCancel:(e:any)=>{e.preventDefault();close();},
    onClick:(e:any)=>{if(e.target===e.currentTarget)close();}},
    h('form',{onSubmit:submit},h('div',{className:'lb-title'},h('strong',null,title),lbButton('Close',close,'close')),
      action==='actions' ? h('div',{className:'lb-actions'},
        item.directory&&button('New subfolder',()=>change('create')),
        button('Rename',()=>change('rename')), button('Move…',()=>change('move')),
        item.directory&&button('Remove folder…',()=>change('remove'),{className:'btn btn-outline-danger'}))
      : h(React.Fragment,null,
        action==='move'?h('label',null,'Destination',h('select',{value:target,onChange:(e:any)=>setTarget(e.target.value)},
          h('option',{value:''},root+' (top level)'),...choices.map(([id,path])=>h('option',{key:id,value:id,
            disabled:!canFile(b.index,items,group,id)},path))))
        :action==='remove'?h('p',null,'Move its contents to “',b.index.byId.get(item.parent)?.name||root,'” and keep all subfolders intact?')
        :h('label',null,action==='create'?[root,...b.index.trail(parent).map((x:any)=>x.name)].join(' / '):'Name',
          h('input',{autoFocus:true,required:true,placeholder:'Folder name',value:name,maxLength:120,onChange:(e:any)=>setName(e.target.value)})),
        b.failure&&h('p',{role:'alert'},b.failure),
        h('div',{className:'lb-buttons'},button('Cancel',close,{disabled:b.working}),
          h('button',{className:'btn '+(action==='remove'?'btn-danger':'btn-primary'),type:'submit',
            disabled:b.locked||(action==='move'?!canFile(b.index,items,group,target):action!=='remove'&&!name.trim())},
            ({create:'Create',move:'Move',remove:'Remove folder',rename:'Save'} as any)[action])))));
}
function librarySidebar(b: LibraryBrowser, footer: any) {
  const width = Math.min(560,Math.max(208,Number(b.width)||268));
  return h('aside',{className:'lb-side',hidden:b.hidden,style:{'--lb-width':width+'px'}},
    !b.hidden && h(LibraryPane,{browser:b,side:true}),footer,
    !b.hidden && h(LibraryDivider,{width,save:b.setWidth}));
}
function libraryDialogs(b:LibraryBrowser) {
  if(b.dialog)return h(LibraryDialog,{key:b.dialog.action,browser:b});
  return b.failure&&h('div',{role:'alert',className:'lb-error'},b.failure,lbButton('Dismiss',()=>b.setFailure(''),'close'));
}
function libraryBread(b: LibraryBrowser, group:LibraryGroup, id:string) {
  const crumb=(key:string,name:string)=>h('button',{key,type:'button',title:name,onClick:()=>b.visit(group.id,key),...b.drop(group.id,key)},name);
  return h('nav',{className:'lb-crumbs','aria-label':group.label+' path'},crumb('',group.label),
    ...b.index.trail(id).map((x:LibraryEntry)=>h(React.Fragment,{key:x.id},libraryIcon('right',13),crumb(x.id,x.name))));
}
function libraryTab(b:LibraryBrowser, tab:string, label:string) {
  const active = (b.config.path.tab||'')===tab;
  return h('button',{type:'button','aria-pressed':active,
    onClick:()=>b.config.switchTab?.(tab),...(!tab?b.drop('saved'):{} )},label);
}
function visibleEntries(index:BrowserIndex, group:string, folder:string, tree:boolean, folded:Set<string>, search:string) {
  const links=index.byId.get(folder)?.special?.links;
  if(search) {
    return (links?[...links]:[...index.byId.values()]).filter(x=>x.group===group&&[x.name,x.search,...(x.subjects||[]).flatMap(s=>
      [s.name,artCache.get(artKey(s))?.record?.name])].filter(Boolean).join(' ').toLocaleLowerCase().includes(search))
      .sort(index.sort).map(x=>({x,depth:0,via:links?folder:undefined}));
  }
  type Row={x:LibraryEntry;depth:number;via?:string};
  const rows:Row[]=[];
  const root=tree?group:folder||group;
  const stack:Row[]=(index.children.get(root)||[]).map(x=>({x,depth:0,via:index.byId.get(root)?.special?root:undefined})).reverse();
  while(stack.length) {
    const row=stack.pop()!;
    rows.push(row);
    if(tree && row.x.directory && !isFolded(row.x,folded)) {
      const children=index.children.get(row.x.id)||[];
      const via=row.x.special?row.x.id:undefined;
      for(let i=children.length-1;i>=0;i--)stack.push({x:children[i],depth:row.depth+1,via});
    }
  }
  return rows;
}

function entryArt(x:LibraryEntry, tree:boolean, open:boolean, glyph:string) {
  if(!x.directory&&!x.special)return h(LibraryArt,{subjects:x.subjects,small:tree,glyph});
  const symbol=x.special?.icon||libraryIcon(tree&&open?'open':'folder');
  if(tree)return symbol;
  return h('span',{className:'lb-art lb-symbol','data-count':'0','aria-hidden':true},symbol);
}

function LibraryPane({browser:b,side=false,empty}: {browser:LibraryBrowser;side?:boolean;empty?:any}) {
  const {config:c,index}=b, path=c.path;
  const [query, setQuery] = useState('');
  const [peek, setPeek] = useState({} as LibraryPath);
  const [revision, update] = useState(0);
  const search=query.trim().toLocaleLowerCase();
  const mode=side?b.sidebar:b.home, tree=mode==='tree';
  const tabs=c.groups.some(g=>g.id==='saved');
  const scope=path.tab||'saved';
  const groups=c.groups.filter(g=>!tabs || !!g.trackers===(scope==='trackers'));
  const locationKey=libraryQuery(path);
  const visibleGroupIds=groups.map(g=>g.id).join('-');
  useEffect(()=>{setQuery('');setPeek({});},[locationKey]);
  useEffect(()=>{
    // Imported searches may only have IDs. Resolve their names lazily on search.
    if(!search)return;
    const subjects=c.entries.flatMap(x=>x.subjects||[]).filter(s=>!s.name);
    return requestArt(subjects,()=>update((n:number)=>n+1));
  },[!!search,c.entries]);
  useEffect(()=>{
    const reset=()=>setPeek({});
    document.addEventListener('dragend',reset);
    document.addEventListener('drop',reset);
    return ()=>{document.removeEventListener('dragend',reset);document.removeEventListener('drop',reset);};
  },[]);
  const lists=useMemo(()=>groups.map(g=>{
    const folder=peek[g.id]??b.here(g.id);
    // The sidebar tree is always the full hierarchy, even inside a folder.
    const start=tree&&!side&&!search&&folder?folder:g.id;
    const rows=visibleEntries(index,start,folder,tree,b.folded,search);
    return {g, folder, rows, order:rows.filter(r=>!r.via&&!r.x.special).map(r=>r.x)};
  }),[index,visibleGroupIds,tree,locationKey,peek,b.folded,search,revision]);
  const selected=new Set(b.selected);
  const addFolder=(g:LibraryGroup,parent:string)=>lbButton('New folder in '+(index.byId.get(parent)?.name||g.label),
    ()=>b.promptFor('create',g.id,undefined,parent),'newFolder',{disabled:b.locked});
  function renderGroup({g,folder,rows,order}:any) {
    const current=index.byId.get(folder);
    const writable=!g.trackers&&!current?.special;
    const activeLink=current?.special&&rows.find(({x,via}:any)=>via===folder&&x.active)?.x;
    const currentFolder=side&&tree&&!c.home ? null : b.here(g.id);
    const fixed=g.fixed && h('button',{type:'button',className:'lb-all','aria-current':g.fixed.active?'page':undefined,
      onClick:()=>b.open(g.fixed),...b.drop(g.id)},side&&libraryIcon(g.glyph),g.fixed.name,!side&&libraryIcon('right',13));
    const row=({x,depth,via}:any)=>{
      const canMove=!g.trackers&&!x.special&&!via;
      const dir=x.directory, open=dir&&!isFolded(x,b.folded);
      const n=dir?(index.children.get(x.id)?.length||0):0;
      const active=dir?currentFolder===x.id:x.active&&(via?via===folder:x!==activeLink);
      const currentPath=search?[g.label,...index.trail(x.parent).map((p:any)=>p.name)].join(' / '):'';
      const subtitle=currentPath||(dir?(tree?String(n):n+(n===1?' item':' items')):x.detail);
      const edit=()=>b.promptFor('actions',g.id,x);
      const over=dir&&canMove?b.drop(g.id,x.id,()=>{
        if(search)return;
        if(tree)b.fold([x.id],false);
        else setPeek((prev:LibraryPath)=>({...prev,[g.id]:x.id}));
      }):{};
      const selectedHere=canMove&&selected.has(x.id);
      return h('div',{key:via?via+':'+x.id:x.id, className:'lb-entry'+(dir?' lb-directory':'')+(selectedHere?' lb-selected':'')+(active?' lb-current':''),
          style:tree?{paddingInlineStart:Math.min(depth*16,side?72:200)+'px'}:undefined,
          onContextMenu:canMove?(e:any)=>{e.preventDefault();edit();}:undefined,...over},
        tree&&dir&&!search&&lbButton((open?'Collapse ':'Expand ')+x.name,()=>b.fold([x.id],open),open?'down':'right',
          {className:'lb-btn lb-twist','aria-expanded':open}),
        h('button',{type:'button',className:'lb-open',title:[x.name,subtitle].filter(Boolean).join(', '),
          'aria-current':active?'page':undefined,'aria-pressed':canMove?selectedHere:undefined,
          draggable:canMove&&!b.locked,onClick:(e:any)=>b.choose(e,x,order,canMove,via),
          onDragStart:canMove?(e:any)=>b.startDrag(e,x):undefined,onDragEnd:b.finishDrag},
          entryArt(x,tree,open,g.glyph),
          h('span',{className:'lb-caption'+(x.meter?' lb-metered':'')},h('span',{className:'lb-name'},x.name),
            subtitle&&h('small',{className:currentPath?'lb-path':x.complete?'lb-done':x.partial?'lb-partial':''},subtitle),
            x.meter)),
        canMove&&lbButton('Actions for '+x.name,edit,'more',{className:'lb-btn lb-more',disabled:b.locked}));
    };

    // After spring-loading a cover folder, the space between its children
    // remains a drop target even if the original folder tile is gone.
    const preview=peek[g.id] && b.drop(g.id,folder);
    const background=(action:string)=>(e:any)=>{
      if(!e.target.closest('.lb-directory,.lb-heading,.lb-crumbs,.lb-all'))preview[action](e);
    };
    return h('section',{key:g.id,className:'lb-group','aria-label':g.label,
      ...(preview?{onDragOver:background('onDragOver'),onDragLeave:preview.onDragLeave,onDrop:background('onDrop')}:{})},
      h('div',{className:'lb-heading',...(!g.trackers?b.drop(g.id):{})},
        !side&&libraryIcon(g.glyph),h('button',{type:'button',onClick:()=>{setQuery('');b.visit(g.id,'');}},g.label),
        h('span',{className:'lb-rule'}),!side&&fixed,
        g.createView&&lbButton(listNoun==='view'?'Add view':'New '+g.glyph+' tier list',()=>b.createView(g.id),'plus',{disabled:b.locked}),
        writable&&addFolder(g,folder)),
      side&&fixed,
      folder&&(!tree||!side)&&!search?libraryBread(b,g,folder):null,
      rows.length?h('div',{className:tree?'lb-tree':'lb-grid lb-covers'},...rows.map(row)):
        h('div',{className:'lb-empty',...(writable&&!search?b.drop(g.id,folder):{})},
          search?'No matches':index.byId.get(folder)?.special?.empty||
            (folder?'Empty folder':g.trackers?'No trackers yet':'No '+listNoun+'s yet')));
  }
  // A board drag, scene selection or filter edit needn't recreate the entire
  // sidebar. Lists change on search, sorting, folder navigation and edits.
  const sections=useMemo(()=>c.ready&&lists.map(renderGroup),[c.ready,c.home,lists,b.selected,b.locked]);
  const navigation=tabs&&h('div',{className:'lb-navigation'},
    h('div',{className:'lb-tabs'},libraryTab(b,'','Views'),libraryTab(b,'trackers','Trackers')));
  const header=h('div',{className:'lb-bar'},
    !side&&b.expand,
    h(LayoutPicker,{side,mode,change:(v:string)=>{b.clearSelection();(side?b.setSidebar:b.setHome)(v);}}),
    h('button',{type:'button',className:'lb-home',title:'Library home','aria-label':c.title+' home',
      onClick:()=>{setQuery('');b.navigate({});if(side&&window.innerWidth<=720)b.setCollapsed('true');}},!side&&libraryIcon('home'),side?c.title:'Library'),
    side&&lbButton('Hide sidebar',()=>b.setCollapsed('true'),'panel',{'aria-expanded':true}),
    !side&&navigation);
  const filters=h('div',{className:'lb-filter'},
    h('label',null,libraryIcon('search',15),h('input',{type:'search',placeholder:scope==='trackers'?'Search trackers':'Search '+listNoun+'s',
      'aria-label':'Search '+(side?'sidebar':'library'),value:query,onChange:(e:any)=>{b.clearSelection();setQuery(e.target.value);}})),
    lbButton(b.order==='desc'?'Sort A–Z':'Sort Z–A',()=>b.setOrder(b.order==='desc'?'asc':'desc'),b.order));
  const first=index.byId.get(b.selected[0]);
  return h('div',{className:'lb-pane '+(side?'lb-narrow':'lb-wide')+' lb-'+mode+'-mode',
    onKeyDown:(e:any)=>{if(e.key==='Escape'){b.clearSelection();setQuery('');}}},
    h('div',{className:'lb-toolbar'},header,side&&navigation,filters),
    first&&h('div',{className:'lb-selection'},b.selected.length+' selected',
      button('Move…',()=>b.promptFor('move',first.group),{className:'lb-btn',disabled:b.locked}),
      lbButton('Clear selection',b.clearSelection,'close')),
    h(Sidebar,{ready:c.ready,scope:(side?'sidebar.':'home.')+scope+'.'+mode+(side&&tree?'':'.'+locationKey),
      className:'lb-content',onDragOver:b.autoScroll,
      onDragLeave:(e:any)=>{if(!e.currentTarget.contains(e.relatedTarget))b.stopScroll();}},
      !c.ready?h('div',{className:'lb-empty',role:'status'},'Loading library…'):
      empty||sections));
}
