// Completionist activity stays mounted while the sidebar is hidden.
type CollectionJob = {
  id:string; kind:string; tracker?:string; status:string; processed:number;
  total?:number; touched:number; activity?:string; error?:string; eta_seconds?:number;
};
const jobRunning = (j:CollectionJob) => j.status==='queued'||j.status==='running';
const jobFinished = (j:CollectionJob) => j.status==='done'||j.status==='cancelled';
const jobNames:Record<string,string> = {
  full:'Refresh catalog',new:'Check for new scenes',sync:'Sync library',
  thumbnails:'Cache thumbnails',rankings:'Refresh rankings',
};
// A full import can turn into a rankings pass under the same job ID.
// Page-by-page progress should never invalidate the scene grid.
function resultsRevision(jobs:CollectionJob[]) {
  return jobs.filter(j=>!jobRunning(j)||j.kind==='rankings')
    .map(j=>[j.id,j.kind,jobRunning(j)?'active':j.status].join('/')).sort().join(',');
}
function useCollectionJobs(state:any, setState:any, busy:boolean, historyOpen:boolean) {
  const [live,setLive]=useState(null as any);
  const baseline:CollectionJob[]|undefined=state?.jobs;
  const jobs:CollectionJob[]=live && live.base===baseline ? live.jobs : baseline||[];
  const polling=jobs.some(jobRunning);
  useEffect(()=>{
    if(!baseline||busy)return;
    const controller=new AbortController();
    const {signal}=controller;
    let inFlight=false;
    const check=async()=>{
      if(inFlight||signal.aborted||document.visibilityState==='hidden')return;
      inFlight=true;
      try {
        const next:CollectionJob[]=await rpc('jobs',{},signal);
        if(signal.aborted)return;
        if(resultsRevision(next)!==resultsRevision(baseline) ||
           next.some(j=>!baseline.some(old=>old.id===j.id))) {
          // A failed read leaves the old jobs in place for the next poll.
          const full=await rpc('dashboard',{},signal);
          if(!signal.aborted)setState((prev:any)=>prev===state?full:prev);
        } else {
          setLive((prev:any)=>prev?.base===baseline&&JSON.stringify(prev.jobs)===JSON.stringify(next)
            ?prev:{base:baseline,jobs:next});
        }
      } catch { /* A brief connection failure must not clear active jobs or the grid. */ }
      finally { inFlight=false; }
    };
    const timer=polling?setInterval(check,2000):undefined;
    window.addEventListener?.('focus',check);
    document.addEventListener?.('visibilitychange',check);
    if(historyOpen)check();
    return ()=>{
      controller.abort();
      if(timer!==undefined)clearInterval(timer);
      window.removeEventListener?.('focus',check);
      document.removeEventListener?.('visibilitychange',check);
    };
  },[state,polling,busy,historyOpen]);
  return jobs;
}

function useSceneCount(synced?:number|null) {
  const [observed,setObserved]=useState(null as {synced:number|null,count:number}|null);
  useEffect(()=>{
    if(synced==null)return;
    const controller=new AbortController();
    let reading=false;
    const check=async()=>{
      if(reading||document.visibilityState==='hidden')return;
      reading=true;
      try {
        const {findScenes}=await gql('{findScenes(filter:{per_page:1}){count}}',{},controller.signal);
        if(!controller.signal.aborted)setObserved(Number.isInteger(findScenes?.count)?{synced,count:findScenes.count}:null);
      } catch { if(!controller.signal.aborted)setObserved(null); }
      finally {reading=false;}
    };
    check();
    window.addEventListener?.('focus',check);
    document.addEventListener?.('visibilitychange',check);
    return ()=>{
      controller.abort();
      window.removeEventListener?.('focus',check);
      document.removeEventListener?.('visibilitychange',check);
    };
  },[synced]);
  return observed&&observed.synced===synced?observed.count:null;
}
function syncSuggestion(state:any, count:number|null, pending:boolean) {
  if(!state||state.quiesced||pending)return '';
  if(!state.library_synced)return 'Sync with Stash to see which scenes you already have.';
  if(count===null||state.library_scene_count===count)return '';
  if(state.library_scene_count==null)return 'Sync to update your local scene count.';
  return 'Stash has '+count.toLocaleString()+' scenes. Last sync included '+state.library_scene_count.toLocaleString()+'.';
}

function Jobs({jobs,trackers,act,busy,recent=false}:any) {
  if(!jobs.length)return null;
  const duration=(seconds:number)=>seconds<60?'under a minute':seconds<3600?Math.ceil(seconds/60)+' min':
    Math.floor(seconds/3600)+'h '+Math.ceil((seconds%3600)/60)+'m';
  function row(j:CollectionJob) {
    const name=trackers.find((t:any)=>t.id===j.tracker)?.name;
    const control=(label:string,action:string)=>button(label,()=>act(()=>rpc('control_job',{id:j.id,action})),{disabled:busy});
    const running=jobRunning(j);
    return h('div',{className:'sc-job',key:j.id},
      h('div',{className:'sc-job-heading'},h('strong',null,name||jobNames[j.kind]),
        h('small',null,recent?date(j.touched):j.total?j.processed+'/'+j.total:j.processed||'')),
      h('small',null,[name&&jobNames[j.kind],recent?(j.status==='done'?'Completed':'Cancelled'):j.activity||j.status].filter(Boolean).join(', ')),
      running&&h('progress',{'aria-label':jobNames[j.kind],max:j.total||1,value:j.total?j.processed:undefined}),
      running&&j.eta_seconds!=null&&h('small',null,'About ',duration(j.eta_seconds),' left'),
      j.error&&h('p',{className:'sc-error'},j.error),
      !recent&&h('div',{className:'sc-toolbar'},running&&control('Pause','pause'),
        control(running?'Recover':'Resume','resume'),control('Cancel','cancel')));
  }
  return h('section',{className:'sc-jobs'},h('h3',null,recent?'Recent jobs':'Background jobs'),...jobs.map(row));
}

function Activity({jobs,trackers,act,busy,sync,syncing,state,close}:any) {
  const recent=jobs.filter(jobFinished).slice(0,12);
  return h(Modal,{title:'Library activity',className:'sc-activity',close,iconClose:true},
    h('div',{className:'sc-sync-status'},
      h('div',null,h('strong',null,'Local library'),h('small',null,
        state.library_synced?'Synced '+date(state.library_synced):'Never synced',
        state.library_scene_count!=null?', '+state.library_scene_count.toLocaleString()+' scenes':'')),
      button(syncing?'Sync pending':'Sync now',()=>{close();sync();},{disabled:syncing||busy||state.quiesced})),
    h(Jobs,{jobs:jobs.filter((j:CollectionJob)=>!jobFinished(j)),trackers,act,busy}),
    recent.length?h(Jobs,{jobs:recent,trackers,recent:true}):h('p',{className:'text-muted'},'No recent jobs.'));
}
