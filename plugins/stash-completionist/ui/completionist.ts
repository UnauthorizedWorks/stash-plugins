  type Filters = {statuses?: string[];performer?: string[]; studio?: string[]; tag?: string[]; performer_mode?: string; tag_mode?: string; studio_descendants?: boolean; search?: string; status?: string; hide_ignored?: boolean};
  type Count = {k: number; m: number; n: number};
  const emptyFilters = (): Filters => ({performer: [], studio: [], tag: [], performer_mode: 'any', tag_mode: 'any', studio_descendants: true, search: '', status: '', hide_ignored:true});
  const statusChoices=['available','wishlisted','ignored','unreviewed'];
  const selectedStatuses=(f:Filters):string[]=>f.statuses ?? statusChoices.filter(status=>(!f.status || (f.status==='missing'?status!=='available':status===f.status))&&(!f.hide_ignored||status!=='ignored'));
  const count = (c: Count) => c ? `${c.k}${c.m ? '+'+c.m : ''}/${c.n}` : '…';
  const countClass = (c:Count) => c?.n>0 && c.k===c.n ? 'sc-count-complete' : c?.k>0 ? 'sc-count-partial' : '';
  const icon = (name: string) => h('svg', {viewBox:'0 0 24 24',width:18,height:18,fill:'none',stroke:'currentColor',strokeWidth:2,'aria-hidden':true}, ...({close:['M6 6l12 12','M18 6 6 18'],circle:['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],heart:['M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z'],ban:['M5 5l14 14','M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],check:['m5 12 4 4L19 6'],info:['M12 11v6','M12 7v1','M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],collection:['M4 3h16v18H4Z','m8 12 3 3 5-6']}[name] || []).map((d:string)=>h('path',{key:d,d})));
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
  function loadCollection(op: 'dashboard' | 'browse' | 'facets', args: any, loaded: (data:any)=>void, failed: (message:string)=>void) {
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
  function CompletionBar({c}:any) {
    const [tip,setTip]=useState(null as any);
    const total=c.total??c.n, ignored=Math.max(0,total-c.n),unreviewed=Math.max(0,c.n-c.k-c.m);
    const position=(e:any,label:string)=>setTip({label,x:Math.max(8,Math.min(e.clientX+12,window.innerWidth-170)),y:Math.max(8,Math.min(e.clientY+16,window.innerHeight-42))});
    return h(React.Fragment,null,h('div',{className:'sc-completion-bar',role:'group','aria-label':'Catalog breakdown',onMouseLeave:()=>setTip(null)},...[[c.k,'available'],[c.m,'wishlisted'],[unreviewed,'unreviewed'],[ignored,'ignored']].map(([amount,status]:any)=>amount>0&&h('span',{key:status,className:`sc-segment sc-segment-${status}`,style:{width:`${amount/(total||1)*100}%`},'aria-label':`${amount} ${status}`,tabIndex:0,
      onMouseEnter:(e:any)=>position(e,`${amount} ${status}`),onMouseMove:(e:any)=>position(e,`${amount} ${status}`),onFocus:(e:any)=>{const r=e.currentTarget.getBoundingClientRect();position({clientX:r.left,clientY:r.bottom},`${amount} ${status}`);},onBlur:()=>setTip(null)}))),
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
  function NameDialog({title,initialName,close,submit,busy,folders,initialFolder}:any) {
    const [name,setName]=useState(initialName), [folder,setFolder]=useState(initialFolder||'');
    return h(Modal,{title,close},h('form',{onSubmit:(e:any)=>{e.preventDefault();if(name.trim()&&!busy)submit(name.trim(),folder);}},
      h('label',{htmlFor:'sc-view-name'},'Name'),h('input',{id:'sc-view-name',className:'form-control',autoFocus:true,maxLength:120,value:name,onChange:(e:any)=>setName(e.target.value)}),
      folders&&h('label',{className:'sc-save-folder'},'Folder',h('select',{className:'form-control',value:folder,onChange:(e:any)=>setFolder(e.target.value)},
        h('option',{value:''},'Saved views (top level)'),...folderChoices(folders).map(([id,path])=>h('option',{key:id,value:id},path)))),
      h('div',{className:'sc-toolbar sc-name-actions'},button('Cancel',close,{disabled:busy}),h('button',{type:'submit',className:'btn btn-primary',disabled:busy||!name.trim()},'Save'))));
  }
  function EditableTitle({name,save,busy}:any) {
    const [draft,setDraft]=useState(name);const cancelled=useRef(false);
    useEffect(()=>setDraft(name),[name]);
    return h('textarea',{rows:1,ref:(node:any)=>{if(node){node.style.height='auto';node.style.height=node.scrollHeight+'px';}},className:'sc-editable-title','aria-label':'Saved view name',title:'Click to rename saved view',value:draft,maxLength:120,disabled:busy,
      onChange:(e:any)=>{setDraft(e.target.value);save(e.target.value);},onFocus:()=>{cancelled.current=false;},
      onBlur:(e:any)=>{const next=e.target.value.trim();if(cancelled.current||!next){setDraft(name);return;}if(next!==name)save(next);},
      onKeyDown:(e:any)=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}if(e.key==='Escape'){cancelled.current=true;setDraft(name);e.currentTarget.blur();}}});
  }
  function ActionsMenu({items,id='sc-view-actions'}:any) {
    const D=api.libraries.Bootstrap.Dropdown;
    return h(D,{className:'sc-actions-menu'},h(D.Toggle,{id,variant:'secondary','aria-label':'View actions',title:'View actions'},'⋯'),
      h(D.Menu,{alignRight:true},...items.map((item:any)=>h(D.Item,{key:item.label,onClick:item.run,disabled:item.disabled,className:item.danger?'text-danger':undefined},item.label))));
  }
  const filterSignature=(filters:any)=>{const f={...emptyFilters(),...filters};return JSON.stringify([...[f.performer,f.studio,f.tag].map(ids=>[...(ids||[])].sort()),f.performer_mode,f.tag_mode,f.studio_descendants,f.search,[...selectedStatuses(filters)].sort()]);};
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
    return h(Modal, {title:scene.title,subtitle:[m.studio?.name,scene.date].filter(Boolean).join(' · '),close,iconClose:true,className:'sc-scene-details'},
      thumb&&h('img',{className:'sc-detail-image',src:thumb,loading:'lazy',referrerPolicy:'no-referrer',alt:''}),
      h('div',{className:'sc-detail-summary'},h('div',{className:'sc-detail-performers'},...(m.performers||[]).map((p:any)=>h('span',{key:p.performer.id},h(GenderIcon,{gender:p.performer.gender}),p.performer.name))),
        h('div',{className:'sc-detail-facts'},m.code&&h('span',null,'Studio code: ',h('strong',null,m.code)),sceneDuration(m.duration)&&h('span',null,'Duration: ',h('strong',null,sceneDuration(m.duration))))),
      h('div',{className:'sc-detail-body'},h('h4',null,'Description:'),h('p',{className:'sc-detail-description'},m.details||'No description.'),
        !!m.tags?.length&&h('section',{className:'sc-detail-tags'},h('h5',null,'Tags:'),h('div',null,...m.tags.map((t:any)=>h('span',{key:t.id,className:'sc-tag-pill'},t.name)))),
        h('div',{className:'sc-toolbar sc-detail-links'},...(scene.local_ids||[]).map((id:string)=>h('a',{className:'btn btn-primary',key:id,href:`/scenes/${id}`},'Open local scene')),
          remote&&h('a',{href:remote,target:'_blank',rel:'noopener noreferrer',className:'btn btn-primary'},`Open in ${source.name||'StashBox'}`),
          ...(m.urls||[]).filter((u:any)=>safeUrl(u.url)).map((u:any)=>h('a',{key:u.url,href:u.url,target:'_blank',rel:'noopener noreferrer',className:'btn btn-secondary'},new URL(u.url).hostname)))));
  }
  function Jobs({jobs:initialJobs,act,trackers}:any) {
    const [jobs,setJobs]=useState(initialJobs);
    useEffect(()=>{setJobs(initialJobs);},[initialJobs]);
    const polling=jobs.some((job:any)=>['queued','running'].includes(job.status));
    useEffect(()=>{if(!polling)return;let alive=true,inFlight=false;const timer=setInterval(async()=>{
      if(inFlight||document.visibilityState!=='visible')return;
      inFlight=true;
      try{const next=await rpc('jobs');if(alive)setJobs((previous:any)=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);}catch{}finally{inFlight=false;}
    },2000);return()=>{alive=false;clearInterval(timer);};},[polling]);

    const active=jobs.filter((j:any)=>!['done','cancelled'].includes(j.status));
    const recent=jobs.filter((j:any)=>['done','cancelled'].includes(j.status)).slice(0,5);
    const duration=(seconds:number)=>seconds<60?'under a minute':seconds<3600?`${Math.ceil(seconds/60)} min`:`${Math.floor(seconds/3600)}h ${Math.ceil(seconds%3600/60)}m`;
    const row=(job:any)=>h('div',{className:'sc-job',key:job.id},
      h('strong',null,trackers.find((t:any)=>t.id===job.tracker)?.name || 'Library'),
      h('small',null,({full:'Refresh catalog',new:'Check for new scenes',sync:'Sync library',thumbnails:'Thumbnails',rankings:'Refresh rankings'}[job.kind]||job.kind),` · ${job.status}`),
      h('span',null,`${job.processed}${job.total?'/'+job.total:''}`),
      ['running','queued'].includes(job.status)&&h(React.Fragment,null,h('progress',{max:job.total||1,value:job.total?job.processed:undefined}),h('small',{className:'sc-job-activity',role:'status'},job.activity||'Starting…'),h('small',null,job.eta_seconds!=null?`About ${duration(job.eta_seconds)} remaining${job.kind==='new'?' (may finish earlier)':''}`:'Estimating remaining time…')),
      job.error&&h('p',{className:'sc-error'},job.error),
      !['done','cancelled'].includes(job.status)&&h('div',{className:'sc-toolbar'},['queued','running'].includes(job.status)&&button('Pause',()=>act(()=>rpc('control_job',{id:job.id,action:'pause'}))),
      button(['queued','running'].includes(job.status)?'Recover':'Resume',()=>act(()=>rpc('control_job',{id:job.id,action:'resume'}))),button('Cancel',()=>act(()=>rpc('control_job',{id:job.id,action:'cancel'})))));
    return h('section',{className:'sc-jobs'},h('h3',null,'Background jobs'),...active.map(row),!active.length&&h('small',{className:'text-muted'},'No active jobs'),recent.length>0&&h('details',null,h('summary',null,'Recent jobs'),...recent.map(row)));
  }
  const collectionGroups:LibraryGroup[]=[
    {id:'saved',label:'Saved views',glyph:'scene'},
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
      if(t?.local_id)subjects.push({id:String(t.local_id),kind:t.kind,name:t.name});
      const endpoint=endpoints.get(t?.source);
      const search=[t?.name,item.filters?.search];
      for(const kind of ['performer','studio','tag'] as const) {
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
        detail:count(c)+(t?.complete?'':' · partial'),complete:!!t?.complete&&c?.n>0&&c.k===c.n,partial:c?.k>0});
    }
    for(const t of state.trackers)add(t,t,false);
    for(const v of state.views)add(v,trackers.get(v.tracker),true);
    return entries;
  }
  function collectionPath(nav:any) {
    const path=readLibraryPath(window.location?.search||'');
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
    const [filters, setFilters] = useState(emptyFilters()), [facetData, setFacetData] = useState(null as any), [excludedGenders, setExcludedGenders] = useState([] as string[]);
    const currentFacets = facetData?.tracker === trackerId ? facetData : null;
    const facets = currentFacets?.rows || [];
    const [pageSize,setPageSize] = useState(preferredPageSize), [facetSearch,setFacetSearch] = useState({} as any), [genders,setGenders] = useState(['FEMALE','MALE','TRANSGENDER_MALE','TRANSGENDER_FEMALE','INTERSEX','NON_BINARY','UNKNOWN']);
    const [page, setPage] = useState(1), [sort, setSort] = useState('date'), [result, setResult] = useState({scenes: [], total: 0, counters: {k:0,m:0,n:0}});
    const [selected, setSelected] = useState([]), [locals, setLocals] = useState({});
    const native=useNativeCard('SceneCard');
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
    const [add, setAdd] = useState(false), [details, setDetails] = useState(null), [settings, setSettings] = useState(false), [revision, setRevision] = useState(0);
    const [path,setPath] = useState({} as LibraryPath), [optimistic,setOptimistic] = useState({} as any);
    const reviewQueue=useRef(Promise.resolve()), pendingReviews=useRef(0), reviewSequence=useRef(0), reviewVersions=useRef({} as any), reviewTimer=useRef(null);
    const pageCache=useRef(new Map()), facetCache=useRef(new Map()), nativeCache=useRef(new Map());
    const [loadingScenes,setLoadingScenes]=useState(false), [sceneError,setSceneError]=useState('');
    const [loadAttempt,setLoadAttempt]=useState(0), [sceneAttempt,setSceneAttempt]=useState(0), [facetAttempt,setFacetAttempt]=useState(0);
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
    const [draftName,setDraftName]=useState(null as string|null);
    const dirty=!!activeView && (filterSignature(filters)!==filterSignature(activeView.filters)||(draftName!==null&&draftName!==activeView.name));
    const RouterPrompt=api.libraries?.ReactRouterDOM?.Prompt;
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
        if(dirty&&!window.confirm('Discard unsaved changes to this view?')){
          window.history.pushState(window.history.state,'',lastNavigationUrl.current);return;
        }
        const nav=restoreNavigation(window.location.href,state,preferredPageSize());
        if(nav.tracker!==trackerId||nav.view?.id!==(viewId||undefined)||dirty){
          setFilters(nav.view?.filters||emptyFilters());setDraftName(null);setSelected([]);setExcludedGenders([]);setFacetSearch({});
        }
        setPath(collectionPath(nav));
        if(nav.tracker==='@wishlist'&&['popularity','trending'].includes(sort))setSort('date');setTrackerId(nav.tracker);setViewId(nav.view?.id||'');setPage(nav.page);setPageSize(nav.pageSize);
        historyInitialized.current=false;
        lastNavigationUrl.current=window.location.pathname+window.location.search+window.location.hash;
      };
      window.addEventListener('popstate',navigate);return()=>window.removeEventListener('popstate',navigate);
    },[state,trackerId,viewId,dirty]);
    useEffect(()=>{pageCache.current.clear();facetCache.current.clear();},[revision,reviewRevision]);
    useEffect(()=>{nativeCache.current.clear();},[revision]);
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
        setLocals(known);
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
    // Building filter counts scans the whole tracker. It must not hold up the scene page.
    useEffect(() => {
      if (!state || !trackerId || wishlist) return;
      const cached = facetCache.current.get(trackerId);
      if (cached) {
        setFacetData({tracker:trackerId, rows:cached});
        return;
      }
      return loadCollection('facets', {tracker:trackerId}, rows => {
        facetCache.current.set(trackerId, rows);
        setFacetData({tracker:trackerId, rows});
      }, error => setFacetData({tracker:trackerId, error}));
    }, [!!state,trackerId,revision,reviewRevision,facetAttempt]);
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
      try {await fn(); await refresh(); setRevision((n: number) => n+1); setSelected([]);} catch(e: any) {setError(e.message);} finally {setBusy(false);}
    }
    function selectTracker(id:string,view?:any,force=false,destination?:LibraryPath) {
      if(dirty&&!force){setLeaveTarget({id,view,destination});return;}
      if(id==='@wishlist'&&['popularity','trending'].includes(sort))setSort('date');
      setPath(destination??{...path,tab:id&&!view&&id!=='@wishlist'?'trackers':''});
      setDraftName(null);setTrackerId(id);setViewId(view?.id||'');setFilters(view?.filters||emptyFilters());
      setPage(1);setSelected([]);setExcludedGenders([]);setFacetSearch({});
    }
    const router=api.libraries?.ReactRouterDOM?.useHistory?.();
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
      pageCache.current.clear();facetCache.current.clear();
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
    const suggestedName = () => {
      const names = (kind:string) => ((filters as any)[kind] || []).map((id:string)=>facets.find((f:any)=>f.kind===kind&&f.id===id)?.name).filter(Boolean).join(', ');
      const qualifier=(kind:string)=>((filters as any)[kind]||[]).length>1 && (kind==='studio'||(filters as any)[kind+'_mode']==='any')?'any of ':'';
      return `All ${tracker?.name || ''} scenes${names('performer')?' with '+qualifier('performer')+names('performer'):''}${names('studio')?' from '+qualifier('studio')+names('studio'):''}${names('tag')?' tagged '+qualifier('tag')+names('tag'):''}${filters.search?' matching “'+filters.search+'”':''}`;
    };
    async function saveView(name=draftName??activeView?.name,asNew=false,folder=activeView?activeView.folder||'':browser.here('saved')) {
      if(!name)return false;
      setBusy(true);setError('');
      try{
        const saved=await rpc('save_view',{...(!asNew&&activeView?{id:activeView.id}:{}),tracker:trackerId,filters,name,...(asNew?{folder}:{})});
        await refresh();
        if(asNew)setPath({saved:folder});
        setDraftName(null);setViewId(saved.id);setNaming(null);setToast(asNew?'Saved new view!':'Saved view!');return true;
      }catch(e:any){setError(e.message);return false;}finally{setBusy(false);}
    }
    async function rename(name:string) {
      if(activeView){setDraftName(name);setNaming(null);return;}
      setBusy(true);setError('');
      try{await rpc('rename_tracker',{id:trackerId,name});await refresh();setNaming(null);setToast('Renamed tracker!');}
      catch(e:any){setError(e.message);}finally{setBusy(false);}
    }

    const studios=useMemo(()=>studioTree(facets.filter((f:any)=>f.kind==='studio')),[facets]);
    const facetGroups=useMemo(()=>{
      // Expand legacy descendant filters for display, then store explicit studio IDs on edit.
      const ids=filters.studio||[];
      const selectedStudios=new Set<string>(filters.studio_descendants===false?ids:ids.flatMap(studios.branch));
      return ['performer', 'studio', 'tag'].map(kind => {
        const search=facetSearch[kind];
        const props={key:kind,kind,plural:kind==='performer'?'scene pairings':kind+'s',count:kind==='studio'?selectedStudios.size:((filters as any)[kind]?.length||0),
          search,onSearch:(value?:string)=>setFacetSearch(value===undefined?{}:{[kind]:value})};
        if(search===undefined)return h(FacetDropdown,props);
        const genderOptions=kind==='performer'?Array.from(new Set([...genders,...facets.filter((f:any)=>f.kind==='performer').map((f:any)=>f.gender||'UNKNOWN')])).filter(Boolean):[];
        let rows = kind === 'studio' ? studios.rows : facets.filter((f: any) => f.kind === kind && !(kind === 'performer' && tracker?.kind === 'performer' && f.id === tracker.remote_id));
        if(kind === 'performer') rows = rows.filter((f:any)=>!excludedGenders.includes(f.gender||'UNKNOWN'));
        const query=search.toLocaleLowerCase();
        if(query)rows=rows.filter((f:any)=>f.name.toLocaleLowerCase().includes(query));
        const ids = (filters as any)[kind] || [];
        const options = facetOptions(rows, kind, (row:any) => kind === 'studio'
          ? studios.checkbox(row.id,selectedStudios,studio=>changeFilter({studio,studio_descendants:false}))
          : facetCheckbox(ids.includes(row.id), () => changeFilter({
              [kind]:ids.includes(row.id)?ids.filter((id:string)=>id!==row.id):[...ids,row.id],
            })), (row:any) => h('small',{className:countClass(row)},count(row)));
        return h(FacetDropdown,props,facetMenu({
          kind, options, mode:(filters as any)[kind+'_mode'],
          changeMode:(value:string)=>changeFilter({[kind+'_mode']:value}),
          genders:genderOptions, excluded:excludedGenders, setExcluded:setExcludedGenders,
          genderLabel:'Scene pairing genders', genderNoun:'pairings',
        }));
      });
    },[facets,studios,filters,facetSearch,excludedGenders,genders,tracker?.kind,tracker?.remote_id]);
    const entries=useMemo(()=>completionEntries(state,trackerId,viewId),[state,trackerId,viewId]);
    const atHome=!tracker&&!wishlist;
    const browser=useLibraryBrowser({
      title:'Completionist',home:atHome,ready:!!state,locked:busy,
      entries,groups:collectionGroups,path,switchTab:tab=>setPath({...path,tab}),
      navigate(next,replace){
        if(replace)historyInitialized.current=false;
        if(atHome||replace)setPath(next);
        else selectTracker('',undefined,false,next);
      },
      open(item){
        const view=item.group==='saved'&&state.views.find((v:any)=>v.id===item.id);
        if(view)selectTracker(view.tracker,view,false,{saved:view.folder||''});
        else selectTracker(item.id);
      },
      async change(action,args){
        if(action==='rename'&&!entries.find(x=>x.id===args.id)?.directory){
          if(activeView?.id===args.id&&dirty)return rename(args.name);
          await rpc('rename_view',{id:args.id,name:args.name});
          if(activeView?.id===args.id)setDraftName(null);
          setState((s:any)=>({...s,views:s.views.map((v:any)=>v.id===args.id?{...v,name:args.name}:v)}));
          return;
        }
        const op=({move:'move_items',create:'create_folder',rename:'rename_folder',remove:'delete_folder'} as any)[action];
        const data=await rpc(op,args);
        setState((s:any)=>({...s,folders:data.folders,views:s.views.map((v:any)=>({...v,folder:data.locations[v.id]||null}))}));
      }
    });
    if (!state) return h('div',{className:'sc-app'},
      librarySidebar(browser,null),
      h('main',{className:'sc-main'},error
        ? h('div',{className:'alert alert-danger',role:'alert'},'Could not load Completionist. '+error,
            button('Retry',()=>{setError('');setLoadAttempt((n:number)=>n+1);}))
        : h('p',{role:'status'},'Loading collection…')));
    const folders=state.folders||[];

    const actions=[
      ...(activeView?[{label:'Move…',run:()=>browser.promptFor('move','saved',browser.index.byId.get(activeView.id)),disabled:busy}]:[]),
      {label:activeView?'Save as…':'Save view…',run:()=>setNaming({mode:'save',name:suggestedName()}),disabled:busy},
      {label:'Rename…',run:()=>setNaming({mode:'rename',name:draftName??activeView?.name??tracker?.name}),disabled:busy},
      {label:'Check for new scenes',run:()=>startJob('new'),disabled:busy||!tracker?.complete||state.quiesced},
      {label:'Refresh rankings',run:()=>startJob('rankings'),disabled:busy||!tracker?.complete||state.quiesced},
      {label:'Refresh catalog',run:()=>startJob('full'),disabled:busy||state.quiesced},
      {label:'Cache thumbnails for offline use',run:()=>startJob('thumbnails'),disabled:busy||state.quiesced},
      {label:activeView?'Delete saved view…':'Remove tracker…',danger:true,disabled:busy,run:()=>{if(confirm(activeView?'Delete this saved view?':'Remove this tracker and its saved views? Cached metadata and review choices are retained.'))act(async()=>{await rpc(activeView?'delete_view':'remove_tracker',{id:activeView?.id||trackerId,confirmed:true});selectTracker('',undefined,true);});}}
    ];
    const statuses=selectedStatuses(filters);
    const pager={page,pageSize,total:result.total,changePage:setPage,changeSize:(n:number)=>{setPageSize(n);setPage(1);}};
    return h('div',{className:atHome?'sc-app sc-library':'sc-app'},
      librarySidebar(browser,h('div',{className:'lb-footer'},
        h('div',{className:'sc-sidebar-tools'},
          button('+ Add Tracker',()=>setAdd(true),{className:'btn btn-primary',disabled:busy||state.quiesced}),
          button('♡ Wishlisted',()=>selectTracker('@wishlist'),{className:'btn btn-secondary'+(wishlist?' active':'')}),
          button('Reload results',()=>act(async()=>{}),{disabled:busy}),
          button('Sync Library',()=>startJob('sync'),{disabled:busy||state.quiesced}),
          button('Storage & settings',()=>setSettings(true))),
        state.counts_pending && (countError
          ? h('div',{role:'alert'},'Could not load counts. '+countError,' ',button('Retry',()=>setCountAttempt((n:number)=>n+1)))
          : h('small',{className:'text-muted',role:'status'},'Loading counts…')),
        h(Jobs,{jobs:state.jobs,act,trackers:state.trackers}))),
      h('main',{className:'sc-main'},
        !atHome&&h('header',{className:'sc-header'},browser.expand,browser.hidden&&lbButton('Library home',()=>browser.navigate({}),'home'),
          h('div',{className:'sc-heading'},activeView?.folder&&libraryBread(browser,collectionGroups[0],activeView.folder),activeView?h('h1',null,h(EditableTitle,{key:activeView.id,name:draftName??activeView.name,save:rename,busy})):h('h1',null,wishlist?'Wishlisted':tracker?.name||'Completionist'),
          h('small',{className:'text-muted'},'Library synced ',date(state.library_synced)),tracker&&h('small',null,tracker.complete ? `Catalog refreshed ${date(tracker.refreshed)}` : 'Incomplete catalog — counters cover only scenes fetched so far.', ' from ', state.sources.find((s:any)=>s.id===tracker.source)?.name || 'Source unavailable'),tracker&&h('small',{className:'text-muted'},tracker.rankings_updated?`Rankings refreshed ${date(tracker.rankings_updated)} · unranked scenes appear last`:'No cached rankings yet. Choose Refresh rankings from the menu.')),tracker&&h('div',{className:'sc-header-actions'},h('small',{className:'sc-unsaved',style:{visibility:dirty?'visible':'hidden'},'aria-hidden':!dirty},'Unsaved changes'),button('Save',()=>activeView?saveView():setNaming({mode:'save',name:suggestedName()}),{className:'btn btn-primary',disabled:busy||(!!activeView&&!dirty)}),h(ActionsMenu,{items:actions}))),
        error && h('div',{className:'alert alert-danger',role:'alert'},error,button('Dismiss',()=>setError(''))),notice && h('div',{className:'alert alert-info',role:'status'},notice,button('Dismiss',()=>setNotice(''))),
        state.quiesced && h('p',{className:'alert alert-warning'},'Prepared for removal. All background work is disabled. Reset to use Completionist again.'),
        atHome&&h(LibraryPane,{browser,empty:!state.trackers.length&&h('div',{className:'sc-empty card'},
          h('h2',null,'Start with someone worth collecting.'),h('p',null,'Track a performer or studio from your library. Their catalog stays here for offline browsing, with no changes to your Stash library.'),
          button('+ Add your first tracker',()=>setAdd(true),{className:'btn btn-primary',disabled:state.quiesced}))}),
        (tracker || wishlist) && h(React.Fragment,null,
          wishlist && h('p',{className:'text-muted'},'Missing scenes you have wishlisted across all sources. Includes retained items from removed trackers.'),
          tracker && h('section',{className:'sc-progress card'},h('div',null,h('strong',{className:'sc-count'},count(result.counters))),
            h(CompletionBar,{c:result.counters}),
            null),
          h('section',{className:'sc-filters'},h('div',{className:'sc-toolbar sc-scene-toolbar'},!wishlist&&h('div',{className:'sc-facet-grid'},
            !currentFacets ? h('span',{role:'status'},'Loading filters…') :
            currentFacets.error ? h('span',{role:'alert'},'Could not load filters. '+currentFacets.error,' ',
              button('Retry',()=>{setFacetData(null);setFacetAttempt((n:number)=>n+1);})) : facetGroups),
            h('div',{className:'sc-sort-control'},h('select',{className:'form-control','aria-label':'Sort scenes by',value:sort,onChange:(e:any)=>{setSort(e.target.value);setPage(1);setSelected([]);}},...Object.entries({date:'Release date',title:'Title',created:'Created at',updated:'Updated at',duration:'Duration',...(!wishlist?{popularity:'Popularity',trending:'Trending'}:{})}).map(([value,label])=>h('option',{key:value,value},label))),
              button(h('svg',{viewBox:'0 0 24 24',width:22,height:22,fill:'none',stroke:'currentColor',strokeWidth:2,'aria-hidden':true},h('path',{d:direction==='desc'?'M5 3v18m-3-3 3 3 3-3M12 5h10M12 10h7M12 15h4':'M5 21V3M2 6l3-3 3 3M12 5h4M12 10h7M12 15h10'})),()=>{setDirection(direction==='desc'?'asc':'desc');setPage(1);setSelected([]);},{className:'btn btn-secondary sc-sort-direction',title:`${direction==='desc'?'Descending':'Ascending'} — click to reverse`,'aria-label':`Sort ${direction==='desc'?'descending':'ascending'}; reverse direction` }))),
            null),
          h('div',{className:'sc-list-controls'},selected.length===0&&!wishlist && h('div',{className:'sc-status-toggles',role:'group','aria-label':'Scene statuses'},...statusChoices.map(status=>button(icon(({available:'check',wishlisted:'heart',ignored:'ban',unreviewed:'circle'} as any)[status]),()=>{const current=statuses;changeFilter({statuses:current.includes(status)?current.filter(s=>s!==status):[...current,status],status:'',hide_ignored:false});},{key:status,title:status[0].toUpperCase()+status.slice(1),'aria-label':`Show ${status}`,'aria-pressed':statuses.includes(status),className:`btn sc-status-toggle sc-status-${status} ${statuses.includes(status)?'is-active':''}`}))),selected.length>0&&h('div',{className:'sc-toolbar sc-bulk'},h('div',{className:'sc-selection-count'},button('×',()=>setSelected([]),{title:'Deselect all','aria-label':'Deselect all'}),h('span',null,selected.length),button(icon('collection'),()=>setSelected([...new Set([...selected,...result.scenes.filter((s:any)=>!s.available).map(sceneKey)])]),{title:'Select all missing scenes on this page','aria-label':'Select page'})),
            ...['wishlisted','ignored','unreviewed'].map(p=>button(icon(({wishlisted:'heart',ignored:'ban',unreviewed:'circle'} as any)[p]),()=>review(p,selected),{key:p,title:({wishlisted:'Wishlist selected',ignored:'Ignore selected',unreviewed:'Clear selected reviews'} as any)[p],'aria-label':({wishlisted:'Wishlist selected',ignored:'Ignore selected',unreviewed:'Clear selected reviews'} as any)[p],className:'sc-icon-button',disabled:busy}))),h(Pagination,{...pager})),
          grid,
          loadingScenes&&h('p',{className:'sc-empty',role:'status'},'Loading scenes…'),
          sceneError&&h('div',{className:'alert alert-danger',role:'alert'},'Could not load scenes. '+sceneError,
            button('Retry',()=>{setLoadingScenes(true);setSceneAttempt((n:number)=>n+1);})),
          !loadingScenes&&!sceneError&&!result.scenes.length&&h('p',{className:'sc-empty'},wishlist?'No wishlisted scenes match.':'No cached scenes match this view.'),
          h(Pagination,{compact:true,...pager}))),
      RouterPrompt&&h(RouterPrompt,{when:dirty,message:'This saved view has unsaved changes. Leave and discard them?'}),
      toast&&h('div',{className:'sc-toast',role:'status'},toast),
      libraryDialogs(browser),
      naming&&h(NameDialog,{title:naming.mode==='rename'?'Rename '+(activeView?'saved view':'tracker'):'Save view as',
        initialName:naming.name,close:()=>setNaming(null),busy,folders:naming.mode==='save'?folders:undefined,
        initialFolder:activeView?activeView.folder:browser.here('saved'),
        submit:(name:string,folder:string)=>naming.mode==='rename'?rename(name):saveView(name,true,folder)}),
      leaveTarget&&h(Modal,{title:'Unsaved changes',close:()=>setLeaveTarget(null)},h('p',null,'Save your changes to this view before leaving?'),h('div',{className:'sc-toolbar'},button('Keep editing',()=>setLeaveTarget(null),{disabled:busy}),button('Discard changes',()=>{const target=leaveTarget;setLeaveTarget(null);selectTracker(target.id,target.view,true,target.destination);},{disabled:busy}),button('Save and leave',async()=>{if(await saveView()){const target=leaveTarget;setLeaveTarget(null);selectTracker(target.id,target.view,true,target.destination);}},{disabled:busy,className:'btn btn-primary'}))),
      add&&h(AddTracker,{close:()=>setAdd(false),added:(id:string)=>selectTracker(id),act}),details&&h(Details,{scene:details,source:state.sources.find((s:any)=>s.id===details.source),close:()=>setDetails(null)}),
      settings&&h(Modal,{title:'Storage & settings',close:()=>setSettings(false)},
        h('p',null,'All persistent data lives inside stash-completionist/data/. Existing cached thumbnails are served by Stash; other images load directly from their remote host. Offline caching is optional per tracker. Library media and records are never modified.'),
        h('label',null,'Minimum remote request interval (seconds)',h('input',{type:'number',min:1,max:60,defaultValue:state.request_interval||1,className:'form-control',onBlur:(e:any)=>act(()=>rpc('settings',{request_interval:Number(e.target.value)}))})),
        h('p',{className:'text-muted'},'Conservative pacing, not a published StashDB allowance. Long server backoffs pause a job so other Stash tasks can run.'),!state.counts_pending&&h('p',null,`${state.image_errors||0} thumbnail errors. Use “Cache thumbnails for offline use” on a tracker to retry.`),
        h('div',{className:'sc-storage-actions'},button('Clear thumbnail cache',()=>{if(confirm('Delete cached thumbnails? Metadata and choices remain. Cards will use remote images instead; offline caching will stay off until explicitly requested.'))act(()=>rpc('clear_thumbnails',{confirmed:true}));}),
          button('Clean unreferenced data',()=>act(async()=>{const p=await rpc('cleanup_preview');if(confirm(`Permanently delete ${p.scenes} unreferenced scenes, their review choices, and ${p.thumbnails} thumbnails?`))await rpc('cleanup',{confirmed:true});})),
          button('Prepare for removal',()=>{if(confirm('Cancel all Completionist work and disable new work? Then remove the plugin directory and reload plugins.'))act(()=>rpc('quiesce',{confirmed:true}));}),
          button('Reset Completionist',()=>{if(confirm('Permanently erase all Completionist metadata, thumbnails, trackers, views, and review choices? Your Stash library is unaffected.'))act(async()=>{await rpc('reset',{confirmed:true});selectTracker('',undefined,true);setSettings(false);});},{className:'btn btn-danger'}))));
  }
  register('Completionist', 'faListCheck', 'faTasks');
