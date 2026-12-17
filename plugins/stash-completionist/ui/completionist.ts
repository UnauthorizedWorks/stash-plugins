/* Stash supplies React and its component runtime. Build with Node 24+. */
(() => {
  const api = (window as any).PluginApi;
  if (!api?.React || !api?.register) return;
  const R = api.React, h = R.createElement;
  const {useState, useEffect, useRef} = R;
  const PATH = '/plugins/stash-completionist';
  type Filters = {statuses?: string[];performer?: string[]; studio?: string[]; tag?: string[]; performer_mode?: string; tag_mode?: string; studio_descendants?: boolean; search?: string; status?: string; hide_ignored?: boolean};
  type Count = {k: number; m: number; n: number};
  const emptyFilters = (): Filters => ({performer: [], studio: [], tag: [], performer_mode: 'any', tag_mode: 'any', studio_descendants: true, search: '', status: '', hide_ignored:true});
  const statusChoices=['available','wishlisted','ignored','unreviewed'];
  const selectedStatuses=(f:Filters):string[]=>f.statuses ?? statusChoices.filter(status=>(!f.status || (f.status==='missing'?status!=='available':status===f.status))&&(!f.hide_ignored||status!=='ignored'));
  const count = (c: Count) => c ? `${c.k}${c.m ? '+'+c.m : ''}/${c.n}` : '…';
  const countClass = (c:Count) => c?.n>0 && c.k===c.n ? 'sc-count-complete' : c?.k>0 ? 'sc-count-partial' : '';
  const genderLabel = (value: string) => ({NON_BINARY:'Non-binary',TRANSGENDER_MALE:'Transgender male',TRANSGENDER_FEMALE:'Transgender female'}[value] || value.toLowerCase().replace(/_/g,' ').replace(/^./,c=>c.toUpperCase()));
  // Same Font Awesome mapping and gender-icon styling as Stash's GenderIcon.tsx.
  function GenderIcon({gender}:any) {
    const icons=api.libraries.FontAwesomeSolid;
    const name=gender==='UNKNOWN'?'faQuestion':gender==='MALE'?'faMars':gender==='FEMALE'?'faVenus':gender==='NON_BINARY'?'faNonBinary':'faTransgenderAlt';
    if(!gender || !icons?.[name])return null;
    return h('span',{className:'sc-gender-icon',title:genderLabel(gender)},h(api.libraries.ReactFontAwesome.FontAwesomeIcon,{icon:icons[name],className:'gender-icon','data-gender':gender,'aria-label':genderLabel(gender)}));
  }
  const icon = (name: string) => h('svg', {viewBox:'0 0 24 24',width:18,height:18,fill:'none',stroke:'currentColor',strokeWidth:2,'aria-hidden':true}, ...({close:['M6 6l12 12','M18 6 6 18'],circle:['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],heart:['M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z'],ban:['M5 5l14 14','M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],check:['m5 12 4 4L19 6'],info:['M12 11v6','M12 7v1','M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],collection:['M4 3h16v18H4Z','m8 12 3 3 5-6']}[name] || []).map((d:string)=>h('path',{key:d,d})));
  const iconButton = (name:string,label:string,click:()=>void,active=false) => button(icon(name),click,{title:label,'aria-label':label,'aria-pressed':name==='info'?undefined:active,className:`sc-icon-button ${active?'is-active sc-'+name:''}`});
  const date = (t:number) => {if(!t)return 'Never';const seconds=Math.max(0,Math.floor(Date.now()/1000-t));if(seconds<60)return 'just now';for(const [unit,size] of [['year',31536000],['month',2592000],['day',86400],['hour',3600],['minute',60]] as const){if(seconds>=size){const n=Math.floor(seconds/size);return `${n} ${unit}${n===1?'':'s'} ago`;}}return 'just now';};
  const safeUrl = (url: string) => {try {return ['http:', 'https:'].includes(new URL(url).protocol) ? url : undefined;} catch {return undefined;}};
  const thumbnailUrl = (scene:any) => scene.thumbnail ? `/plugin/stash-completionist/assets/thumbnails/${scene.thumbnail}` : safeUrl(scene.image_url);
  async function gql(query: string, variables: any = {}, signal?: AbortSignal) {
    const response = await fetch('/graphql', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({query, variables}), signal});
    if (!response.ok) throw Object.assign(new Error(`Stash request failed (${response.status})`), {status:response.status});
    const result = await response.json();
    if (result.errors?.length) throw new Error(result.errors.map((e: any) => e.message).join('; '));
    return result.data;
  }
  async function rpc(op: string, args: any = {}, signal?: AbortSignal) {
    let result = (await gql('mutation($args:Map!){runPluginOperation(plugin_id:"stash-completionist",args:$args)}', {args: {op, ...args}}, signal))?.runPluginOperation;
    if (typeof result === 'string') result = JSON.parse(result);
    if (result?.error) throw new Error(result.error);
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
  const button = (text: any, click: () => void, props: any = {}) => h('button', {type: 'button', className: 'btn btn-secondary btn-sm', onClick: click, ...props}, text);
  function Switch({id,label,checked,onChange}:any) {
    return h(api.libraries.Bootstrap.Form.Check,{id,type:'switch',label,checked,onChange:(e:any)=>onChange(e.target.checked)});
  }
  function MatchSwitch({kind,value,onChange}:any) {
    return h('div',{className:'sc-match-switch'},h('span',null,'Any'),
      h('button',{type:'button',role:'switch','aria-label':`${kind} match mode`,'aria-checked':value==='all',title:'Match any or all selected',className:'sc-match-track',onClick:()=>onChange(value==='all'?'any':'all')},h('span',{className:'sc-match-thumb'})),h('span',null,'All'));
  }
  function CompletionBar({c}:any) {
    const [tip,setTip]=useState(null as any);
    const total=c.total??c.n, ignored=Math.max(0,total-c.n),unreviewed=Math.max(0,c.n-c.k-c.m);
    const position=(e:any,label:string)=>setTip({label,x:Math.max(8,Math.min(e.clientX+12,window.innerWidth-170)),y:Math.max(8,Math.min(e.clientY+16,window.innerHeight-42))});
    return h(R.Fragment,null,h('div',{className:'sc-completion-bar',role:'group','aria-label':'Catalog breakdown',onMouseLeave:()=>setTip(null)},...[[c.k,'available'],[c.m,'wishlisted'],[unreviewed,'unreviewed'],[ignored,'ignored']].map(([amount,status]:any)=>amount>0&&h('span',{key:status,className:`sc-segment sc-segment-${status}`,style:{width:`${amount/(total||1)*100}%`},'aria-label':`${amount} ${status}`,tabIndex:0,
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
  function PageSize({pageSize,changeSize}:any) {return h('div',{className:'sc-page-settings'},h('select',{className:'form-control sc-page-size','aria-label':'Scenes per page',value:[20,40,60,120,250,500,1000].includes(pageSize)?pageSize:'custom',onChange:(e:any)=>{if(e.target.value==='custom'){const n=prompt('Scenes per page (1–1000)',String(pageSize));if(n!==null&&/^\d+$/.test(n)&&Number(n)>=1&&Number(n)<=1000)changeSize(Number(n));}else changeSize(Number(e.target.value));}},...[20,40,60,120,250,500,1000].map(n=>h('option',{key:n,value:n},String(n))),h('option',{value:'custom'},[20,40,60,120,250,500,1000].includes(pageSize)?'Custom…':`${pageSize} (custom)`)),
      ![20,40,60,120,250,500,1000].includes(pageSize)&&button('Edit',()=>{const n=prompt('Scenes per page (1–1000)',String(pageSize));if(n!==null&&/^\d+$/.test(n)&&Number(n)>=1&&Number(n)<=1000)changeSize(Number(n));}));}

  function FacetDropdown({kind,count,search,onSearch,children}:any) {
    const [open,setOpen]=useState(false);
    const plural={performer:'scene pairings',studio:'studios',tag:'tags'}[kind];
    return h('div',{className:'sc-facet-dropdown',onBlur:(e:any)=>{if(!e.currentTarget.contains(e.relatedTarget)){setOpen(false);onSearch('');}},onKeyDown:(e:any)=>{if(e.key==='Escape'){setOpen(false);onSearch('');e.stopPropagation();}}},
      h('input',{className:'form-control',placeholder:`Filter by ${plural}`,value:open?search:count?`${count} ${plural} selected`:'',
        'aria-label':`Filter by ${plural}`,'aria-expanded':open,onFocus:()=>setOpen(true),onClick:()=>setOpen(true),onChange:(e:any)=>{setOpen(true);onSearch(e.target.value);}}),
      h('div',{className:'sc-facet-dropdown-menu',hidden:!open,onMouseDown:(e:any)=>{if(e.target.closest('label') || !e.target.closest('button,input,select,textarea,a,[tabindex]'))e.preventDefault();}},children));
  }
  function MoveView({view,folders,close,move,busy}:any) {
    const [folder,setFolder]=useState(view.folder||'');
    return h(Modal,{title:`Move “${view.name}”`,close},h('label',{htmlFor:'sc-move-folder'},'Folder'),h('select',{id:'sc-move-folder',className:'form-control',value:folder,onChange:(e:any)=>setFolder(e.target.value)},h('option',{value:''},'Saved views (no folder)'),...folders.map((f:any)=>h('option',{key:f.id,value:f.id},f.name))),h('div',{className:'sc-toolbar sc-name-actions'},button('Cancel',close),button('Move',()=>move(view.id,folder),{disabled:busy,className:'btn btn-primary'})));
  }
  function Modal({title, close, children, subtitle, className='', iconClose=false}: any) {
    useEffect(() => {const listener = (e: KeyboardEvent) => {if(e.key === 'Escape') close();}; document.addEventListener('keydown', listener); return () => document.removeEventListener('keydown', listener);}, []);
    return h('div', {className: 'sc-modal-shade', onClick: close}, h('section', {className: `sc-modal card ${className}`, role: 'dialog', 'aria-modal': true, 'aria-label': title, onClick: (e: Event) => e.stopPropagation()},
      h('header', null, h('div',null,h('h3', null, title),subtitle&&h('div',{className:'sc-modal-subtitle'},subtitle)), button(iconClose?'×':'Close', close,iconClose?{className:'sc-modal-close',title:'Close','aria-label':'Close'}:{})), children));
  }
  function NameDialog({title,initialName,close,submit,busy}:any) {
    const [name,setName]=useState(initialName);
    return h(Modal,{title,close},h('form',{onSubmit:(e:any)=>{e.preventDefault();if(name.trim()&&!busy)submit(name.trim());}},
      h('label',{htmlFor:'sc-view-name'},'Name'),h('input',{id:'sc-view-name',className:'form-control',autoFocus:true,maxLength:120,value:name,onChange:(e:any)=>setName(e.target.value)}),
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
  const LOCAL_SCENES = `query($ids:[Int!],$perPage:Int!){findScenes(scene_ids:$ids,filter:{per_page:$perPage}){scenes{
    id title code details director urls date production_date rating100 o_counter organized interactive interactive_speed resume_time play_duration play_count
    files{id path size mod_time duration width height video_codec audio_codec frame_rate bit_rate fingerprints{type value}}
    paths{screenshot preview stream webp vtt sprite funscript interactive_heatmap caption}
    scene_markers{id title seconds primary_tag{id name}} galleries{id title files{path} folder{path}}
    studio{id name image_path} groups{group{id name front_image_path} scene_index} tags{id name}
    performers{id name disambiguation gender favorite image_path} stash_ids{endpoint stash_id}
  }}}`;
  class CardBoundary extends R.Component {
    state = {failed: false};
    static getDerivedStateFromError() {return {failed: true};}
    componentDidCatch(error: Error) {console.error('[Completionist] Native card failed', error); this.props.onError?.(error.message);}
    render() {return this.state.failed ? this.props.fallback : this.props.children;}
  }
  function sceneDuration(value: any) {
    if (value == null || !Number.isFinite(Number(value)) || Number(value) <= 0) return '';
    const seconds = Math.floor(Number(value));
    const minutes = Math.floor(seconds / 60);
    return seconds >= 3600 ? `${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}` : `${minutes}:${String(seconds%60).padStart(2,'0')}`;
  }
  function SceneCard({scene, local, nativeReady, selected, toggle, review, details, onError}: any) {
    const metadata = scene.metadata;
    const thumb = thumbnailUrl(scene);
    const native = api.components?.SceneCard;
    const fallback = h('div', {className: 'scene-card card sc-remote'},
      h('button', {className: 'sc-image-button', onClick: details, 'aria-label': `Details: ${scene.title}`}, thumb ? h('img', {src: thumb, loading: 'lazy', referrerPolicy:'no-referrer', alt: ''}) : h('div', {className: 'sc-no-image'}, scene.image_error ? 'Thumbnail unavailable' : 'No cached thumbnail')),
      h('div', {className: 'card-body'}, h('div',{className:'sc-card-title-row'},h('button', {className: 'sc-title', onClick: details, title:scene.title}, scene.title), h('span',{className:'sc-duration',title:'Duration'},sceneDuration(metadata.duration))),
        h('div',{className:'sc-card-meta-row'},h('span',{className:'sc-release-date'},scene.date || 'Undated'),metadata.studio?.name && h('span',{className:'sc-studio',title:metadata.studio.name},h('svg',{viewBox:'0 0 24 24',width:16,height:16,fill:'currentColor','aria-hidden':true},h('path',{d:'M3 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm16 4 4-3v12l-4-3z'})),h('span',null,metadata.studio.name))), h('p', {className: 'sc-cast'}, metadata.performers?.map((p: any) => p.performer.name).join(', ')),
        scene.available && h('a', {href: `/scenes/${scene.local_ids[0]}`}, 'Open in Stash')));
    return h('article', {className: `sc-card ${selected?'sc-selected':''}`},
      !scene.available && h('input',{type:'checkbox',className:'form-control card-check mousetrap sc-card-select',checked:selected,title:`Select ${scene.title}`,'aria-label':`Select ${scene.title}`,onChange:toggle}),
      scene.available && nativeReady && native && local ? h(CardBoundary, {fallback, onError}, h(native, {scene: local, compact: false, zoomIndex: 1, width: 340})) : fallback,
      h('div', {className: 'sc-card-actions'}, scene.available ? h('span',{className:'sc-owned',title:'Available','aria-label':'Available'},icon('check')) : h(R.Fragment,null,
        iconButton('heart',scene.preference==='wishlisted'?'Remove from wishlist':'Wishlist',()=>review(scene.preference==='wishlisted'?'unreviewed':'wishlisted'),scene.preference==='wishlisted'),
        iconButton('ban',scene.preference==='ignored'?'Stop ignoring':'Ignore',()=>review(scene.preference==='ignored'?'unreviewed':'ignored'),scene.preference==='ignored')),
        iconButton('info','Scene details',details)));
  }

  function Details({scene, source, close}: any) {
    const m = scene.metadata;
    let remote:string|undefined;
    if(source?.endpoint && safeUrl(source.endpoint)) {
      const url=new URL(source.endpoint);url.pathname=url.pathname.replace(/\/graphql\/?$/,'').replace(/\/$/,'')+'/scenes/'+encodeURIComponent(scene.id);url.search='';url.hash='';remote=url.href;
    }
    return h(Modal, {title:scene.title,subtitle:[m.studio?.name,scene.date].filter(Boolean).join(' · '),close,iconClose:true,className:'sc-scene-details'},
      thumbnailUrl(scene)&&h('img',{className:'sc-detail-image',src:thumbnailUrl(scene),loading:'lazy',referrerPolicy:'no-referrer',alt:''}),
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
      ['running','queued'].includes(job.status)&&h(R.Fragment,null,h('progress',{max:job.total||1,value:job.total?job.processed:undefined}),h('small',{className:'sc-job-activity',role:'status'},job.activity||'Starting…'),h('small',null,job.eta_seconds!=null?`About ${duration(job.eta_seconds)} remaining${job.kind==='new'?' (may finish earlier)':''}`:'Estimating remaining time…')),
      job.error&&h('p',{className:'sc-error'},job.error),
      !['done','cancelled'].includes(job.status)&&h('div',{className:'sc-toolbar'},['queued','running'].includes(job.status)&&button('Pause',()=>act(()=>rpc('control_job',{id:job.id,action:'pause'}))),
      button(['queued','running'].includes(job.status)?'Recover':'Resume',()=>act(()=>rpc('control_job',{id:job.id,action:'resume'}))),button('Cancel',()=>act(()=>rpc('control_job',{id:job.id,action:'cancel'})))));
    return h('section',{className:'sc-jobs'},h('h3',null,'Background jobs'),...active.map(row),!active.length&&h('small',{className:'text-muted'},'No active jobs'),recent.length>0&&h('details',null,h('summary',null,'Recent jobs'),...recent.map(row)));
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
    const [selected, setSelected] = useState([]), [locals, setLocals] = useState({}), [nativeReady, setNativeReady] = useState(false);
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
    const [add, setAdd] = useState(false), [details, setDetails] = useState(null), [settings, setSettings] = useState(false), [revision, setRevision] = useState(0);
    const [sidebarCollapsed,setSidebarCollapsed] = useState(false), [optimistic,setOptimistic] = useState({} as any);
    const reviewQueue=useRef(Promise.resolve()), pendingReviews=useRef(0), reviewSequence=useRef(0), reviewVersions=useRef({} as any), reviewTimer=useRef(null), localIds=useRef('');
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
    useEffect(()=>{if(!dirty)return;const warn=(e:any)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
    useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),3500);return()=>clearTimeout(timer);},[toast]);
    const refresh = async () => {const s = await rpc('dashboard'); setState(s); return s;};
    useEffect(() => {
      const cancel = loadCollection('dashboard', {include_counts:false}, s => {
        const nav = restoreNavigation(window.location?.href || 'http://localhost'+PATH, s, preferredPageSize());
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
      for(const key of ['tracker','view','page','pageSize'])url.searchParams.delete(key);
      if(trackerId){url.searchParams.set('tracker',trackerId);if(viewId)url.searchParams.set('view',viewId);url.searchParams.set('page',String(page));}
      url.searchParams.set('pageSize',String(pageSize));
      const target=url.pathname+url.search+url.hash;
      if(url.href!==window.location.href){
        const method=historyInitialized.current?'pushState':'replaceState';
        window.history[method](window.history.state,'',target);
      }
      historyInitialized.current=true;lastNavigationUrl.current=target;
    },[trackerId,viewId,page,pageSize,state]);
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
        if(nav.tracker==='@wishlist'&&['popularity','trending'].includes(sort))setSort('date');setTrackerId(nav.tracker);setViewId(nav.view?.id||'');setPage(nav.page);setPageSize(nav.pageSize);
        historyInitialized.current=false;
        lastNavigationUrl.current=window.location.pathname+window.location.search+window.location.hash;
      };
      window.addEventListener('popstate',navigate);return()=>window.removeEventListener('popstate',navigate);
    },[state,trackerId,viewId,dirty]);
    useEffect(() => {let alive = true; const component = api.loadableComponents?.SceneCard; Promise.resolve(component && api.utils?.loadComponents ? api.utils.loadComponents([component]) : null).then(() => {if(alive) setNativeReady(true);}).catch(() => {}); return () => {alive=false;};}, []);
    useEffect(()=>{pageCache.current.clear();facetCache.current.clear();},[revision,reviewRevision]);
    useEffect(()=>{nativeCache.current.clear();},[revision]);
    useEffect(() => {
      const seq=++request.current;
      if(!state || !trackerId)return;
      setSceneError('');
      const key=JSON.stringify([trackerId,filters,page,pageSize,sort,direction]);
      const samePage=displayedPage.current===key;
      const apply=async(r:any)=>{
        if(seq!==request.current)return;
        displayedPage.current=key;
        setResult(r);setLoadingScenes(false);
        const ids=r.scenes.filter((s:any)=>s.available).map((s:any)=>String(s.local_ids[0]));
        const known=Object.fromEntries(ids.filter((id:string)=>nativeCache.current.has(id)).map((id:string)=>[id,nativeCache.current.get(id)]));
        setLocals(known);
        const missing=ids.filter((id:string)=>!nativeCache.current.has(id));
        if(missing.length){try{
          const local=await gql(LOCAL_SCENES,{ids:missing.map(Number),perPage:missing.length});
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
          if(seq!==request.current)return;
          pageCache.current.set(key,r);
          while(pageCache.current.size>20)pageCache.current.delete(pageCache.current.keys().next().value);
          return apply(r);
        },message=>{if(seq===request.current){setSceneError(message);setLoadingScenes(false);}});
      }
      return()=>{request.current++;cancel?.();};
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
    function selectTracker(id: string, view?: any, force=false) {if(dirty&&!force){setLeaveTarget({id,view});return;}if(id==='@wishlist'&&['popularity','trending'].includes(sort))setSort('date');setDraftName(null);setTrackerId(id); setViewId(view?.id || ''); setFilters(view?.filters || emptyFilters()); setPage(1); setSelected([]); setExcludedGenders([]);setFacetSearch({});}
    function changeFilter(update: any) {setFilters({...filters, ...update}); setPage(1); setSelected([]);}
    const startJob = (kind: string) => act(() => rpc('start_job', {kind, tracker: trackerId}));
    const review = (preference: string, ids: string[]) => {
      request.current++; // Discard reads started before this review.
      pageCache.current.clear();facetCache.current.clear();
      const version=++reviewSequence.current, source=tracker?.source;
      const items=wishlist?ids.map(key=>{const split=key.indexOf(':');return {source:key.slice(0,split),id:key.slice(split+1)};}):ids.map(id=>({source,id}));
      const keys=items.map((item:any)=>`${item.source}:${item.id}`);
      keys.forEach(key=>reviewVersions.current[key]=version);
      setOptimistic((o:any)=>({...o,...Object.fromEntries(keys.map(key=>[key,preference]))}));
      pendingReviews.current++;clearTimeout(reviewTimer.current);
      // Serialize saves, so repeated toggles cannot reach the backend out of order.
      reviewQueue.current=reviewQueue.current.then(async()=>{
        try {
          for(let offset=0;offset<ids.length;offset+=500)await rpc(wishlist?'review_wishlist':'review',wishlist?{items:items.slice(offset,offset+500),preference}:{tracker:trackerId,filters,ids:ids.slice(offset,offset+500),preference});
          setResult((r:any)=>({...r,scenes:r.scenes.map((scene:any)=>keys.includes(`${scene.source}:${scene.id}`)&&!scene.available?{...scene,preference,status:preference}:scene)}));
        } catch(e:any) {setError('Could not save review: '+e.message);}
        finally {
          setOptimistic((o:any)=>{const next={...o};keys.forEach(key=>{if(reviewVersions.current[key]===version)delete next[key];});return next;});
          pendingReviews.current--;
          if(!pendingReviews.current)reviewTimer.current=setTimeout(()=>{refresh().then(()=>setReviewRevision((n:number)=>n+1)).catch((e:any)=>setError(e.message));},250);
        }
      });
    };
    const suggestedName = () => {
      const names = (kind:string) => ((filters as any)[kind] || []).map((id:string)=>facets.find((f:any)=>f.kind===kind&&f.id===id)?.name).filter(Boolean).join(', ');
      const qualifier=(kind:string)=>((filters as any)[kind]||[]).length>1 && (kind==='studio'||(filters as any)[kind+'_mode']==='any')?'any of ':'';
      return `All ${tracker?.name || ''} scenes${names('performer')?' with '+qualifier('performer')+names('performer'):''}${names('studio')?' from '+qualifier('studio')+names('studio'):''}${names('tag')?' tagged '+qualifier('tag')+names('tag'):''}${filters.search?' matching “'+filters.search+'”':''}`;
    };
    async function saveView(name=draftName??activeView?.name,asNew=false) {
      if(!name)return false;
      setBusy(true);setError('');
      try{
        const saved=await rpc('save_view',{...(!asNew&&activeView?{id:activeView.id}:{}),tracker:trackerId,filters,name});
        await refresh();setDraftName(null);setViewId(saved.id);setNaming(null);setToast(asNew?'Saved new view!':'Saved view!');return true;
      }catch(e:any){setError(e.message);return false;}finally{setBusy(false);}
    }
    async function rename(name:string) {
      if(activeView){setDraftName(name);setNaming(null);return;}
      setBusy(true);setError('');
      try{await rpc(activeView?'rename_view':'rename_tracker',{id:activeView?.id||trackerId,name});await refresh();setNaming(null);setToast(activeView?'Renamed saved view!':'Renamed tracker!');}
      catch(e:any){setError(e.message);}finally{setBusy(false);}
    }
    const [moving,setMoving]=useState(null as any),[folderDialog,setFolderDialog]=useState(null as any);
    const [closedFolders,setClosedFolders]=useState(()=>{try{return JSON.parse(window.localStorage?.getItem('stash-completionist.closedFolders')||'[]');}catch{return [];}});
    if (!state) return h('div',{className:'sc-app'},
      h('aside',{className:'sc-sidebar'},h('h2',null,'Completionist')),
      h('main',{className:'sc-main'},error
        ? h('div',{className:'alert alert-danger',role:'alert'},'Could not load Completionist. '+error,
            button('Retry',()=>{setError('');setLoadAttempt((n:number)=>n+1);}))
        : h('p',{role:'status'},'Loading collection…')));
    const folders=state.folders||[];
    const toggleFolder=(id:string)=>{const next=closedFolders.includes(id)?closedFolders.filter((x:string)=>x!==id):[...closedFolders,id];setClosedFolders(next);try{window.localStorage?.setItem('stash-completionist.closedFolders',JSON.stringify(next));}catch{}};
    async function moveView(id:string,folder:string){setBusy(true);try{await rpc('move_view',{id,folder});await refresh();setMoving(null);setToast('Moved saved view!');}catch(e:any){setError(e.message);}finally{setBusy(false);}}
    const dropView=(folder:string)=>(e:any)=>{e.preventDefault();e.currentTarget.classList.remove('sc-drop-target');const id=e.dataTransfer.getData('application/x-completionist-view');if(state.views.some((v:any)=>v.id===id))moveView(id,folder);};
    const dropProps=(folder:string)=>({onDragOver:(e:any)=>{if(Array.from(e.dataTransfer.types).includes('application/x-completionist-view')){e.preventDefault();e.dataTransfer.dropEffect='move';e.currentTarget.classList.add('sc-drop-target');}},onDragLeave:(e:any)=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.classList.remove('sc-drop-target');},onDrop:dropView(folder)});
    const viewButton=(v:any)=>h('button',{key:v.id,draggable:true,onDragStart:(e:any)=>{e.dataTransfer.setData('application/x-completionist-view',v.id);e.dataTransfer.effectAllowed='move';},className:`sc-sidebar-item ${viewId===v.id?'active':''} ${v.counters?.n>0&&v.counters.k===v.counters.n&&state.trackers.find((t:any)=>t.id===v.tracker)?.complete?'sc-complete':''}`,onClick:()=>selectTracker(v.tracker,v)},h('span',null,v.name),h('small',{className:countClass(v.counters)},count(v.counters)));
    const actions=[
      ...(activeView?[{label:'Move…',run:()=>setMoving(activeView),disabled:busy}]:[]),
      {label:activeView?'Save as…':'Save view…',run:()=>setNaming({mode:'save',name:suggestedName()}),disabled:busy},
      {label:'Rename…',run:()=>setNaming({mode:'rename',name:draftName??activeView?.name??tracker?.name}),disabled:busy},
      {label:'Check for new scenes',run:()=>startJob('new'),disabled:busy||!tracker?.complete||state.quiesced},
      {label:'Refresh rankings',run:()=>startJob('rankings'),disabled:busy||!tracker?.complete||state.quiesced},
      {label:'Refresh catalog',run:()=>startJob('full'),disabled:busy||state.quiesced},
      {label:'Cache thumbnails for offline use',run:()=>startJob('thumbnails'),disabled:busy||state.quiesced},
      {label:activeView?'Delete saved view…':'Remove tracker…',danger:true,disabled:busy,run:()=>{if(confirm(activeView?'Delete this saved view?':'Remove this tracker and its saved views? Cached metadata and review choices are retained.'))act(async()=>{await rpc(activeView?'delete_view':'remove_tracker',{id:activeView?.id||trackerId,confirmed:true});selectTracker('',undefined,true);});}}
    ];
    const studioRows = facets.filter((f:any)=>f.kind==='studio');
    const studioBranch = (id:string):string[] => {
      const found = new Set<string>();
      const visit = (key:string) => {if(found.has(key))return;found.add(key);studioRows.filter((f:any)=>f.parent_id===key).forEach((f:any)=>visit(f.id));};
      visit(id);return [...found];
    };
    // Expand legacy descendant filters for display, then store explicit studio IDs on edit.
    const selectedStudios = new Set<string>((filters.studio||[]).flatMap((id:string)=>filters.studio_descendants!==false?studioBranch(id):[id]));
    const studioCheckbox = (id:string) => {
      const branch=studioBranch(id), checked=branch.every(key=>selectedStudios.has(key));
      const mixed=!checked&&branch.some(key=>selectedStudios.has(key));
      return h('input',{type:'checkbox',checked,'aria-checked':mixed?'mixed':checked,
        ref:(node:any)=>{if(node)node.indeterminate=mixed;},
        onChange:()=>{const next=new Set(selectedStudios);branch.forEach(key=>checked?next.delete(key):next.add(key));changeFilter({studio:[...next],studio_descendants:false});}});
    };
    const genderOptions=Array.from(new Set([...genders,...facets.filter((f:any)=>f.kind==='performer').map((f:any)=>f.gender||'UNKNOWN')])).filter(Boolean);
    const facetGroups = ['performer', 'studio', 'tag'].map(kind => {
      let rows = facets.filter((f: any) => f.kind === kind && !(kind === 'performer' && tracker?.kind === 'performer' && f.id === tracker.remote_id));
      if(kind === 'performer') rows = rows.filter((f:any)=>!excludedGenders.includes(f.gender||'UNKNOWN'));
      if(kind === 'studio') {
        const byId = new Map(rows.map((f:any)=>[f.id,f]));
        const path = (f:any,seen=new Set()) : string[] => {if(seen.has(f.id))return [];seen.add(f.id);const parent=byId.get(f.parent_id);return [...(parent?path(parent,seen):[]),f.name];};
        rows = rows.map((f:any)=>({...f,depth:path(f).length-1,treePath:path(f).join(' / ')})).sort((a:any,b:any)=>a.treePath.localeCompare(b.treePath));
      }
      rows = rows.filter((f:any)=>f.name.toLocaleLowerCase().includes((facetSearch[kind]||'').toLocaleLowerCase()));
      const content = h(R.Fragment,null,
        h('div',{className:'sc-facet-body'},h('div',{className:'sc-facet-controls'},
        kind === 'performer' && h('div',{className:'sc-gender-toggles',role:'group','aria-label':'Scene pairing genders'},...genderOptions.map((g:any)=>button(h(GenderIcon,{gender:g}),()=>setExcludedGenders(excludedGenders.includes(g)?excludedGenders.filter((value:string)=>value!==g):[...excludedGenders,g]),{key:g,title:genderLabel(g),'aria-label':`Show ${genderLabel(g)} pairings`,'aria-pressed':!excludedGenders.includes(g),className:`btn sc-gender-toggle ${excludedGenders.includes(g)?'':'is-active'}`})),
          h('div',{className:'sc-gender-shortcuts'},button(h('svg',{viewBox:'0 0 24 24',width:18,height:18,'aria-hidden':true},h('circle',{cx:12,cy:12,r:9,fill:'currentColor',stroke:'currentColor',strokeWidth:2})),()=>setExcludedGenders([]),{className:'sc-gender-shortcut',onMouseDown:(e:any)=>e.preventDefault(),title:'Enable all genders','aria-label':'Enable all genders',disabled:genderOptions.every((g:any)=>!excludedGenders.includes(g))}),button(h('svg',{viewBox:'0 0 24 24',width:18,height:18,'aria-hidden':true},h('circle',{cx:12,cy:12,r:9,fill:'none',stroke:'currentColor',strokeWidth:2})),()=>setExcludedGenders([...genderOptions]),{className:'sc-gender-shortcut',onMouseDown:(e:any)=>e.preventDefault(),title:'Disable all genders','aria-label':'Disable all genders',disabled:genderOptions.every((g:any)=>excludedGenders.includes(g))}))),
        kind !== 'studio' && h(MatchSwitch,{kind,'aria-label':`${kind} match mode`,value:(filters as any)[kind+'_mode'],onChange:(value:string)=>changeFilter({[kind+'_mode']:value})}),
        null),

        h('div',{className:'sc-facet-options'},...rows.map((f:any)=>h('label',{key:f.id,style:kind==='studio'?{paddingLeft:`${12+f.depth*16}px`}:undefined},kind==='studio'?studioCheckbox(f.id):h('input',{type:'checkbox',checked:(filters as any)[kind]?.includes(f.id),onChange:()=> {const ids=(filters as any)[kind] || []; changeFilter({[kind]:ids.includes(f.id)?ids.filter((id:string)=>id!==f.id):[...ids,f.id]});}}),h('span',null,kind==='performer'&&h(GenderIcon,{gender:f.gender}),f.name),h('small',{className:countClass(f)},count(f)))))));
      return h(FacetDropdown,{key:kind,kind,count:kind==='studio'?selectedStudios.size:((filters as any)[kind]?.length||0),search:facetSearch[kind]||'',onSearch:(value:string)=>setFacetSearch({...facetSearch,[kind]:value})},content);
    });
    return h('div',{className:`sc-app ${sidebarCollapsed?'sc-sidebar-collapsed':''}`},
      h('aside',{className:'sc-sidebar'},button(sidebarCollapsed?'›':'‹',()=>setSidebarCollapsed(!sidebarCollapsed),{className:'btn sc-sidebar-toggle',title:sidebarCollapsed?'Expand sidebar':'Collapse sidebar','aria-label':sidebarCollapsed?'Expand sidebar':'Collapse sidebar','aria-expanded':!sidebarCollapsed}),h('div',{className:'sc-sidebar-content',hidden:sidebarCollapsed},h('h2',null,'Completionist'),button('+ Add Tracker',()=>setAdd(true),{className:'btn btn-primary',disabled:busy || state.quiesced}),
        h('div',{className:'sc-sidebar-tools'},button('Reload results',()=>act(async()=>{}),{disabled:busy}),button('Sync Library',()=>startJob('sync'),{disabled:busy||state.quiesced}),button('Storage & settings',()=>setSettings(true))),
        button('♡ Wishlisted',()=>selectTracker('@wishlist'),{className:`sc-sidebar-item ${wishlist?'active':''}`}),
        state.counts_pending && (countError
          ? h('div',{role:'alert'},'Could not load counts. '+countError,' ',button('Retry',()=>setCountAttempt((n:number)=>n+1)))
          : h('small',{className:'text-muted',role:'status'},'Loading counts…')),
        h('h3',null,'Trackers'),...state.trackers.map((t:any)=>h('button',{key:t.id,className:`sc-sidebar-item ${trackerId===t.id&&!viewId?'active':''}`,onClick:()=>selectTracker(t.id)},h('span',null,t.name),h('small',{className:countClass(t.counters)},count(t.counters),t.complete?'':' · partial'))),
        h('div',{className:'sc-folder-section',...dropProps('')},h('h3',null,'Saved views'),button('+ Folder',()=>setFolderDialog({}),{className:'btn btn-secondary sc-add-folder',title:'Create folder'}),...state.views.filter((v:any)=>!folders.some((f:any)=>f.id===v.folder)).map(viewButton)),
        ...folders.map((f:any)=>h('section',{key:f.id,className:'sc-folder',...dropProps(f.id)},h('div',{className:'sc-folder-heading'},button(`${closedFolders.includes(f.id)?'▸':'▾'} ${f.name}`,()=>toggleFolder(f.id),{className:'sc-folder-toggle','aria-expanded':!closedFolders.includes(f.id)}),h(ActionsMenu,{id:'sc-folder-menu-'+f.id,items:[{label:'Rename folder…',run:()=>setFolderDialog(f)},{label:'Delete folder…',danger:true,run:()=>{if(confirm('Delete this folder? Its saved views will move to the top level.')){setBusy(true);rpc('delete_folder',{id:f.id}).then(refresh).catch((e:any)=>setError(e.message)).finally(()=>setBusy(false));}}}]})),!closedFolders.includes(f.id)&&h('div',{className:'sc-folder-views'},...state.views.filter((v:any)=>v.folder===f.id).map(viewButton)))),h(Jobs,{jobs:state.jobs,act,trackers:state.trackers}))),
      h('main',{className:'sc-main'},
        h('header',{className:'sc-header'},h('div',{className:'sc-heading'},activeView?.folder&&h('div',{className:'sc-folder-breadcrumb'},folders.find((f:any)=>f.id===activeView.folder)?.name),activeView?h('h1',null,h(EditableTitle,{key:activeView.id,name:draftName??activeView.name,save:rename,busy})):h('h1',null,wishlist?'Wishlisted':tracker?.name||'Completionist'),
          h('small',{className:'text-muted'},'Library synced ',date(state.library_synced)),tracker&&h('small',null,tracker.complete ? `Catalog refreshed ${date(tracker.refreshed)}` : 'Incomplete catalog — counters cover only scenes fetched so far.', ' from ', state.sources.find((s:any)=>s.id===tracker.source)?.name || 'Source unavailable'),tracker&&h('small',{className:'text-muted'},tracker.rankings_updated?`Rankings refreshed ${date(tracker.rankings_updated)} · unranked scenes appear last`:'No cached rankings yet. Choose Refresh rankings from the menu.')),tracker&&h('div',{className:'sc-header-actions'},h('small',{className:'sc-unsaved',style:{visibility:dirty?'visible':'hidden'},'aria-hidden':!dirty},'Unsaved changes'),button('Save',()=>activeView?saveView():setNaming({mode:'save',name:suggestedName()}),{className:'btn btn-primary',disabled:busy||(!!activeView&&!dirty)}),h(ActionsMenu,{items:actions}))),
        error && h('div',{className:'alert alert-danger',role:'alert'},error,button('Dismiss',()=>setError(''))),notice && h('div',{className:'alert alert-info',role:'status'},notice,button('Dismiss',()=>setNotice(''))),
        state.quiesced && h('p',{className:'alert alert-warning'},'Prepared for removal. All background work is disabled. Reset to use Completionist again.'),
        !tracker && !wishlist && h('div',{className:'sc-empty card'},state.trackers.length
          ? h('h2',null,state.views.length?'Choose a tracker or saved view':'Choose a tracker')
          : h(R.Fragment,null,h('h2',null,'Start with someone worth collecting.'),h('p',null,'Track a performer or studio from your library. Their catalog stays here for offline browsing, with no changes to your Stash library.'),button('+ Add your first tracker',()=>setAdd(true),{className:'btn btn-primary',disabled:state.quiesced}))),
        (tracker || wishlist) && h(R.Fragment,null,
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
          h('div',{className:'sc-list-controls'},selected.length===0&&!wishlist && h('div',{className:'sc-status-toggles',role:'group','aria-label':'Scene statuses'},...statusChoices.map(status=>button(icon(({available:'check',wishlisted:'heart',ignored:'ban',unreviewed:'circle'} as any)[status]),()=>{const current=selectedStatuses(filters);changeFilter({statuses:current.includes(status)?current.filter(s=>s!==status):[...current,status],status:'',hide_ignored:false});},{key:status,title:status[0].toUpperCase()+status.slice(1),'aria-label':`Show ${status}`,'aria-pressed':selectedStatuses(filters).includes(status),className:`btn sc-status-toggle sc-status-${status} ${selectedStatuses(filters).includes(status)?'is-active':''}`}))),selected.length>0&&h('div',{className:'sc-toolbar sc-bulk'},h('div',{className:'sc-selection-count'},button('×',()=>setSelected([]),{title:'Deselect all','aria-label':'Deselect all'}),h('span',null,selected.length),button(icon('collection'),()=>setSelected([...new Set([...selected,...result.scenes.filter((s:any)=>!s.available).map(sceneKey)])]),{title:'Select all missing scenes on this page','aria-label':'Select page'})),
            ...['wishlisted','ignored','unreviewed'].map(p=>button(icon(({wishlisted:'heart',ignored:'ban',unreviewed:'circle'} as any)[p]),()=>review(p,selected),{key:p,title:({wishlisted:'Wishlist selected',ignored:'Ignore selected',unreviewed:'Clear selected reviews'} as any)[p],'aria-label':({wishlisted:'Wishlist selected',ignored:'Ignore selected',unreviewed:'Clear selected reviews'} as any)[p],className:'sc-icon-button',disabled:busy}))),h(Pagination,{page,pageSize,total:result.total,changePage:(n:number)=>{setPage(n);},changeSize:(n:number)=>{setPageSize(n);setPage(1);}})),
          h('div',{className:'sc-grid'},...result.scenes.map((s:any)=>h(SceneCard,{key:`${s.source}:${s.id}`,scene:optimistic[`${s.source}:${s.id}`]&&!s.available?{...s,preference:optimistic[`${s.source}:${s.id}`],status:optimistic[`${s.source}:${s.id}`]}:s,local:(locals as any)[s.local_ids[0]],nativeReady,onError:(message:string)=>setNotice('Native card unavailable: '+message),selected:selected.includes(sceneKey(s)),toggle:()=>setSelected(selected.includes(sceneKey(s))?selected.filter((id:string)=>id!==sceneKey(s)):[...selected,sceneKey(s)]),review:(p:string)=>review(p,[sceneKey(s)]),details:()=>setDetails(s)}))),
          loadingScenes&&h('p',{className:'sc-empty',role:'status'},'Loading scenes…'),
          sceneError&&h('div',{className:'alert alert-danger',role:'alert'},'Could not load scenes. '+sceneError,
            button('Retry',()=>{setLoadingScenes(true);setSceneAttempt((n:number)=>n+1);})),
          !loadingScenes&&!sceneError&&!result.scenes.length&&h('p',{className:'sc-empty'},wishlist?'No wishlisted scenes match.':'No cached scenes match this view.'),
          h(Pagination,{compact:true,page,pageSize,total:result.total,changePage:(n:number)=>{setPage(n);},changeSize:(n:number)=>{setPageSize(n);setPage(1);}}))),
      RouterPrompt&&h(RouterPrompt,{when:dirty,message:'This saved view has unsaved changes. Leave and discard them?'}),
      toast&&h('div',{className:'sc-toast',role:'status'},toast),
      moving&&h(MoveView,{view:moving,folders,close:()=>setMoving(null),move:moveView,busy}),
      folderDialog&&h(NameDialog,{title:folderDialog.id?'Rename folder':'Create folder',initialName:folderDialog.name||'',close:()=>setFolderDialog(null),busy,submit:async(name:string)=>{setBusy(true);try{await rpc(folderDialog.id?'rename_folder':'create_folder',{id:folderDialog.id,name});await refresh();setFolderDialog(null);}catch(e:any){setError(e.message);}finally{setBusy(false);}}}),
      naming&&h(NameDialog,{title:naming.mode==='rename'?'Rename '+(activeView?'saved view':'tracker'):'Save view as',initialName:naming.name,close:()=>setNaming(null),busy,submit:(name:string)=>naming.mode==='rename'?rename(name):saveView(name,true)}),
      leaveTarget&&h(Modal,{title:'Unsaved changes',close:()=>setLeaveTarget(null)},h('p',null,'Save your changes to this view before leaving?'),h('div',{className:'sc-toolbar'},button('Keep editing',()=>setLeaveTarget(null),{disabled:busy}),button('Discard changes',()=>{const target=leaveTarget;setLeaveTarget(null);selectTracker(target.id,target.view,true);},{disabled:busy}),button('Save and leave',async()=>{if(await saveView()){const target=leaveTarget;setLeaveTarget(null);selectTracker(target.id,target.view,true);}},{disabled:busy,className:'btn btn-primary'}))),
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
  function NavItem() {
    const {Nav,Button}=api.libraries.Bootstrap, Link=api.libraries.ReactRouterDOM.NavLink;
    const FontIcon=api.libraries.ReactFontAwesome.FontAwesomeIcon;
    return h(Nav.Link,{as:'div',eventKey:PATH,className:'col-4 col-sm-3 col-md-2 col-lg-auto'},
      h(Button,{as:Link,to:PATH,className:'minimal p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center'},
        h(FontIcon,{icon:api.libraries.FontAwesomeSolid.faListCheck || api.libraries.FontAwesomeSolid.faTasks,className:'fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0'}),h('span',null,'Completionist')));
  }
  api.register.route(PATH,App);
  api.patch.before('MainNavBar.MenuItems',(...args:any[])=>{try{const props=args[0];if(!props)return args;const children=R.Children.toArray(props.children);if(!children.some((c:any)=>c.type===NavItem))children.push(h(NavItem,{key:'stash-completionist'}));args[0]={...props,children};}catch(e){console.warn('[Completionist] Navigation unavailable',e);}return args;});
})();
