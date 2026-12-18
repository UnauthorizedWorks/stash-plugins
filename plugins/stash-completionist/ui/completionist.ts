  type Filters = {rules?:FilterRule[];performer_exclude?:string[];studio_exclude?:string[];tag_exclude?:string[];statuses?: string[];performer?: string[]; studio?: string[]; tag?: string[]; performer_mode?: string; tag_mode?: string; studio_descendants?: boolean; search?: string; status?: string; hide_ignored?: boolean};
  type Count = {k: number; m: number; n: number; total?:number};
  const emptyFilters = (): Filters => ({performer: [], studio: [], tag: [], performer_mode: 'any', tag_mode: 'any', studio_descendants: true, search: '', status: '', hide_ignored:true});
  const statusChoices=['available','wishlisted','ignored','unreviewed'];
  const selectedStatuses=(f:Filters):string[]=>f.statuses ?? statusChoices.filter(status=>(!f.status || (f.status==='missing'?status!=='available':status===f.status))&&(!f.hide_ignored||status!=='ignored'));
  const count = (c: Count) => c ? `${c.k}${c.m ? '+'+c.m : ''}/${c.n}` : '…';
  const countClass = (c:Count) => c?.n>0 && c.k===c.n ? 'sc-count-complete' : c?.k>0 ? 'sc-count-partial' : '';
  const icon = (name: string) => h('svg', {viewBox:'0 0 24 24',width:18,height:18,fill:'none',stroke:'currentColor',strokeWidth:2,'aria-hidden':true}, ...({history:['M3 4v6h6','M3 10a9 9 0 1 1 1.8 7.4','M12 7v5l3 2'],sync:['M4 4v6h6','M20 20v-6h-6','M4 10a8 8 0 0 1 14.8-2M20 14a8 8 0 0 1-14.8 2'],close:['M6 6l12 12','M18 6 6 18'],circle:['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],heart:['M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z'],ban:['M5 5l14 14','M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],check:['m5 12 4 4L19 6'],info:['M12 11v6','M12 7v1','M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],collection:['M4 3h16v18H4Z','m8 12 3 3 5-6']}[name] || []).map((d:string)=>h('path',{key:d,d})));
  const iconButton = (name:string,label:string,click:()=>void,active=false) => button(icon(name),click,{title:label,'aria-label':label,'aria-pressed':name==='info'?undefined:active,className:`sc-icon-button ${active?'is-active sc-'+name:''}`});
  const date = (t:number) => {if(!t)return 'Never';const seconds=Math.max(0,Math.floor(Date.now()/1000-t));if(seconds<60)return 'just now';for(const [unit,size] of [['year',31536000],['month',2592000],['day',86400],['hour',3600],['minute',60]] as const){if(seconds>=size){const n=Math.floor(seconds/size);return `${n} ${unit}${n===1?'':'s'} ago`;}}return 'just now';};
  const safeUrl = (url: string) => {try {return ['http:', 'https:'].includes(new URL(url).protocol) ? url : undefined;} catch {return undefined;}};
  const thumbnailUrl = (scene:any) => scene.thumbnail ? `/plugin/stash-completionist/assets/thumbnails/${scene.thumbnail}` : safeUrl(scene.image_url);
  async function rpc(op: string, args: any = {}, signal?: AbortSignal) {
    const result = await operation({op,...args},signal);
    if (result == null ||
        (op === 'dashboard' && !['sources','trackers','views','jobs'].every(key => Array.isArray(result[key]))) ||
        (op === 'browse' && (!Array.isArray(result.scenes) || !result.counters || !Number.isInteger(result.total))) ||
        (['jobs','sources','facets'].includes(op) && !Array.isArray(result))) {
      throw new Error(`Stash returned an incomplete ${op} response.`);
    }
    return result;
  }
  // Only replay reads. A timed-out save or job submission may already have succeeded.
  function loadCollection(op: 'dashboard' | 'browse', args: any, loaded: (data:any)=>void, failed: (message:string)=>void) {
    let cancelled = false, retryTimer: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    const attempt = async (retries: number) => {
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), op === 'dashboard' && args.include_counts === false ? 10000 : 60000);
      let data;
      try {
        data = await rpc(op, args, controller.signal);
      } catch (e:any) {
        if (cancelled) return;
        const transient = !e.status || e.status >= 500 || e.status === 408 || e.status === 429;
        if (transient && retries < 2) {
          retryTimer = setTimeout(() => attempt(retries+1), 400 * (retries+1));
        } else {
          failed(controller.signal.aborted ? 'Stash took too long to respond.' : e.message);
        }
        return;
      } finally {
        clearTimeout(timeout);
      }
      if (!cancelled) loaded(data);
    };
    attempt(0);
    return () => {cancelled = true; clearTimeout(retryTimer); controller.abort();};
  }
  function completionParts(c:Count) {
    const total=c.total??c.n;
    const amounts=[c.k,c.m,Math.max(0,c.n-c.k-c.m),Math.max(0,total-c.n)];
    return ['available','wishlisted','unreviewed','ignored'].map((status,i)=>({
      amount:amounts[i],status,width:(amounts[i]/(total||1)*100)+'%',label:amounts[i]+' '+status,
    }));
  }
  // Compact meters are children of clickable browser rows, with no nested
  // focus targets. They share the exact segment order and palette of the main bar.
  function compactCompletion(c:Count) {
    const parts=completionParts(c);
    const label=parts.map(p=>p.label).join(', ');
    return h('span',{className:'sc-completion-bar sc-mini-meter',role:'img','aria-label':label,title:label},
      ...parts.map(p=>p.amount>0&&h('span',{key:p.status,className:'sc-segment sc-segment-'+p.status,style:{width:p.width}})));
  }
  function CompletionBar({c}:any) {
    const [tip,setTip]=useState(null as any);

    const position=(e:any,label:string)=>setTip({label,x:Math.max(8,Math.min(e.clientX+12,window.innerWidth-170)),y:Math.max(8,Math.min(e.clientY+16,window.innerHeight-42))});
    return h(React.Fragment,null,h('div',{className:'sc-completion-bar',role:'group','aria-label':'Catalog breakdown',onMouseLeave:()=>setTip(null)},...completionParts(c).map(({amount,status,width,label})=>
      amount>0&&h('span',{key:status,className:'sc-segment sc-segment-'+status,style:{width},'aria-label':label,tabIndex:0,
        onMouseEnter:(e:any)=>position(e,label),onMouseMove:(e:any)=>position(e,label),
        onFocus:(e:any)=>{const r=e.currentTarget.getBoundingClientRect();position({clientX:r.left,clientY:r.bottom},label);},
        onBlur:()=>setTip(null)}))),
      tip&&h('div',{className:'sc-pointer-tooltip',role:'tooltip',style:{left:tip.x,top:tip.y}},tip.label));
  }
  function Pagination({page,pageSize,total,changePage,changeSize,compact=false}:any) {
    const pages=Math.max(1,Math.ceil(total/pageSize));
    const visible=[...new Set([1,pages,...Array.from({length:5},(_,i)=>page+i-2).filter(n=>n>=1&&n<=pages)])].sort((a,b)=>a-b);
    return h('div',{className:'sc-pagination'},!compact&&h(PageSize,{pageSize,changeSize}),!compact&&h('strong',{className:'sc-scene-count'},`${total} scenes`),h('nav',{'aria-label':'Scene pages',className:'sc-page-buttons'},
      button('‹',()=>changePage(page-1),{disabled:page<=1,'aria-label':'Previous page'}),
      ...visible.flatMap((n,i)=>[i>0&&n>visible[i-1]+1?h('span',{key:'gap'+n,className:'sc-page-gap'},'…'):null,button(String(n),()=>changePage(n),{key:n,'aria-label':`Page ${n}`,'aria-current':n===page?'page':undefined,className:`btn ${n===page?'sc-current-page':''}`})]),
      button('›',()=>changePage(page+1),{disabled:page>=pages,'aria-label':'Next page'})),
      null);
  }
  const sizes = [20,40,60,120,250,500,1000];
  function PageSize({pageSize,changeSize}:any) {
    const preset=sizes.includes(pageSize);
    function custom(){
      const n=prompt('Scenes per page (1–1000)',String(pageSize));
      if(n && /^\d+$/.test(n) && validPageSize(n))changeSize(Number(n));
    }
    return h('div',{className:'sc-page-settings'},
      h('select',{className:'form-control sc-page-size','aria-label':'Scenes per page',value:preset?pageSize:'custom',
        onChange:(e:any)=>e.target.value==='custom'?custom():changeSize(Number(e.target.value))},
        ...sizes.map(n=>h('option',{key:n,value:n},String(n))),h('option',{value:'custom'},preset?'Custom…':`${pageSize} (custom)`)),
      !preset&&button('Edit',custom));
  }


  function Modal({title, close, children, subtitle, className='', iconClose=false}: any) {
    useEffect(() => {const listener = (e: KeyboardEvent) => {if(e.key === 'Escape') close();}; document.addEventListener('keydown', listener); return () => document.removeEventListener('keydown', listener);}, []);
    return h('div', {className: 'sc-modal-shade', onClick: close}, h('section', {className: `sc-modal card ${className}`, role: 'dialog', 'aria-modal': true, 'aria-label': title, onClick: (e: Event) => e.stopPropagation()},
      h('header', null, h('div',null,h('h3', null, title),subtitle&&h('div',{className:'sc-modal-subtitle'},subtitle)), button(iconClose?'×':'Close', close,iconClose?{className:'sc-modal-close',title:'Close','aria-label':'Close'}:{})), children));
  }
  function AddTracker({close, added, act}: any) {
    const [sources, setSources] = useState(null as any);
    const [kind, setKind] = useState('performer'), [source, setSource] = useState(''), [search, setSearch] = useState(''), [results, setResults] = useState([]), [descendants, setDescendants] = useState(true), [loading, setLoading] = useState(false), [error, setError] = useState('');
    useEffect(() => {
      const controller = new AbortController();
      rpc('sources', {}, controller.signal).then(boxes => {
        if (controller.signal.aborted) return;
        setSource(boxes[0]?.id || '');
        setSources(boxes);
      }).catch(e => {if (!controller.signal.aborted) setError(e.message);});
      return () => controller.abort();
    }, []);
    useEffect(() => {let alive = true; setResults([]); if (!search.trim()) return; const timer = setTimeout(() => {setLoading(true); rpc('search_library', {kind, search}).then((r: any) => {if(alive) setResults(r);}).catch((e: Error) => {if(alive) setError(e.message);}).finally(() => {if(alive) setLoading(false);});}, 300); return () => {alive = false; clearTimeout(timer);};}, [kind, search]);
    if (!sources) return h(Modal, {title:'Track a library performer or studio', close},
      error ? h('p',{role:'alert'},'Could not load StashBox sources. '+error) : h('p',{role:'status'},'Loading StashBox sources…'));
    const selectedSource = sources.find((s: any) => s.id === source);
    return h(Modal, {title: 'Track a library performer or studio', close},
      h('p', {className: 'text-muted'}, 'Starts a complete, paced catalog import. Existing StashBox IDs are required; related performers are not automatically tracked.'),
      h('div', {className: 'sc-toolbar'}, h('select', {className: 'form-control', 'aria-label': 'Entity type', value: kind, onChange: (e: any) => setKind(e.target.value)}, h('option', {value: 'performer'}, 'Performer'), h('option', {value: 'studio'}, 'Studio')),
        h('select', {className: 'form-control', 'aria-label': 'StashBox source', value: source, onChange: (e: any) => setSource(e.target.value)}, ...sources.map((s: any) => h('option', {key: s.id, value: s.id}, s.name)))),
      kind === 'studio' && h('label', null, h('input', {type: 'checkbox', checked: descendants, onChange: (e: any) => setDescendants(e.target.checked)}), ' Include child studios'),
      h('input', {className: 'form-control', autoFocus: true, placeholder: 'Search your Stash library…', 'aria-label': 'Search library', value: search, onChange: (e: any) => {setSearch(e.target.value); setError('');}}),
      loading && h('p', null, 'Searching…'), error && h('p', {role: 'alert'}, error),
      h('div', {className: 'sc-add-results'}, ...results.map((entity: any) => {
        const ids = entity.stash_ids.filter((id: any) => id.endpoint.replace(/\/$/, '') === selectedSource?.endpoint);
        return h('div', {className: 'sc-result', key: entity.id}, h('span', null, entity.name), ids.length ? ids.map((id: any) => button(ids.length > 1 ? `Track ${id.stash_id.slice(0,8)}…` : 'Track', () => act(async () => {const result = await rpc('add_tracker', {kind, source, local_id: entity.id, remote_id: id.stash_id, descendants}); added(result.id); close();}), {key: id.stash_id})) : h('a', {href: `/${kind === 'performer' ? 'performers' : 'studios'}/${entity.id}`, target: '_blank', rel: 'noreferrer'}, 'Add source ID in Stash'));
      })), !sources.length && h('p', null, 'Configure a StashBox in Stash Settings first.'));
  }
  const LOCAL_SCENES = `query($ids:[Int!],$perPage:Int!){findScenes(scene_ids:$ids,filter:{per_page:$perPage}){scenes{${sceneFields}}}}`;
  function sceneDuration(value: any) {
    if (value == null || !Number.isFinite(Number(value)) || Number(value) <= 0) return '';
    const seconds = Math.floor(Number(value));
    const minutes = Math.floor(seconds / 60);
    return seconds >= 3600 ? `${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}` : `${minutes}:${String(seconds%60).padStart(2,'0')}`;
  }
  const SceneCard = React.memo(function SceneCard({scene, id, local, native, selected, setSelected, review, setDetails, setNotice}: any) {
    const metadata = scene.metadata;
    const details=()=>setDetails(scene);
    const toggle=()=>setSelected((ids:string[])=>ids.includes(id)?ids.filter(key=>key!==id):[...ids,id]);
    const thumb = thumbnailUrl(scene);
    const fallback = h('div', {className: 'scene-card card sc-remote'},
      h('button', {className: 'sc-image-button', onClick: details, 'aria-label': `Details: ${scene.title}`}, thumb ? h('img', {src: thumb, loading: 'lazy', referrerPolicy:'no-referrer', alt: ''}) : h('div', {className: 'sc-no-image'}, scene.image_error ? 'Thumbnail unavailable' : 'No cached thumbnail')),
      h('div', {className: 'card-body'}, h('div',{className:'sc-card-title-row'},h('button', {className: 'sc-title', onClick: details, title:scene.title}, scene.title), h('span',{className:'sc-duration',title:'Duration'},sceneDuration(metadata.duration))),
        h('div',{className:'sc-card-meta-row'},h('span',{className:'sc-release-date'},scene.date || 'Undated'),metadata.studio?.name && h('span',{className:'sc-studio',title:metadata.studio.name},h('svg',{viewBox:'0 0 24 24',width:16,height:16,fill:'currentColor','aria-hidden':true},h('path',{d:'M3 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm16 4 4-3v12l-4-3z'})),h('span',null,metadata.studio.name))), h('p', {className: 'sc-cast'}, metadata.performers?.map((p: any) => p.performer.name).join(', ')),
        scene.available && h('a', {href: `/scenes/${scene.local_ids[0]}`}, 'Open in Stash')));
    return h('article', {className: `sc-card ${selected?'sc-selected':''}`},
      !scene.available && h('input',{type:'checkbox',className:'form-control card-check mousetrap sc-card-select',checked:selected,title:`Select ${scene.title}`,'aria-label':`Select ${scene.title}`,onChange:toggle}),
      scene.available && native && local ? h(Boundary, {fallback, onError:(message:string)=>setNotice('Native card unavailable: '+message)}, h(native, {scene: local, compact: false, zoomIndex: 1, width: 340})) : fallback,
      h('div', {className: 'sc-card-actions'}, scene.available ? h('span',{className:'sc-owned',title:'Available','aria-label':'Available'},icon('check')) : h(React.Fragment,null,
        iconButton('heart',scene.preference==='wishlisted'?'Remove from wishlist':'Wishlist',()=>review(scene.preference==='wishlisted'?'unreviewed':'wishlisted',[id]),scene.preference==='wishlisted'),
        iconButton('ban',scene.preference==='ignored'?'Stop ignoring':'Ignore',()=>review(scene.preference==='ignored'?'unreviewed':'ignored',[id]),scene.preference==='ignored')),
        iconButton('info','Scene details',details)));
  });

  function Details({scene, source, close}: any) {
    const m = scene.metadata, thumb=thumbnailUrl(scene);
    let remote:string|undefined;
    if(source?.endpoint && safeUrl(source.endpoint)) {
      const url=new URL(source.endpoint);url.pathname=url.pathname.replace(/\/graphql\/?$/,'').replace(/\/$/,'')+'/scenes/'+encodeURIComponent(scene.id);url.search='';url.hash='';remote=url.href;
    }
    return h(Modal, {title:scene.title,subtitle:[m.studio?.name,scene.date].filter(Boolean).join(', '),close,iconClose:true,className:'sc-scene-details'},
      thumb&&h('img',{className:'sc-detail-image',src:thumb,loading:'lazy',referrerPolicy:'no-referrer',alt:''}),
      h('div',{className:'sc-detail-summary'},h('div',{className:'sc-detail-performers'},...(m.performers||[]).map((p:any)=>h('span',{key:p.performer.id},h(GenderIcon,{gender:p.performer.gender}),p.performer.name))),
        h('div',{className:'sc-detail-facts'},m.code&&h('span',null,'Studio code: ',h('strong',null,m.code)),sceneDuration(m.duration)&&h('span',null,'Duration: ',h('strong',null,sceneDuration(m.duration))))),
      h('div',{className:'sc-detail-body'},h('h4',null,'Description:'),h('p',{className:'sc-detail-description'},m.details||'No description.'),
        !!m.tags?.length&&h('section',{className:'sc-detail-tags'},h('h5',null,'Tags:'),h('div',null,...m.tags.map((t:any)=>h('span',{key:t.id,className:'sc-tag-pill'},t.name)))),
        h('div',{className:'sc-toolbar sc-detail-links'},...(scene.local_ids||[]).map((id:string)=>h('a',{className:'btn btn-primary',key:id,href:`/scenes/${id}`},'Open local scene')),
          remote&&h('a',{href:remote,target:'_blank',rel:'noopener noreferrer',className:'btn btn-primary'},`Open in ${source.name||'StashBox'}`),
          ...(m.urls||[]).filter((u:any)=>safeUrl(u.url)).map((u:any)=>h('a',{key:u.url,href:u.url,target:'_blank',rel:'noopener noreferrer',className:'btn btn-secondary'},new URL(u.url).hostname)))));
  }

  const completedFolder='completed';
  const collectionGroups:LibraryGroup[]=[
    {id:'saved',label:'Views',glyph:'scene'},
    {id:'people',label:'Performers',glyph:'performer',trackers:true},
    {id:'companies',label:'Studios',glyph:'studio',trackers:true},
  ];
  function completionEntries(state:any, trackerId:string, viewId:string):LibraryEntry[] {
    if(!state)return [];
    const endpoints=new Map<string,string>(state.sources.map((s:any)=>[s.id,artEndpoint(s.endpoint)]));
    const names=new Map<string,string>((state.filter_names||[]).map(([source,kind,id,name]:string[])=>[[source,kind,id].join('|'),name]));
    const trackers=new Map<string,any>(state.trackers.map((t:any)=>[t.id,t]));
    const entries:LibraryEntry[]=(state.folders||[]).map((f:any)=>({...f,directory:true,group:'saved'}));
    function add(item:any,t:any,view:boolean) {
      const subjects:ArtSubject[]=[];
      if(t?.local_id&&!item.filters?.[t.kind+'_exclude']?.includes(t.remote_id))subjects.push({id:String(t.local_id),kind:t.kind,name:t.name});
      const endpoint=endpoints.get(t?.source);
      const search=[t?.name,item.filters?.search,ruleSummary(catalogFields,item.filters?.rules||[])];
      for(const kind of ['performer','studio','tag'] as const) {
        for(const id of item.filters?.[kind+'_exclude']||[])search.push(names.get([t?.source,kind,id].join('|')));
        for(const id of item.filters?.[kind]||[]) {
          if(t?.kind===kind&&id===t.remote_id)continue;
          const name=names.get([t?.source,kind,id].join('|'));
          if(name)search.push(name);
          if(endpoint)subjects.push({id,kind,endpoint,name});
        }
      }
      const c=item.counters;
      entries.push({id:item.id,name:item.name,group:view?'saved':t.kind==='studio'?'companies':'people',
        parent:view?item.folder:null,subjects:uniqueSubjects(subjects),search:search.filter(Boolean).join(' '),
        active:view?viewId===item.id:!viewId&&trackerId===item.id,
        meter:c&&compactCompletion(c),detail:count(c)+(t?.complete?'':', partial'),complete:!!t?.complete&&c?.n>0&&c.k===c.n,partial:c?.k>0});
    }
    for(const t of state.trackers)add(t,t,false);
    for(const v of state.views)add(v,trackers.get(v.tracker),true);
    const links=entries.filter(x=>x.group==='saved'&&x.complete);
    entries.push(
      {id:completedFolder,name:'Completed',group:'saved',directory:true,
        special:{links,icon:h('span',{className:'sc-completed-folder'},libraryIcon('folder'),icon('check')),
          empty:state.counts_pending?'Loading counts…':'Views appear here when you have every non-ignored scene.'}},
      {id:'@wishlist',name:'Wishlisted',group:'saved',active:trackerId==='@wishlist',
        special:{icon:h('span',{className:'sc-wish-file'},icon('heart'))}});
    return entries;
  }
  function collectionPath(nav:any) {
    const path=readLibraryPath(window.location?.search||'');
    if(nav.tracker==='@wishlist')return {};
    if(nav.view?.folder && !path.saved)path.saved=nav.view.folder;
    if(nav.tracker && !nav.view && nav.tracker!=='@wishlist')path.tab='trackers';
    return path;
  }
  const pageSizeKey='stash-completionist.pageSize';
  const validPageSize=(value:any)=>Number.isInteger(Number(value))&&Number(value)>=1&&Number(value)<=1000?Number(value):null;
  function preferredPageSize(){try{return validPageSize(window.localStorage?.getItem(pageSizeKey))||20;}catch{return 20;}}
  function restoreNavigation(href:string,state:any,preferred=20) {
    const params=new URL(href).searchParams;
    const view=state.views.find((v:any)=>v.id===params.get('view'));
    const requested=view?.tracker||params.get('tracker');
    const tracker=requested==='@wishlist'||state.trackers.some((t:any)=>t.id===requested)?requested:'';
    const raw=Number(params.get('page')||1);
    return {tracker,view:tracker?view:undefined,pageSize:validPageSize(params.get('pageSize'))||preferred,page:tracker&&Number.isSafeInteger(raw)&&raw>0?raw:1};
  }
  function App() {
    const [state, setState] = useState(null as any);
    const [trackerId, setTrackerId] = useState(''), [viewId, setViewId] = useState('');
    const [filters, setFilters] = useState(emptyFilters()), [workingNames,setWorkingNames] = useState(new Map<string,string>());
    const [creating,setCreating]=useState(null as null|string);
    const [proposedTitle,setProposedTitle]=useState('');
    const [pageSize,setPageSize] = useState(preferredPageSize), [editor,setEditor] = useState(null as null|string), [genders,setGenders] = useState(['FEMALE','MALE','TRANSGENDER_MALE','TRANSGENDER_FEMALE','INTERSEX','NON_BINARY','UNKNOWN']);
    const [page, setPage] = useState(1), [sort, setSort] = useState('date'), [result, setResult] = useState({scenes: [], total: 0, counters: {k:0,m:0,n:0}});
    const [selected, setSelected] = useState([]), [locals, setLocals] = useState({});
    const native=useNativeCard('SceneCard');
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
    const [add, setAdd] = useState(false), [details, setDetails] = useState(null), [activity,setActivity]=useState(false);
    const [dismissedSync,dismissSync]=useState('');
    const revision=resultsRevision(state?.jobs||[]);
    const localCount=useSceneCount(state?.library_synced);
    const mainRef=useRef(null);
    useEffect(()=>{if(mainRef.current)mainRef.current.scrollTop=0;},[trackerId,viewId,page]);
    const [path,setPath] = useState({} as LibraryPath), [optimistic,setOptimistic] = useState({} as any);
    const reviewQueue=useRef(Promise.resolve()), pendingReviews=useRef(0), reviewSequence=useRef(0), reviewVersions=useRef({} as any), reviewTimer=useRef(null);
    const pageCache=useRef(new Map()), nativeCache=useRef(new Map());
    const [loadingScenes,setLoadingScenes]=useState(false), [sceneError,setSceneError]=useState('');
    const [loadAttempt,setLoadAttempt]=useState(0), [sceneAttempt,setSceneAttempt]=useState(0);
    const [countAttempt,setCountAttempt]=useState(0), [countError,setCountError]=useState('');
    const [reviewRevision,setReviewRevision]=useState(0);
    const displayedPage=useRef('');
    const [naming,setNaming]=useState(null as any),[leaveTarget,setLeaveTarget]=useState(null as any),[toast,setToast]=useState('');
    const [direction,setDirection]=useState('desc');
    const request = useRef(0);
    const historyInitialized=useRef(false),lastNavigationUrl=useRef('');
    useEffect(()=>{gql('{__type(name:"GenderEnum"){enumValues{name}}}').then((r:any)=>{if(r.__type?.enumValues?.length)setGenders([...r.__type.enumValues.map((v:any)=>v.name),'UNKNOWN'].filter((v,i,a)=>a.indexOf(v)===i));}).catch(()=>{});},[]);
    const wishlist=trackerId==='@wishlist';
    const sceneKey=(scene:any)=>wishlist?`${scene.source}:${scene.id}`:scene.id;
    const tracker = state?.trackers.find((t: any) => t.id === trackerId);
    const activeView = state?.views.find((v: any) => v.id === viewId);
    const dirty=!!activeView && (filterSignature(filters)!==filterSignature(activeView.filters)
      || !!proposedTitle && proposedTitle!==activeView.name);
    const facetCache=useMemo(()=>new Map<string,Promise<any[]>>(),[revision,reviewRevision]);

    useUnloadWarning(dirty);
    useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),3500);return()=>clearTimeout(timer);},[toast]);
    const refresh = async () => {const s = await rpc('dashboard'); setState(s); return s;};
    useEffect(() => {
      const cancel = loadCollection('dashboard', {include_counts:false}, s => {
        const nav = restoreNavigation(window.location?.href || 'http://localhost'+PATH, s, preferredPageSize());
        setPath(collectionPath(nav));
        setTrackerId(nav.tracker);
        setViewId(nav.view?.id || '');
        setFilters(nav.view?.filters || emptyFilters());
        setPage(nav.page);
        setPageSize(nav.pageSize);
        setLoadingScenes(!!nav.tracker);
        setState(s);
      }, setError);
      return () => {cancel(); clearTimeout(reviewTimer.current);};
    }, [loadAttempt]);
    useEffect(()=>{
      if(!state||!window.location||!window.history)return;
      const url=new URL(window.location.href);
      if(url.pathname!==PATH)return;
      for(const key of ['tracker','view','page','pageSize','saved','tab'])url.searchParams.delete(key);
      if(path.saved)url.searchParams.set('saved',path.saved);
      if(path.tab==='trackers'&&!trackerId)url.searchParams.set('tab','trackers');
      if(trackerId){url.searchParams.set('tracker',trackerId);if(viewId)url.searchParams.set('view',viewId);url.searchParams.set('page',String(page));}
      url.searchParams.set('pageSize',String(pageSize));
      const target=url.pathname+url.search+url.hash;
      if(url.href!==window.location.href){
        const method=historyInitialized.current?'pushState':'replaceState';
        window.history[method](window.history.state,'',target);
      }
      historyInitialized.current=true;lastNavigationUrl.current=target;
    },[trackerId,viewId,page,pageSize,state,path]);
    useEffect(()=>{try{window.localStorage?.setItem(pageSizeKey,String(pageSize));}catch{}},[pageSize]);
    useEffect(()=>{
      if(!state||!window.addEventListener)return;
      const navigate=()=>{
        if(window.location.pathname!==PATH)return;
        const nav=restoreNavigation(window.location.href,state,preferredPageSize());
        if(dirty&&nav.view?.id!==viewId){
          window.history.pushState(window.history.state,'',lastNavigationUrl.current);
          setLeaveTarget({id:nav.tracker,view:nav.view,destination:collectionPath(nav),page:nav.page,pageSize:nav.pageSize});
          return;
        }
        if(nav.tracker!==trackerId||nav.view?.id!==(viewId||undefined)){
          setFilters(nav.view?.filters||emptyFilters());setSelected([]);setEditor(null);setProposedTitle('');setWorkingNames(new Map());
        }
        setPath(collectionPath(nav));
        if(nav.tracker==='@wishlist'&&['popularity','trending'].includes(sort))setSort('date');setTrackerId(nav.tracker);setViewId(nav.view?.id||'');setPage(nav.page);setPageSize(nav.pageSize);
        historyInitialized.current=false;
        lastNavigationUrl.current=window.location.pathname+window.location.search+window.location.hash;
      };
      window.addEventListener('popstate',navigate);return()=>window.removeEventListener('popstate',navigate);
    },[state,trackerId,viewId,dirty]);
    useEffect(()=>{pageCache.current.clear();},[revision,reviewRevision]);
    useEffect(()=>{nativeCache.current.clear();},[state?.library_synced]);
    useEffect(() => {
      const seq=++request.current, version=reviewSequence.current;
      if(!state || !trackerId)return;
      setSceneError('');
      const key=JSON.stringify([trackerId,filters,page,pageSize,sort,direction]);
      const samePage=displayedPage.current===key;
      const controller=new AbortController();
      const apply=async(r:any)=>{
        if(seq!==request.current)return;
        displayedPage.current=key;
        setResult(r);setLoadingScenes(false);
        const known:any={}, missing=new Set<string>();
        for(const s of r.scenes)if(s.available){
          const id=String(s.local_ids[0]);
          if(nativeCache.current.has(id))known[id]=nativeCache.current.get(id);
          else missing.add(id);
        }
        if(!samePage||!missing.size)setLocals(known);
        if(missing.size){try{
          const local=await gql(LOCAL_SCENES,{ids:[...missing].map(Number),perPage:missing.size},controller.signal);
          if(seq!==request.current)return;
          for(const scene of local.findScenes.scenes)nativeCache.current.set(String(scene.id),scene);
          while(nativeCache.current.size>500)nativeCache.current.delete(nativeCache.current.keys().next().value);
          setLocals({...known,...Object.fromEntries(local.findScenes.scenes.map((scene:any)=>[scene.id,scene]))});
        }catch(e:any){if(seq===request.current)setNotice('Native cards unavailable: '+e.message);}}
      };
      let cancel: (()=>void) | undefined;
      const cached=pageCache.current.get(key);
      if(cached){apply(cached);}else{
        if(!samePage){displayedPage.current='';setLoadingScenes(true);setResult({scenes:[],total:0,counters:{k:0,m:0,n:0}});}
        cancel=loadCollection('browse',{tracker:trackerId,filters,page,sort,direction,page_size:pageSize,include_facets:false},r=>{
          if(seq!==request.current||version!==reviewSequence.current)return;
          pageCache.current.set(key,r);
          while(pageCache.current.size>20)pageCache.current.delete(pageCache.current.keys().next().value);
          return apply(r);
        },message=>{if(seq===request.current){setSceneError(message);setLoadingScenes(false);}});
      }
      return()=>{request.current++;controller.abort();cancel?.();};
    },[!!state,trackerId,JSON.stringify(filters),page,pageSize,sort,direction,revision,reviewRevision,sceneAttempt]);
    useEffect(() => {
      if (!state?.counts_pending) return;
      setCountError('');
      return loadCollection('dashboard', {}, full => {
        // Never overwrite a newer dashboard returned after an edit.
        setState((current:any) => current === state ? full : current);
      }, setCountError);
    }, [state, countAttempt]);
    async function act(fn: () => Promise<any>) {
      setBusy(true); setError('');
      try {await fn(); await refresh();} catch(e: any) {setError(e.message);} finally {setBusy(false);}
    }
    function selectTracker(id:string,view?:any,force=false,destination?:LibraryPath) {
      if(dirty&&!force){setLeaveTarget({id,view,destination});return;}
      if(id==='@wishlist'&&['popularity','trending'].includes(sort))setSort('date');
      setPath(destination??{...path,tab:id&&!view&&id!=='@wishlist'?'trackers':''});
      setProposedTitle('');setWorkingNames(new Map());setCreating(null);
      setTrackerId(id);setViewId(view?.id||'');setFilters(view?.filters||emptyFilters());
      setPage(1);setSelected([]);setEditor(null);
    }
    const router=api.libraries?.ReactRouterDOM?.useHistory?.();
    useViewGuard(router,dirty,resume=>setLeaveTarget({resume}));
    useEffect(()=>router?.listen((location:any,action:string)=>{
      // The top-level plugin link can be clicked while this route is mounted.
      if(action==='PUSH'&&location.pathname===PATH&&!location.search){
        historyInitialized.current=false;
        selectTracker('',undefined,true,{});
      }
    }),[router]);
    function changeFilter(update: any) {setFilters({...filters, ...update}); setPage(1); setSelected([]);}
    const startJob = (kind: string) => act(() => rpc('start_job', {kind, tracker: trackerId}));
    const review = useMemo(()=>(preference: string, ids: string[]) => {
      pageCache.current.clear();
      const version=++reviewSequence.current, source=tracker?.source;
      const items=wishlist?ids.map(key=>{const split=key.indexOf(':');return {source:key.slice(0,split),id:key.slice(split+1)};}):ids.map(id=>({source,id}));
      const keys=new Set<string>(items.map((item:any)=>`${item.source}:${item.id}`));
      keys.forEach(key=>reviewVersions.current[key]=version);
      setOptimistic((o:any)=>({...o,...Object.fromEntries([...keys].map(key=>[key,preference]))}));
      pendingReviews.current++;clearTimeout(reviewTimer.current);
      // Serialize saves, so repeated toggles cannot reach the backend out of order.
      reviewQueue.current=reviewQueue.current.then(async()=>{
        try {
          for(let offset=0;offset<ids.length;offset+=500)await rpc(wishlist?'review_wishlist':'review',wishlist?{items:items.slice(offset,offset+500),preference}:{tracker:trackerId,filters,ids:ids.slice(offset,offset+500),preference});
          setResult((r:any)=>({...r,scenes:r.scenes.map((scene:any)=>keys.has(`${scene.source}:${scene.id}`)&&!scene.available?{...scene,preference,status:preference}:scene)}));
        } catch(e:any) {setError('Could not save review: '+e.message);}
        finally {
          setOptimistic((o:any)=>{const next={...o};keys.forEach(key=>{if(reviewVersions.current[key]===version)delete next[key];});return next;});
          pendingReviews.current--;
          if(!pendingReviews.current)reviewTimer.current=setTimeout(()=>{refresh().then(()=>setReviewRevision((n:number)=>n+1)).catch((e:any)=>setError(e.message));},250);
        }
      });
    },[trackerId,tracker?.source,filters]);
    const grid=useMemo(()=>{
      const checked=new Set(selected);
      return h('div',{className:'sc-grid'},...result.scenes.map((s:any)=>{
        const key=`${s.source}:${s.id}`, id=sceneKey(s), preference=optimistic[key];
        return h(SceneCard,{key,id,scene:preference&&!s.available?{...s,preference,status:preference}:s,
          local:(locals as any)[s.local_ids[0]],native,selected:checked.has(id),setSelected,review,setDetails,setNotice});
      }));
    },[result.scenes,selected,locals,native,optimistic,review]);
    const suggestedName = () => filterSource.suggest(rules);
    function saveFolder(){
      if(activeView)return activeView.folder||'';
      return path.saved===completedFolder?'':browser.here('saved');
    }
    async function saveView(name=proposedTitle||activeView?.name,asNew=false,folder=saveFolder(),target=trackerId,query=filters,labels=rules) {
      if(!name)return false;
      setBusy(true);setError('');
      try{
        const saved=await rpc('save_view',{...(!asNew&&activeView?{id:activeView.id}:{}),tracker:target,filters:query,name,...(asNew?{folder}:{})});
        // The write has committed. Open immediately and refresh counters separately.
        // A failed follow-up read must never invite a duplicate Create.
        const entry={id:saved.id,name,folder,tracker:target,filters:query};
        setState((s:any)=>{
          const source=s.trackers.find((t:any)=>t.id===target)?.source;
          const names=[...(s.filter_names||[])];
          for(const row of labels)if(filterEntityKeys.includes(row.field))
            for(const item of [...row.value,...(row.exclude||[])])names.push([source,row.field,item.id,item.name]);
          return {...s,views:[...s.views.filter((v:any)=>v.id!==saved.id),entry],filter_names:names,counts_pending:true};
        });
        if(asNew)selectTracker(target,entry,true,{saved:folder});
        else {setViewId(saved.id);setProposedTitle('');}
        setNaming(null);setToast(asNew?'View created':'View updated');return true;
      }catch(e:any){setError(e.message);return false;}finally{setBusy(false);}
    }
    async function renameView(id:string,name:string) {
      // Only the name is persisted. Keep the current filters and any edits in memory.
      await rpc('rename_view',{id,name});
      if(id===viewId)setProposedTitle('');
      setState((s:any)=>({...s,views:s.views.map((v:any)=>v.id===id?{...v,name}:v)}));
    }
    async function rename(name:string) {
      setBusy(true);setError('');setNaming(null);
      try {
        if(activeView)await renameView(activeView.id,name);
        else {
          await rpc('rename_tracker',{id:trackerId,name});
          await refresh();
          setToast('Renamed tracker!');
        }
      } catch(e:any) {setError(e.message);}
      finally {setBusy(false);}
    }

    const filterNames=useMemo(()=>{
      const names=new Map<string,string>(workingNames);
      for(const [source,kind,id,name] of state?.filter_names||[])
        if(source===tracker?.source)names.set(kind+':'+id,name);
      return names;
    },[state?.filter_names,tracker?.source,workingNames]);
    const rules=useMemo(()=>catalogRules(filters,filterNames),[filters,filterNames]);
    const fieldsFor=(t:any)=>state?.sources.find((s:any)=>s.id===t?.source)?.fields||[];
    const version=revision+'-'+reviewRevision;
    const filterSource=catalogSource(tracker,fieldsFor(tracker),facetCache,genders,filters,rules,version);
    function applyFilters(next:FilterRule[], suggested?:string){
      setEditor(null);
      const updated=catalogFilters(next,filters,rules);
      if(filterSignature(updated)!==filterSignature(filters)){
        const names=new Map<string,string>();
        for(const row of next)if(filterEntityKeys.includes(row.field))
          for(const item of [...row.value,...(row.exclude||[])])names.set(row.field+':'+item.id,item.name);
        setWorkingNames(names);
        setProposedTitle(suggested||'');
        setFilters(updated);setPage(1);setSelected([]);
      }
    }
    function addView(){
      if(!state.trackers.length){setAdd(true);return;}
      if(dirty){setLeaveTarget({create:true});return;}
      beginView();
    }
    function beginView(){
      setError('');
      setCreating(tracker?.id || (state.trackers.length===1 ? state.trackers[0].id : ''));
    }
    const entries=useMemo(()=>completionEntries(state,trackerId,viewId),[state,trackerId,viewId]);
    const atHome=!tracker&&!wishlist;
    const title=wishlist?'Wishlisted':proposedTitle||activeView?.name||tracker?.name;
    const browser=useLibraryBrowser({
      title:'Completionist',pageTitle:title,home:atHome,ready:!!state,locked:busy,
      entries,groups:[{...collectionGroups[0],createView:state?.trackers.length?addView:undefined},...collectionGroups.slice(1)],path,switchTab:tab=>setPath({...path,tab}),

      navigate(next,replace){
        if(replace)historyInitialized.current=false;
        if(atHome||replace)setPath(next);
        else selectTracker('',undefined,false,next);
      },
      open(item,via){
        if(item.id==='@wishlist')return selectTracker(item.id,undefined,false,{});
        const view=item.group==='saved'&&state.views.find((v:any)=>v.id===item.id);
        if(view&&view.id===viewId)return setPath({saved:via||view.folder||''});
        if(view)selectTracker(view.tracker,view,false,{saved:via||view.folder||''});
        else selectTracker(item.id);
      },
      async change(action,args){
        if(action==='rename'&&!entries.find(x=>x.id===args.id)?.directory)
          return renameView(args.id,args.name);
        const op=({move:'move_items',create:'create_folder',rename:'rename_folder',remove:'delete_folder'} as any)[action];
        const data=await rpc(op,args);
        setState((s:any)=>({...s,folders:data.folders,views:s.views.map((v:any)=>({...v,folder:data.locations[v.id]||null}))}));
      }
    });
    const jobs=useCollectionJobs(state,setState,busy||browser.working,activity);
    if (!state) return h('div',{className:'sc-app'},
      librarySidebar(browser,null),
      h('main',{className:'sc-main'},error
        ? h('div',{className:'alert alert-danger',role:'alert'},'Could not load Completionist. '+error,
            button('Retry',()=>{setError('');setLoadAttempt((n:number)=>n+1);}))
        : h('p',{role:'status'},'Loading collection…')));
    const folders=state.folders||[];
    const base=state.trackers.find((t:any)=>t.id===creating);
    const draftFilters=emptyFilters();
    const viewFolder=activeView&&(path.saved===completedFolder?completedFolder:activeView.folder);
    const activeJobs=jobs.filter(j=>!jobFinished(j));
    const syncing=activeJobs.some(j=>j.kind==='sync');
    const importing=activeJobs.some(j=>j.tracker===trackerId&&j.kind==='full'&&jobRunning(j));
    const suggestion=syncSuggestion(state,localCount,syncing);
    const sync=()=>startJob('sync');
    const historyButton=button(icon('history'),()=>setActivity(true),{className:'sc-history',
      title:'Library activity and recent jobs','aria-label':'Library activity and recent jobs'});
    const source=state.sources.find((s:any)=>s.id===tracker?.source)?.name;
    const rankingAge=tracker?.rankings_updated?'Rankings refreshed '+date(tracker.rankings_updated):'No cached rankings yet';

    const actions=[
      ...(activeView?[{label:'Move…',run:()=>browser.promptFor('move','saved',browser.index.byId.get(activeView.id)),disabled:busy}]:[]),
      {label:activeView?'Save as…':'Save view…',run:()=>setNaming({mode:'save',name:suggestedName()}),disabled:busy},
      ...(dirty?[{label:'Revert changes',run:()=>{setProposedTitle('');setWorkingNames(new Map());setFilters(activeView.filters);setPage(1);setSelected([]);},disabled:busy}]:[]),
      {label:'Rename…',run:()=>setNaming({mode:'rename',name:title}),disabled:busy},
      {label:'Check for new scenes',run:()=>startJob('new'),disabled:busy||!tracker?.complete||state.quiesced},
      {label:'Refresh rankings',run:()=>startJob('rankings'),disabled:busy||!tracker?.complete||state.quiesced},
      {label:'Refresh catalog',run:()=>startJob('full'),disabled:busy||state.quiesced},
      {label:'Cache thumbnails for offline use',run:()=>startJob('thumbnails'),disabled:busy||state.quiesced},
      {label:activeView?'Delete view…':'Remove tracker…',danger:true,disabled:busy,run:()=>{if(confirm(activeView?'Delete this view?':'Remove this tracker and its views? Cached metadata and review choices are retained.'))act(async()=>{await rpc(activeView?'delete_view':'remove_tracker',{id:activeView?.id||trackerId,confirmed:true});selectTracker('',undefined,true);});}}
    ];
    const statuses=selectedStatuses(filters);
    const pager={page,pageSize,total:result.total,changePage:setPage,changeSize:(n:number)=>{setPageSize(n);setPage(1);}};
    return h('div',{className:atHome?'sc-app sc-library':'sc-app'},
      librarySidebar(browser,h('div',{className:'lb-footer'},
        h(Jobs,{jobs:activeJobs,act,trackers:state.trackers,busy}),
        state.counts_pending && (countError
          ? h('div',{role:'alert'},'Could not load counts. '+countError,' ',button('Retry',()=>setCountAttempt((n:number)=>n+1)))
          : h('small',{className:'text-muted',role:'status'},'Loading counts…')),
        h('div',{className:'sc-sidebar-tools'},
          !!state.trackers.length&&button(h(React.Fragment,null,libraryIcon('plus',15),'Add view'),addView,
            {className:'sc-add-tracker',disabled:browser.locked}),
          button(h(React.Fragment,null,libraryIcon('plus',15),'Add tracker'),()=>setAdd(true),
            {className:'sc-add-tracker',disabled:busy||state.quiesced}),historyButton))),
      h('main',{className:'sc-main',ref:mainRef},
        !atHome&&h('header',{className:'sc-header'},browser.expand,
          browser.hidden&&lbButton('Library home',()=>browser.navigate({}),'home'),
          h('div',{className:'sc-heading'},
            viewFolder&&libraryBread(browser,collectionGroups[0],viewFolder),
            h('h1',null,activeView?h(EditableTitle,{key:activeView.id,title,rename,locked:browser.locked}):title),
            tracker&&h('div',{className:'sc-metadata',title:rankingAge+', Library synced '+date(state.library_synced)},
              h('span',{className:tracker.complete?'':'sc-partial'},
                (!tracker.complete?'Partial catalog':tracker.refreshed?'Updated '+date(tracker.refreshed):'Catalog imported')
                +(source?' from '+source:'')),
              ['popularity','trending'].includes(sort)&&h('span',null,rankingAge))),
          h('div',{className:'sc-header-actions'},browser.hidden&&historyButton,
            dirty&&h('small',{className:'vf-unsaved'},'Unsaved'),
            tracker&&filterButton('Save',()=>activeView?saveView():setNaming({mode:'save',name:suggestedName()}),
              dirty||!activeView?'vf-primary':'',{disabled:busy||(!!activeView&&!dirty)}),
            tracker&&h(ActionsMenu,{items:actions}))),
        suggestion&&suggestion!==dismissedSync&&h('div',{className:'sc-sync-suggestion',role:'status'},
          icon('sync'),h('span',null,suggestion),button('Sync now',sync,{disabled:busy}),
          button(icon('close'),()=>dismissSync(suggestion),{className:'sc-icon-button','aria-label':'Dismiss sync suggestion',title:'Dismiss'})),
        error && h('div',{className:'alert alert-danger',role:'alert'},error,button('Dismiss',()=>setError(''))),notice && h('div',{className:'alert alert-info',role:'status'},notice,button('Dismiss',()=>setNotice(''))),
        state.quiesced&&h('div',{className:'alert alert-warning'},'Prepared for removal. Background work is disabled.',
          button('Reset Completionist',()=>{
            if(confirm('Permanently erase Completionist data and start over? Your Stash library is unaffected.'))
              act(async()=>{await rpc('reset',{confirmed:true});selectTracker('',undefined,true,{});});
          },{disabled:busy})),
        atHome&&h(LibraryPane,{browser,empty:!state.trackers.length&&h('div',{className:'sc-empty card'},
          h('h2',null,'Start with someone worth collecting.'),h('p',null,'Track a performer or studio from your library. Their catalog stays here for offline browsing, with no changes to your Stash library.'),
          button('+ Add your first tracker',()=>setAdd(true),{className:'btn btn-primary',disabled:state.quiesced}))}),
        (tracker || wishlist) && h(React.Fragment,null,
          tracker&&h('section',{className:'sc-progress'},
            h('strong',{className:'sc-count'},count(result.counters)),h(CompletionBar,{c:result.counters}),
            h('small',{title:'Available share of non-ignored scenes'},result.counters.n?Math.round(100*result.counters.k/result.counters.n)+'%':'')),
          h('section',{className:'sc-filters'},h('div',{className:'sc-toolbar sc-scene-toolbar'},tracker&&h(FilterBar,{source:filterSource,rules,open:(key='')=>setEditor(key),apply:applyFilters,disabled:busy}),
            h('div',{className:'sc-sort-control'},h('select',{className:'form-control','aria-label':'Sort scenes by',value:sort,onChange:(e:any)=>{setSort(e.target.value);setPage(1);setSelected([]);}},...Object.entries({date:'Release date',title:'Title',created:'Created at',updated:'Updated at',duration:'Duration',...(!wishlist?{popularity:'Popularity',trending:'Trending'}:{})}).map(([value,label])=>h('option',{key:value,value},label))),
              button(h('svg',{viewBox:'0 0 24 24',width:22,height:22,fill:'none',stroke:'currentColor',strokeWidth:2,'aria-hidden':true},h('path',{d:direction==='desc'?'M5 3v18m-3-3 3 3 3-3M12 5h10M12 10h7M12 15h4':'M5 21V3M2 6l3-3 3 3M12 5h4M12 10h7M12 15h10'})),()=>{setDirection(direction==='desc'?'asc':'desc');setPage(1);setSelected([]);},{className:'btn btn-secondary sc-sort-direction',title:`${direction==='desc'?'Descending':'Ascending'} — click to reverse`,'aria-label':`Sort ${direction==='desc'?'descending':'ascending'}; reverse direction` }))),
            null),
          h('div',{className:'sc-list-controls'},selected.length===0&&!wishlist && h('div',{className:'sc-status-toggles',role:'group','aria-label':'Scene statuses'},...statusChoices.map(status=>button(icon(({available:'check',wishlisted:'heart',ignored:'ban',unreviewed:'circle'} as any)[status]),()=>{const current=statuses;changeFilter({statuses:current.includes(status)?current.filter(s=>s!==status):[...current,status],status:'',hide_ignored:false});},{key:status,title:status[0].toUpperCase()+status.slice(1),'aria-label':`Show ${status}`,'aria-pressed':statuses.includes(status),className:`btn sc-status-toggle sc-status-${status} ${statuses.includes(status)?'is-active':''}`}))),selected.length>0&&h('div',{className:'sc-toolbar sc-bulk'},h('div',{className:'sc-selection-count'},button('×',()=>setSelected([]),{title:'Deselect all','aria-label':'Deselect all'}),h('span',null,selected.length),button(icon('collection'),()=>setSelected([...new Set([...selected,...result.scenes.filter((s:any)=>!s.available).map(sceneKey)])]),{title:'Select all missing scenes on this page','aria-label':'Select page'})),
            ...['wishlisted','ignored','unreviewed'].map(p=>button(icon(({wishlisted:'heart',ignored:'ban',unreviewed:'circle'} as any)[p]),()=>review(p,selected),{key:p,title:({wishlisted:'Wishlist selected',ignored:'Ignore selected',unreviewed:'Clear selected reviews'} as any)[p],'aria-label':({wishlisted:'Wishlist selected',ignored:'Ignore selected',unreviewed:'Clear selected reviews'} as any)[p],className:'sc-icon-button',disabled:busy}))),h(Pagination,{...pager})),
          grid,
          loadingScenes&&h('p',{className:'sc-empty',role:'status'},'Loading scenes…'),
          sceneError&&h('div',{className:'alert alert-danger',role:'alert'},'Could not load scenes. '+sceneError,
            button('Retry',()=>{setLoadingScenes(true);setSceneAttempt((n:number)=>n+1);})),
          !loadingScenes&&!sceneError&&!result.scenes.length&&h('p',{className:'sc-empty',role:'status'},
            importing?'Importing the catalog. Results will appear automatically.':
              wishlist?'No wishlisted scenes match.':'No cached scenes match this view.'),
          h(Pagination,{compact:true,...pager}))),

      toast&&h('div',{className:'sc-toast',role:'status'},toast),
      libraryDialogs(browser),
      creating!==null&&h(FilterEditor,{
        source:catalogSource(base,fieldsFor(base),facetCache,genders,draftFilters,[],version),
        rules:[],close:()=>setCreating(null),error,busy,
        create:{title:'New view',folder:saveFolder(),folders,needsTracker:!base,
          tracker:(reset:()=>void,hasRules:boolean)=>h('label',{className:'vf-tracker'},'Tracker',
            h('select',{'aria-label':'Tracker',value:creating,...(!base&&{'data-focus':true}),
              onChange:(e:any)=>{reset();setCreating(e.target.value);}},
              !base&&h('option',{value:'',disabled:true},'Choose a tracker…'),
              ...['performer','studio'].map(kind=>{
                const choices=state.trackers.filter((t:any)=>t.kind===kind);
                return choices.length?h('optgroup',{key:kind,label:kind==='performer'?'Performers':'Studios'},
                  ...choices.map((t:any)=>h('option',{key:t.id,value:t.id},t.name+
                    (kind==='studio'&&t.descendants?' (including sub-studios)':'')))):null;
              }))),
          submit:(name:string,folder:string,next:FilterRule[])=>saveView(name,true,folder,base.id,catalogFilters(next,draftFilters,[]),next)},
      }),
      editor!=null&&tracker&&h(FilterEditor,{source:filterSource,currentName:activeView&&title,rules,focus:editor,apply:applyFilters,close:()=>setEditor(null)}),
      naming&&h(NameDialog,{title:naming.mode==='rename'?'Rename '+(activeView?'view':'tracker'):'Save view as',
        initialName:naming.name,close:()=>setNaming(null),busy,error,folders:naming.mode==='save'?folders:undefined,
        initialFolder:saveFolder(),
        submit:(name:string,folder:string)=>naming.mode==='rename'?rename(name):saveView(name,true,folder)}),
      leaveTarget&&leaveDialog((saved:boolean)=>{
        if(leaveTarget.create){
          if(!saved){
            setFilters(activeView.filters);setProposedTitle('');setWorkingNames(new Map());setPage(1);setSelected([]);
          }
          return beginView();
        }
        if(leaveTarget.resume)return leaveTarget.resume();
        selectTracker(leaveTarget.id,leaveTarget.view,true,leaveTarget.destination);
        if(leaveTarget.page){setPage(leaveTarget.page);setPageSize(leaveTarget.pageSize);}
      },()=>setLeaveTarget(null),()=>saveView(),busy,error),
      add&&h(AddTracker,{close:()=>setAdd(false),added:(id:string)=>selectTracker(id),act}),details&&h(Details,{scene:details,source:state.sources.find((s:any)=>s.id===details.source),close:()=>setDetails(null)}),
      activity&&h(Activity,{jobs,trackers:state.trackers,act,busy,sync,syncing,state,close:()=>setActivity(false)}));
  }
  register('Completionist', 'faListCheck', 'faTasks');
