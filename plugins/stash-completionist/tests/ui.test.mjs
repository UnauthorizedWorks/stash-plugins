import { testBundle } from '../../../tests/bundle.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';

const source = await testBundle('completionist');

function renderApp(tracked = false) {
  let route, patch, hook = 0;
  const React = {memo:fn=>fn,useMemo:fn=>fn(),
    createElement(type, props, ...children) {
      if (type === ctx.pluginTests.LibrarySidebar) return type({...props, children});
      return {type, props: props || {}, children};
    },
    Component: class {}, Fragment: Symbol('fragment'), Children: {toArray: x => x || []},
    useState: initial => {
      const index = hook++;
      let value = typeof initial === 'function' ? initial() : initial;
      if (tracked && index === 0) value = {sources: [], trackers: [{id:'t',name:'Test',complete:true,counters:{k:1,m:0,n:2}}], views: [], jobs: []};
      if (tracked && index === 1) value = 't';
      return [value, () => {}];
    },
    useEffect: () => {}, useRef: value => ({current:value})
  };
  const api = {React, register:{route:(path, component)=>{route={path,component};}}, patch:{before:(name,callback)=>{patch=callback;}}};
  const ctx={window:{PluginApi:api}, console};
  runInNewContext(source, ctx);
  return {tree:route.component(), route, patch};
}

test('registers a self-contained route and sibling sidebar/main regions', () => {
  for (const tracked of [false,true]) {
    const {tree, route} = renderApp(tracked);
    assert.equal(route.path,'/plugins/stash-completionist');
    const aside=tree.children.find(c=>c?.type==='aside');
    const main=tree.children.find(c=>c?.type==='main');
    assert.ok(aside);
    assert.ok(main, 'main must not be nested inside the fixed-width sidebar');
    assert.ok(!aside.children.some(c=>c?.type==='main'));
  }
});

test('navigation injection preserves other plugins and is idempotent', () => {
  const {patch} = renderApp();
  const original = {type:'Discover', props:{}, children:[]};
  const first=patch({children:[original]})[0];
  const second=patch(first)[0];
  assert.equal(first.children[0], original);
  assert.equal(second.children.length,2);
});

test('manifest exposes only the thumbnail directory', () => {
  const manifest=readFileSync(new URL('../stash-completionist.yml',import.meta.url),'utf8');
  assert.match(manifest,/assets:\s*\n\s+\/thumbnails: data\/thumbnails\s*$/);
});

function interactiveApp({filters,facets=[],savedView,folders=[],startUrl,jobs=[],synced=null,sceneCount=null}={}) {
  let app, cursor=0;
  const values=[], calls=[], effects=[], timers=[];
  const timeouts=new Map();
  // Render the route's stateless sections, leaving interactive controls available to the tests.
  const sections=new Set();
  function createElement(type,props,...children) {
    if(sections.has(type))return type({...props,children});
    return {type,props:props||{},children:children.flat()};
  }
  const React={memo:fn=>fn,useMemo:fn=>fn(),createElement,Component:class{},Fragment:Symbol(),Children:{toArray:x=>x||[]},
    useState:initial=>{const index=cursor++;if(!(index in values)){
      let value=typeof initial==='function'?initial():initial;
      if(!startUrl&&index===0)value={filter_names:facets.map(x=>['source',x.kind,x.id,x.name]),sources:[],trackers:[{id:'t',source:'source',name:'Sample Artist',kind:'performer',complete:true,counters:{k:0,m:0,n:1}}],views:savedView?[savedView]:[],folders,jobs,library_synced:synced,library_scene_count:sceneCount};
      if(!startUrl&&index===2&&savedView)value=savedView.id;
      if(!startUrl&&index===1)value='t';
      if(value?.performer_mode&&filters)value={...value,...filters};
      if(!startUrl&&value?.scenes)value={scenes:[{id:'s',source:'source',available:false,preference:'unreviewed',local_ids:[],metadata:{},title:'Test'}],total:1,counters:{k:0,m:0,n:1}};
      values[index]=value;
    }return [values[index],update=>{values[index]=typeof update==='function'?update(values[index]):update;}];},
    useRef:initial=>{const index=cursor++;if(!(index in values))values[index]={current:initial};return values[index];},useEffect:(fn)=>effects.push(fn)};
  let suggested;
  const api={React,register:{route:(path,component)=>app=component},patch:{before:()=>{}}};
  const ctx={window:{PluginApi:api,location:startUrl&&new URL(startUrl)},console,URL,URLSearchParams,AbortController,document:{visibilityState:'visible'},setInterval:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearInterval:()=>{},
    prompt:(label,initial)=>{suggested=initial;return null;},setTimeout:(fn,ms)=>{timeouts.set(fn,ms);return fn;},clearTimeout:fn=>timeouts.delete(fn),
    fetch:(url,options)=>new Promise((resolve,reject)=>{
      const {signal}=options;
      const request=JSON.parse(options.body).variables.args;
      if(facets.length && request?.op==='facets'){
        resolve({ok:true,json:async()=>({data:{runPluginOperation:facets.filter(x=>x.kind===request.kind)}})});
        return;
      }
      signal?.addEventListener('abort',()=>reject(signal.reason));
      calls.push({args:JSON.parse(options.body).variables.args,signal,fail:reject,graphql:data=>resolve({ok:true,json:async()=>({data})}),finish:(error,data={changed:1})=>resolve({ok:true,json:async()=>({data:{runPluginOperation:error?{error}:data}})})});
    })};
  runInNewContext(source,ctx);
  const {CollectionHeader, SceneResults, ViewDialogs, LibrarySidebar, LibraryDialogs,
    Breadcrumbs, ViewActions, LeaveDialog} = ctx.pluginTests;
  for (const section of [CollectionHeader, SceneResults, ViewDialogs, LibrarySidebar, LibraryDialogs,
    Breadcrumbs, ViewActions, LeaveDialog]) sections.add(section);
  const isSceneCard=node=>node.type===ctx.pluginTests.SceneCard;
  function render(){cursor=0;effects.length=0;return app();}
  function find(node,predicate){if(!node)return; if(predicate(node))return node;for(const child of [node.children||[],node.props?.empty].flat(2)){if(typeof child==='object'){const match=find(child,predicate);if(match)return match;}}}
  function runTimer(){
    const [fn]=[...timeouts].sort((a,b)=>a[1]-b[1])[0]||[];
    assert.ok(fn,'expected a scheduled timeout');
    timeouts.delete(fn);fn();
  }
  function bar() {return find(render(),n=>n.type?.name==='FilterBar').props;}
  function cardControl(name) {
    const card=find(render(),isSceneCard);
    return find(card.type(card.props),n=>n.props?.['aria-label']===name).props;
  }
  return {render,bar,cardControl,isSceneCard,find,calls,effects,timers,timeouts,runTimer,
    loadEffect:()=>effects.find(fn=>fn.name==='loadDashboard')(),
    browser:()=>find(render(),n=>n.type?.name==='LibraryPane').props.browser,
    openWishlist(){const b=this.browser();b.open(b.index.byId.get('@wishlist'));},
    jobEffect:()=>effects.find(fn=>fn.name==='pollJobs')(),
    libraryCountEffect:()=>effects.find(fn=>fn.name==='pollSceneCount')(),
    countEffect:()=>effects.find(fn=>fn.name==='loadCounts')(),
    browseEffect:()=>effects.find(fn=>fn.name==='browseScenes')(),suggested:()=>suggested};
}
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
test('review feedback is immediate and repeated clicks save in order',async()=>{
  const app=interactiveApp();
  const card=()=>app.find(app.render(),app.isSceneCard);
  app.cardControl('Wishlist').onClick();
  assert.equal(card().props.scene.preference,'wishlisted');
  app.cardControl('Ignore').onClick();
  assert.equal(card().props.scene.preference,'ignored');
  await flush();assert.equal(app.calls.length,1);
  app.calls[0].finish();await flush();
  assert.equal(card().props.scene.preference,'ignored');
  assert.equal(app.calls.length,2);assert.equal(app.calls[1].args.preference,'ignored');
  app.calls[1].finish();await flush();assert.equal(card().props.scene.preference,'ignored');
});
test('failed optimistic review restores the saved preference and shows an error',async()=>{
  const app=interactiveApp();const card=()=>app.find(app.render(),app.isSceneCard);
  app.cardControl('Wishlist').onClick();await flush();app.calls[0].finish('Database busy');await flush();
  assert.equal(card().props.scene.preference,'unreviewed');
  assert.ok(app.find(app.render(),n=>n.props?.role==='alert'));
});
test('suggested names distinguish any matching pairing and tag',()=>{
  const app=interactiveApp({filters:{performer:['a','b'],tag:['x','y'],performer_mode:'any',tag_mode:'all'},facets:[{kind:'performer',id:'a',name:'Example A'},{kind:'performer',id:'b',name:'Example B'},{kind:'tag',id:'x',name:'Tag One'},{kind:'tag',id:'y',name:'Tag Two'}]});
  app.find(app.render(),n=>n.type?.name==='ActionsMenu').props.items.find(i=>i.label==='Save view…').run();
  assert.equal(app.find(app.render(),n=>n.type?.name==='NameDialog').props.initialName,'All Sample Artist scenes with any of Example A, Example B tagged Tag One, Tag Two');
});

test('both pagers share page size and offer native presets plus custom',()=>{
  const app=interactiveApp();
  const pager=()=>app.find(app.render(),n=>n.type?.name==='Pagination');
  const topPager=pager();let component=app.find(topPager.type(topPager.props),n=>n.type?.name==='PageSize');assert.equal(component.props.pageSize,20);
  const tree=component.type(component.props);
  const select=app.find(tree,n=>n.type==='select');
  assert.deepEqual(select.children.map(n=>n.props.value),[20,40,60,120,250,500,1000,'custom']);
  select.props.onChange({target:{value:'50'}});
  assert.equal(pager().props.pageSize,50);
  const result=app.render();
  const pagers=[];
  function walk(node){if(!node||typeof node!=='object')return;if(node.type?.name==='Pagination')pagers.push(node);for(const child of (node.children||[]).flat())walk(child);}
  walk(result);assert.equal(pagers.length,2);assert.ok(pagers.every(p=>p.props.pageSize===50));
});

test('cards lazy-load remote images and prefer an existing offline thumbnail',()=>{
  const app=interactiveApp();
  const card=app.find(app.render(),app.isSceneCard);
  const imageFor=scene=>app.find(card.type({...card.props,scene:{...card.props.scene,...scene}}),n=>n.type==='img');
  let image=imageFor({image_url:'https://stashdb.org/images/example'});
  assert.equal(image.props.src,'https://stashdb.org/images/example');
  assert.equal(image.props.loading,'lazy');
  image=imageFor({image_url:'https://stashdb.org/images/example',thumbnail:'source/scene.jpg'});
  assert.equal(image.props.src,'/plugin/stash-completionist/assets/thumbnails/source/scene.jpg');
  assert.equal(imageFor({image_url:'javascript:alert(1)'}),undefined);
});


test('page navigation never fetches picker data and reuses cached scenes',async()=>{
  const app=interactiveApp();
  app.render();app.browseEffect();await flush();
  assert.equal(app.calls[0].args.include_facets,false);
  const result={scenes:[],total:75,counters:{k:0,m:0,n:75}};
  app.calls[0].finish(null,result);await flush();
  let pager=app.find(app.render(),n=>n.type?.name==='Pagination');pager.props.changePage(2);
  app.render();app.browseEffect();await flush();
  assert.equal(app.calls.length,2);assert.equal(app.calls[1].args.include_facets,false);
  app.calls[1].finish(null,result);await flush();
  pager=app.find(app.render(),n=>n.type?.name==='Pagination');pager.props.changePage(1);
  app.render();app.browseEffect();await flush();
  assert.deepEqual(app.calls.map(c=>c.args.op),['browse','browse']);
});

test('jobs stay hidden and idle until needed, with history under library activity',()=>{
  const app=interactiveApp({jobs:[{id:'old',status:'done',kind:'sync'}]});
  const tree=app.render();app.jobEffect();
  assert.equal(app.timers.length,0);
  const jobs=app.find(tree,n=>n.type?.name==='Jobs');
  assert.equal(jobs.type(jobs.props),null);
  assert.equal(app.find(tree,n=>n.type?.name==='Activity'),undefined);
  app.find(tree,n=>n.props?.['aria-label']==='Library activity and recent jobs').props.onClick();
  const dialog=app.find(app.render(),n=>n.type?.name==='Activity');
  const history=app.find(dialog.type(dialog.props),n=>n.props?.recent);
  assert.equal(history.props.jobs[0].id,'old');
});

test('job polling ignores progress, retries a failed read and refreshes on rankings handoff and completion',async()=>{
  const job={id:'one',status:'running',kind:'full',processed:1};
  const app=interactiveApp({jobs:[job],savedView:savedFixture});
  app.render();const cancel=app.jobEffect();
  assert.equal(app.timers.length,1);
  const [{fn,ms}]=app.timers;
  assert.equal(ms,2000);
  let step=fn();app.calls[0].finish(null,[{...job,processed:3}]);await step;
  assert.equal(app.calls.length,1);
  assert.equal(app.find(app.render(),n=>n.type?.name==='Jobs').props.jobs[0].processed,3);
  const rankings={...job,kind:'rankings'};
  step=fn();app.calls[1].finish(null,[rankings]);await flush();
  assert.equal(app.calls[2].args.op,'dashboard');
  app.calls[2].fail(new Error('temporary'));await step;
  step=fn();app.calls[3].finish(null,[rankings]);await flush();
  app.calls[4].finish(null,{...dashboard,jobs:[rankings]});await step;
  cancel();app.render();app.jobEffect();
  const done={...rankings,status:'done'};
  step=app.timers[1].fn();app.calls[5].finish(null,[done]);await flush();
  assert.equal(app.calls[6].args.op,'dashboard');
  app.calls[6].finish(null,{...dashboard,jobs:[done],views:[{...savedFixture,counters:{k:2,m:1,n:5,total:10}}]});await step;
  const view=app.browser().index.byId.get('v');
  assert.ok(view.active);
  assert.equal(view.detail,'2+1/5');
  assert.equal(view.meter.props['aria-label'],'2 available, 1 wishlisted, 2 unreviewed, 5 ignored');
  assert.deepEqual(Array.from(view.meter.children,s=>s.props.style.width),['20%','10%','20%','50%']);
  assert.ok(app.find(app.render(),app.isSceneCard),'keep current cards mounted');
  app.jobEffect();
  assert.equal(app.timers.length,2,'no new timer after the job finishes');
});

test('sync suggestion checks the local Stash count and respects dismissal and unfinished syncs',async()=>{
  const suggestion=app=>app.find(app.render(),n=>n.props?.className==='sc-sync-suggestion');
  const first=interactiveApp();
  assert.ok(suggestion(first));
  first.find(suggestion(first),n=>n.children?.[0]==='Sync now').props.onClick();
  assert.equal(first.calls[0].args.op,'start_job');
  assert.equal(first.calls[0].args.kind,'sync');
  assert.equal(suggestion(interactiveApp({jobs:[{id:'s',kind:'sync',status:'queued'}]})),undefined);
  for(const count of [40,39,41,null]){
    const app=interactiveApp({synced:1,sceneCount:40});
    assert.equal(suggestion(app),undefined);
    app.libraryCountEffect();
    if(count===null)app.calls[0].fail(new Error('offline'));
    else app.calls[0].graphql({findScenes:{count}});
    await flush();
    assert.equal(!!suggestion(app),count!==null&&count!==40);
    if(suggestion(app)){
      app.find(suggestion(app),n=>n.props?.['aria-label']==='Dismiss sync suggestion').props.onClick();
      assert.equal(suggestion(app),undefined);
    }
  }
});


test('sidebar wishlist opens a global browse without tracker-only actions',async()=>{
  const app=interactiveApp();
  app.openWishlist();
  const tree=app.render();
  assert.ok(app.find(tree,n=>n.type==='h1'&&n.children[0]==='Wishlisted'));
  assert.equal(app.find(tree,n=>n.type==='button'&&n.children[0]==='Remove tracker'),undefined);
  app.browseEffect();await flush();
  assert.equal(app.calls.length,1);
  assert.equal(app.calls[0].args.tracker,'@wishlist');
  assert.equal(app.calls[0].args.include_facets,false);
});

test('refreshing after a review keeps the existing scene grid visible',async()=>{
  const app=interactiveApp();app.render();app.browseEffect();await flush();
  const scene={id:'s',source:'source',available:false,preference:'unreviewed',local_ids:[],metadata:{},title:'Test'};
  app.calls[0].finish(null,{scenes:[scene],total:1,counters:{k:0,m:0,n:1},facets:[]});await flush();
  let card=app.find(app.render(),app.isSceneCard);
  app.cardControl('Wishlist').onClick();await flush();app.calls[1].finish();await flush();
  app.render();app.browseEffect();await flush();
  card=app.find(app.render(),app.isSceneCard);
  assert.ok(card,'background reconciliation must not unmount the scene cards');
  assert.equal(card.props.scene.preference,'wishlisted');
  assert.equal(app.find(app.render(),n=>n.props?.role==='status'&&n.children[0]==='Loading scenes…'),undefined);
  app.calls[2].finish(null,{scenes:[{...scene,preference:'wishlisted'}],total:1,counters:{k:0,m:1,n:1},facets:[]});await flush();
  assert.ok(app.find(app.render(),app.isSceneCard));
});


const savedFixture={id:'v',tracker:'t',name:'Saved Test',filters:{performer:[],studio:[],tag:[],performer_mode:'any',tag_mode:'any',studio_descendants:true,search:'',status:'',hide_ignored:false},counters:{k:0,m:0,n:1}};
const startUrl='https://example.com/plugins/stash-completionist?view=v&page=3&pageSize=40';
const dashboard={sources:[],trackers:[{id:'t',name:'Example',complete:true}],views:[savedFixture],jobs:[]};
test('opening the main tab shows the saved collection without a setup prompt',async()=>{
  const app=interactiveApp({startUrl:startUrl.split('?')[0]});
  app.render();app.loadEffect();app.calls[0].finish(null,dashboard);await flush();
  const ready=app.render();
  const pane=app.find(ready,n=>n.type?.name==='LibraryPane'&&!n.props.side);
  const browser=pane.props.browser;
  assert.equal(browser.home,'covers');
  assert.equal(browser.sidebar,'tree');
  assert.equal(browser.index.children.get('people')[0].name,'Example');
  assert.deepEqual(Array.from(browser.index.children.get('saved'),x=>x.name),['Wishlisted','Completed',savedFixture.name]);
  assert.equal(app.find(ready,n=>n.children?.[0]==='+ Add your first tracker'),undefined);
  assert.deepEqual(app.calls.map(c=>c.args.op),['dashboard']);
});
test('slow sidebar counts leave navigation usable and do not reset the selected view',async()=>{
  const app=interactiveApp({startUrl:startUrl.split('?')[0]});
  app.render();app.loadEffect();
  assert.equal(app.calls[0].args.include_counts,false);
  app.calls[0].finish(null,{...dashboard,counts_pending:true});await flush();
  const initial=app.render();app.countEffect();
  assert.deepEqual(app.calls[1].args,{op:'dashboard'});
  assert.ok(app.find(initial,n=>n.children?.[0]==='Loading counts…'));
  const browser=app.find(initial,n=>n.type?.name==='LibraryPane').props.browser;
  browser.config.open(browser.index.byId.get('v'));
  app.render();app.browseEffect();
  assert.equal(app.calls[2].args.tracker,'t');
  app.calls[1].finish(null,{...dashboard,trackers:[{...dashboard.trackers[0],counters:{k:1,m:0,n:7}}]});await flush();
  const ready=app.render();
  assert.ok(app.find(ready,n=>n.type?.name==='EditableTitle'));
  assert.equal(app.find(ready,n=>n.type?.name==='LibraryPane').props.browser.index.byId.get('t').detail,'1/7');
  assert.equal(app.find(ready,n=>n.children?.[0]==='Loading counts…'),undefined);
});
test('opening a saved view retries interrupted reads and restores the requested page',async()=>{
  const app=interactiveApp({startUrl});
  const initial=app.render();
  assert.ok(app.find(initial,n=>n.props?.role==='status'));
  assert.equal(app.find(initial,n=>n.children?.[0]==='+ Add your first tracker'),undefined);
  assert.equal(app.find(initial,n=>n.type?.name==='Jobs'),undefined);
  app.loadEffect();
  assert.equal(app.calls[0].args.op,'dashboard');
  app.calls[0].fail(new TypeError('Network interruption'));await flush();
  app.runTimer();await flush();
  app.calls[1].finish(null,null);await flush();
  app.runTimer();await flush();
  app.calls[2].finish(null,dashboard);await flush();
  const tree=app.render();
  assert.equal(app.find(tree,n=>n.type?.name==='EditableTitle').props.title,savedFixture.name);
  assert.equal(app.find(tree,n=>n.props?.role==='alert'),undefined);
  app.browseEffect();await flush();
  assert.deepEqual(app.calls.map(c=>c.args.op),['dashboard','dashboard','dashboard','browse']);
  const args=app.calls[3].args;
  assert.equal(args.tracker,'t');assert.equal(args.page,3);assert.equal(args.page_size,40);
  assert.deepEqual(args.filters,savedFixture.filters);
});
test('chips and editor open immediately, only the requested picker loads and a failed lookup can retry',async()=>{
  const app=interactiveApp({startUrl});app.render();app.loadEffect();
  app.calls[0].finish(null,{...dashboard,counts_pending:true,filter_names:[['source','tag','a','Example tag']],
    trackers:[{...dashboard.trackers[0],source:'source',kind:'performer'}],
    views:[{...savedFixture,filters:{tag:['a']}}]});await flush();
  const bar=app.bar();
  assert.equal(bar.source.scope.name,'Example');
  assert.equal(bar.rules[0].value[0].name,'Example tag');
  bar.open('tag');
  assert.ok(app.find(app.render(),n=>n.type?.name==='FilterEditor'));
  assert.equal(app.calls.length,1);
  const request=bar.source.lookup('tag','',[],1);
  assert.deepEqual(app.calls[1].args,{op:'facets',tracker:'t',kind:'tag'});
  app.calls[1].finish('Busy');await assert.rejects(request,/Busy/);
  const retry=bar.source.lookup('tag','',[],1);
  const simultaneous=bar.source.lookup('tag','Example',[],1);
  assert.equal(app.calls.length,3);
  app.calls[2].finish(null,[{kind:'tag',id:'a',name:'Example tag'}]);
  assert.equal((await retry).items[0].id,'a');
  assert.equal((await simultaneous).items[0].id,'a');
  await bar.source.lookup('tag','Other',[],1);
  assert.equal(app.calls.length,3);
});
test('failed startup offers an in-place retry and only a successful empty load shows setup',async()=>{
  const app=interactiveApp({startUrl});app.render();app.loadEffect();
  for(let i=0;i<3;i++){
    if(i){app.runTimer();await flush();}
    app.calls[i].finish('Database busy');await flush();
  }
  assert.equal(app.timeouts.size,0);
  const failed=app.render();
  assert.ok(app.find(failed,n=>n.props?.role==='alert'));
  assert.equal(app.find(failed,n=>n.children?.[0]==='+ Add your first tracker'),undefined);
  app.find(failed,n=>n.children?.[0]==='Retry').props.onClick();
  app.render();app.loadEffect();
  app.calls[3].finish(null,{sources:[],trackers:[],views:[],jobs:[]});await flush();
  const ready=app.render();
  assert.ok(app.find(ready,n=>n.children?.[0]==='+ Add your first tracker'));
  assert.equal(app.find(ready,n=>n.props?.role==='alert'),undefined);
});
test('leaving the route cancels pending requests and scheduled retries',async()=>{
  const app=interactiveApp({startUrl});app.render();
  const leave=app.loadEffect();leave();await flush();
  assert.ok(app.calls[0].signal.aborted);
  assert.equal(app.timeouts.size,0);
  const leaveAgain=app.loadEffect();
  app.runTimer();await flush();
  assert.ok(app.calls[1].signal.aborted,'a stuck dashboard read times out');
  assert.equal(app.timeouts.size,1);
  leaveAgain();
  assert.equal(app.timeouts.size,0);
  app.loadEffect();app.calls[2].finish(null,dashboard);await flush();
  assert.ok(app.find(app.render(),n=>n.type?.name==='EditableTitle'));
});
test('scene reads retry without flashing an empty view or applying a stale page',async()=>{
  const app=interactiveApp();app.render();const leave=app.browseEffect();
  app.calls[0].finish(null,{});await flush();
  const tree=app.render();
  assert.ok(app.find(tree,n=>n.children?.[0]==='Loading scenes…'));
  app.runTimer();await flush();
  assert.deepEqual(app.calls[0].args,app.calls[1].args);
  leave();await flush();
  assert.ok(app.calls[1].signal.aborted);
  assert.equal(app.timeouts.size,0);
  assert.equal(app.find(app.render(),n=>n.props?.role==='alert'),undefined);
});
test('a scene error has its own retry and cannot be mistaken for zero results',async()=>{
  const app=interactiveApp();app.render();app.browseEffect();
  for(let i=0;i<3;i++){
    if(i){app.runTimer();await flush();}
    app.calls[i].finish('Database busy');await flush();
  }
  const failed=app.render();
  assert.ok(app.find(failed,n=>n.props?.role==='alert'));
  assert.equal(app.find(failed,n=>n.children?.[0]==='No cached scenes match this view.'),undefined);
  app.find(failed,n=>n.children?.[0]==='Retry').props.onClick();
  app.render();app.browseEffect();
  app.calls[3].finish(null,{scenes:[],total:0,counters:{k:0,m:0,n:0},facets:[]});await flush();
  const ready=app.render();
  assert.equal(app.find(ready,n=>n.props?.role==='alert'),undefined);
  assert.ok(app.find(ready,n=>n.children?.[0]==='No cached scenes match this view.'));
});
test('first tracker setup discovers current sources only when opened',async()=>{
  const app=interactiveApp({startUrl});app.render();app.loadEffect();
  app.calls[0].finish(null,{sources:[],trackers:[],views:[],jobs:[]});await flush();
  app.find(app.render(),n=>n.children?.[0]==='+ Add your first tracker').props.onClick();
  const dialog=()=>{
    const add=app.find(app.render(),n=>n.type?.name==='AddTracker');
    app.effects.length=0;
    return add.type(add.props);
  };
  assert.ok(app.find(dialog(),n=>n.props?.role==='status'));
  for(const effect of app.effects)effect();
  assert.deepEqual(app.calls.map(c=>c.args.op),['dashboard','sources']);
  app.calls[1].finish(null,[{id:'fresh',name:'New source'}]);await flush();
  assert.equal(app.find(dialog(),n=>n.props?.['aria-label']==='StashBox source').props.value,'fresh');
});

test('Save updates the active view while Save as omits its ID',async()=>{
  const app=interactiveApp({savedView:savedFixture,filters:{search:'edited'}});
  let menu=app.find(app.render(),n=>n.type?.name==='ActionsMenu');
  assert.equal(app.find(app.render(),n=>n.type==='button'&&n.children[0]==='Save').props.disabled,false);
  app.find(app.render(),n=>n.type==='button'&&n.children[0]==='Save').props.onClick();await flush();
  assert.equal(app.calls[0].args.id,'v');assert.equal(app.calls[0].args.filters.search,'edited');
  const copy=interactiveApp({savedView:{...savedFixture,folder:'nested'},filters:{search:'edited'},
    folders:[{id:'root',name:'Collection'},{id:'nested',name:'Recent',parent:'root'}]});
  menu=copy.find(copy.render(),n=>n.type?.name==='ActionsMenu');
  menu.props.items.find(i=>i.label==='Save as…').run();
  const dialog=copy.find(copy.render(),n=>n.type?.name==='NameDialog');
  assert.equal(dialog.props.initialFolder,'nested');
  dialog.props.submit('New copy');await flush();
  assert.equal(copy.calls[0].args.folder,'nested');
  assert.equal(copy.calls[0].args.id,undefined);assert.equal(copy.calls[0].args.name,'New copy');
});
test('leaving an edited saved view requires a discard or save decision',()=>{
  const app=interactiveApp({savedView:savedFixture,filters:{search:'edited'}});
  app.openWishlist();
  let tree=app.render();assert.ok(app.find(tree,n=>n.type?.name==='FilterDialog'&&n.props.title==='Unsaved changes'));
  assert.ok(app.find(tree,n=>n.type?.name==='EditableTitle'));
  app.find(tree,n=>n.type==='button'&&n.children[0]==='Keep editing').props.onClick();
  assert.equal(app.find(app.render(),n=>n.type?.name==='FilterDialog'&&n.props.title==='Unsaved changes'),undefined);
  app.openWishlist();
  app.find(app.render(),n=>n.type==='button'&&n.children[0]==='Discard changes').props.onClick();
  assert.ok(app.find(app.render(),n=>n.type==='h1'&&n.children[0]==='Wishlisted'));
});
test('inline rename persists immediately without marking a clean view dirty',async()=>{
  const app=interactiveApp({savedView:savedFixture,filters:savedFixture.filters});
  const header=()=>app.find(app.render(),n=>n.type?.name==='EditableTitle').props;
  const done=header().rename('Renamed');
  assert.equal(app.calls.length,1);
  assert.deepEqual(app.calls[0].args,{op:'rename_view',id:'v',name:'Renamed'});
  app.calls[0].finish(null,{ok:true});await done;
  assert.equal(header().title,'Renamed');
  assert.equal(app.browser().config.pageTitle,'Renamed');
  assert.equal(app.browser().index.byId.get('v').name,'Renamed');
  assert.equal(app.find(app.render(),n=>n.props?.className==='vf-unsaved'),undefined);
  assert.ok(app.find(app.render(),n=>n.type==='button'&&n.children[0]==='Save').props.disabled);
  assert.equal(app.calls.length,1,'renaming should not reload the scene list or dashboard');
});

test('header and library renames leave pending filters for a separate Save',async()=>{
  for(const fromBrowser of [false,true]){
    const app=interactiveApp({savedView:savedFixture,filters:{search:'edited'}});
    const done=fromBrowser?app.browser().config.change('rename',{id:'v',name:'Renamed'}):
      app.find(app.render(),n=>n.type?.name==='EditableTitle').props.rename('Renamed');
    assert.deepEqual(app.calls[0].args,{op:'rename_view',id:'v',name:'Renamed'});
    app.calls[0].finish(null,{ok:true});await done;
    assert.ok(app.find(app.render(),n=>n.props?.className==='vf-unsaved'));
    app.find(app.render(),n=>n.type==='button'&&n.children[0]==='Save').props.onClick();
    assert.equal(app.calls[1].args.op,'save_view');
    assert.equal(app.calls[1].args.name,'Renamed');
    assert.equal(app.calls[1].args.filters.search,'edited');
  }
});

test('a failed rename shows an error and keeps the existing name',async()=>{
  const app=interactiveApp({savedView:savedFixture,filters:savedFixture.filters});
  const done=app.find(app.render(),n=>n.type?.name==='EditableTitle').props.rename('Cannot save');
  app.calls[0].finish('Save failed');await done;
  assert.equal(app.browser().config.pageTitle,savedFixture.name);
  assert.equal(app.find(app.render(),n=>n.props?.role==='alert').children[0],'Save failed');
  assert.equal(app.find(app.render(),n=>n.props?.className==='vf-unsaved'),undefined);
});


test('sort controls expose cached fields and send independent direction',async()=>{
  const app=interactiveApp();let tree=app.render();
  assert.equal(app.find(tree,n=>n.props?.placeholder==='Search cached scenes…'),undefined);
  const select=app.find(tree,n=>n.props?.['aria-label']==='Sort scenes by');
  assert.deepEqual(Array.from(select.children,n=>n.props.value),['date','title','created','updated','duration','popularity','trending']);
  select.props.onChange({target:{value:'duration'}});
  tree=app.render();
  app.find(tree,n=>n.props?.['aria-label']==='Sort descending; reverse direction').props.onClick();
  app.render();app.browseEffect();await flush();
  assert.equal(app.calls[0].args.sort,'duration');assert.equal(app.calls[0].args.direction,'asc');
});

test('studio branches expand, edited subtrees save explicit IDs and exclusions',async()=>{
  const facets=[{kind:'studio',id:'parent',name:'Parent'},{kind:'studio',id:'a',name:'Child A',parent_id:'parent'},{kind:'studio',id:'b',name:'Child B',parent_id:'parent'},{kind:'studio',id:'g',name:'Grandchild',parent_id:'a'}];
  const app=interactiveApp({facets,filters:{studio:['parent'],studio_descendants:true}});
  const {rules,source,apply}=app.bar();
  const tree=(await source.lookup('studio','',[],1)).tree;
  assert.deepEqual(Array.from(rules[0].value,i=>i.id),['parent']);
  const expanded=source.expandStudio(rules[0],tree);
  assert.deepEqual(Array.from(expanded.value,i=>i.id).sort(),['a','b','g','parent']);
  assert.deepEqual(Array.from(tree.branch('a')),['a','g']);
  const children=tree.branch('a');
  const next={...rules[0],value:expanded.value.filter(x=>!children.includes(x.id)),exclude:expanded.value.filter(x=>children.includes(x.id))};
  apply([next]);
  app.render();app.browseEffect();await flush();
  const f=app.calls[0].args.filters;
  assert.equal(f.studio_descendants,false);
  assert.deepEqual(Array.from(f.studio).sort(),['b','parent']);
  assert.deepEqual(Array.from(f.studio_exclude),['a','g']);
});
test('editing another rule preserves legacy studio subtree membership',()=>{
  const app=interactiveApp({filters:{studio:['p'],studio_descendants:true},facets:[{kind:'studio',id:'p',name:'Parent'},{kind:'studio',id:'c',name:'Child',parent_id:'p'}]});
  const bar=app.bar();
  bar.apply([...bar.rules,{field:'title',op:'INCLUDES',value:'Example'}]);
  app.render();app.browseEffect();
  assert.equal(app.calls[0].args.filters.studio_descendants,true);
  assert.deepEqual(Array.from(app.calls[0].args.filters.studio),['p']);
});

test('bottom pagination omits count and page size while top retains both',()=>{
  const app=interactiveApp();const tree=app.render();
  const bottom=app.find(tree,n=>n.type?.name==='Pagination'&&n.props.compact);
  const top=app.find(tree,n=>n.type?.name==='Pagination'&&!n.props.compact);
  assert.ok(bottom);assert.ok(top);
  const lower=bottom.type(bottom.props),upper=top.type(top.props);
  assert.equal(app.find(lower,n=>n.props?.['aria-label']==='Scenes per page'),undefined);
  assert.equal(app.find(lower,n=>n.props?.className==='sc-scene-count'),undefined);
  assert.ok(app.find(upper,n=>n.type==='strong'&&n.props?.className==='sc-scene-count'));
  assert.ok(app.find(upper,n=>n.type?.name==='PageSize'));
});

test('shared filters show supported fields and hide ignored by default',()=>{
  const app=interactiveApp();
  assert.deepEqual(Array.from(app.bar().source.fields,f=>f.key).sort(),['date','performer','studio','tag','title']);
  assert.equal(app.find(app.render(),n=>n.props?.['aria-label']==='Show ignored').props['aria-pressed'],false);
});
test('chip opens the selected rule, cancel leaves the tracker and results untouched',()=>{
  const app=interactiveApp({filters:{search:'Festival'}});
  app.bar().open('title');
  const editor=app.find(app.render(),n=>n.type?.name==='FilterEditor');
  assert.equal(editor.props.focus,'title');
  assert.equal(editor.props.rules[0].value,'Festival');
  editor.props.close();
  assert.equal(app.calls.length,0);
  assert.equal(app.bar().rules[0].value,'Festival');
});

test('status icon toggles combine independently and are sent to browse',async()=>{
  const app=interactiveApp();let tree=app.render();
  assert.equal(app.find(tree,n=>n.props?.['aria-label']==='Scene status'),undefined);
  assert.equal(app.find(tree,n=>n.props?.id==='sc-hide-ignored'),undefined);
  app.find(tree,n=>n.props?.['aria-label']==='Show available').props.onClick();tree=app.render();
  app.find(tree,n=>n.props?.['aria-label']==='Show ignored').props.onClick();tree=app.render();
  assert.equal(app.find(tree,n=>n.props?.['aria-label']==='Show available').props['aria-pressed'],false);
  app.browseEffect();await flush();
  assert.deepEqual(Array.from(app.calls[0].args.filters.statuses).sort(),['ignored','unreviewed','wishlisted']);
});

test('scene details show cached metadata, tag pills and a safe remote link',()=>{
  const app=interactiveApp();const card=app.find(app.render(),app.isSceneCard);
  app.cardControl('Scene details').onClick();const detail=app.find(app.render(),n=>n.type?.name==='Details');
  const scene={id:'remote-id',title:'Example',date:'2020-01-01',local_ids:[],metadata:{code:'ABC123',duration:3661,details:'Description text',performers:[{performer:{id:'p',name:'Person',gender:'FEMALE'}}],tags:[{id:'t',name:'Example tag'}],urls:[{url:'https://studio.example/scene'}]}};
  const tree=detail.type({scene,source:{endpoint:'https://stashdb.org/graphql',name:'StashDB'},close:()=>{}});
  assert.equal(tree.props.iconClose,true);
  assert.ok(app.find(tree,n=>n.type==='h4'&&n.children[0]==='Description:'));
  assert.ok(app.find(tree,n=>n.type?.name==='GenderIcon'&&n.props.gender==='FEMALE'));
  assert.ok(app.find(tree,n=>n.props?.className==='sc-tag-pill'));
  assert.ok(app.find(tree,n=>n.type==='strong'&&n.children[0]==='1:01:01'));
  assert.ok(app.find(tree,n=>n.type==='strong'&&n.children[0]==='ABC123'));
  assert.ok(app.find(tree,n=>n.props?.href==='https://stashdb.org/scenes/remote-id'));
});


test('performer suggestion gender shortcuts narrow results without editing rules',async()=>{
  const facets=[{kind:'performer',id:'f',name:'Female performer',gender:'FEMALE'},{kind:'performer',id:'m',name:'Male performer',gender:'MALE'},{kind:'performer',id:'u',name:'Unknown performer',gender:null}];
  const app=interactiveApp({facets,filters:{performer:['f']}});
  const search=async hidden=>Array.from((await app.bar().source.lookup('performer','',hidden,1)).items,x=>x.id);
  assert.deepEqual(await search(['FEMALE']),['m','u']);
  assert.deepEqual(await search(['FEMALE','UNKNOWN']),['m']);
  assert.deepEqual(await search(app.bar().source.genders),[]);
  assert.deepEqual(await search([]),['f','m','u']);
  assert.equal(app.bar().rules[0].value[0].id,'f');
});
test('Any and All selections survive preview and apply with statuses unchanged',async()=>{
  const app=interactiveApp({filters:{statuses:['wishlisted'],performer:['1','2'],tag:['t','z']}});
  const {source,rules,apply}=app.bar();
  const next=rules.map(r=>({...r,op:'all'}));
  const result=source.preview(next,new AbortController().signal);
  assert.equal(app.calls[0].args.op,'match_count');
  assert.equal(app.bar().rules[0].op,'any');
  app.calls[0].finish(null,{count:3});assert.equal(await result,3);
  apply(next);app.render();app.browseEffect();
  const f=app.calls[1].args.filters;
  assert.deepEqual(f,app.calls[0].args.filters);
  assert.equal(f.performer_mode,'all');assert.equal(f.tag_mode,'all');
  assert.deepEqual(f.statuses,['wishlisted']);
});
test('reverting edited filters restores the original criteria and clean state',()=>{
  const app=interactiveApp({savedView:savedFixture,filters:{search:'changed'}});
  const menu=app.find(app.render(),n=>n.type?.name==='ActionsMenu');
  menu.props.items.find(i=>i.label==='Revert changes').run();
  assert.equal(app.bar().rules.length,0);
  assert.equal(app.find(app.render(),n=>n.props?.className==='vf-unsaved'),undefined);
  assert.equal(app.calls.length,0);
});

test('selection controls appear only after selecting and clear with the cross',()=>{
  const app=interactiveApp();let tree=app.render();
  assert.equal(app.find(tree,n=>n.props?.className==='sc-selection-count'),undefined);
  assert.equal(app.find(tree,n=>n.props?.['aria-label']==='Wishlist selected'),undefined);
  app.cardControl('Select Test').onChange();tree=app.render();
  assert.ok(app.find(tree,n=>n.props?.className==='sc-selection-count'));
  assert.ok(app.find(tree,n=>n.props?.['aria-label']==='Wishlist selected'));
  app.find(tree,n=>n.props?.['aria-label']==='Deselect all').props.onClick();tree=app.render();
  assert.equal(app.find(tree,n=>n.props?.className==='sc-selection-count'),undefined);
});


test('selection mode keeps filter row, hides statuses and retains selection across pages',()=>{
  const app=interactiveApp();let tree=app.render();
  app.cardControl('Select Test').onChange();tree=app.render();
  assert.ok(app.find(tree,n=>n.props?.className==='sc-filters'));
  assert.equal(app.find(tree,n=>n.type?.name==='PageSize'),undefined);
  assert.equal(app.find(tree,n=>n.props?.className==='sc-status-toggles'),undefined);
  app.find(tree,n=>n.type?.name==='Pagination').props.changePage(2);tree=app.render();
  assert.ok(app.find(tree,n=>n.props?.className==='sc-selection-count'));
  assert.equal(app.find(tree,app.isSceneCard).props.selected,true);
});


test('completion segments include ignored at the right and use total catalog size',()=>{
  const app=interactiveApp();const component=app.find(app.render(),n=>n.type?.name==='CompletionBar');
  const tree=component.type({c:{k:4,m:2,n:8,total:10}});
  assert.deepEqual(Array.from(tree.children[0].children,n=>n.props['aria-label']),['4 available','2 wishlisted','2 unreviewed','2 ignored']);
  assert.equal(tree.children[0].children[0].props.style.width,'40%');
  assert.equal(component.type({c:{k:0,m:0,n:0,total:0}}).children[0].children.length,4);
});

test('URL navigation restores saved views, tracker pages and rejects stale IDs',()=>{
  const context={window:{PluginApi:{React:{Component:class{},memo:f=>f},register:{route(){}},patch:{before(){}}}},URL};
  runInNewContext(source, context);
  const {restoreNavigation: restore} = context.pluginTests;
  const state={trackers:[{id:'t'}],views:[{id:'v',tracker:'t',filters:{tag:['tag']}}]};
  let nav=restore('https://example.com/plugins/stash-completionist?tracker=wrong&view=v&page=3',state);
  assert.equal(nav.tracker,'t');assert.equal(nav.view.id,'v');assert.equal(nav.page,3);assert.equal(nav.pageSize,20);
  assert.equal(restore('https://example.com/?tracker=t&pageSize=120',state,40).pageSize,120);
  assert.equal(restore('https://example.com/?tracker=t&pageSize=invalid',state,40).pageSize,40);
  nav=restore('https://example.com/?tracker=t&page=-2',state);assert.equal(nav.page,1);
  nav=restore('https://example.com/?tracker=deleted&view=deleted&page=4',state);assert.equal(nav.tracker,'');assert.equal(nav.page,1);
  nav=restore('https://example.com/?tracker=%40wishlist&page=2',state);assert.equal(nav.tracker,'@wishlist');assert.equal(nav.page,2);
});


test('editor picker has gender shortcuts that preserve keyboard focus',()=>{
  const app=interactiveApp();
  let selected=[];
  const ctx={window:{PluginApi:{React:{Component:class{},memo:f=>f,createElement:(type,props,...children)=>({type,props,children})},register:{route(){}},patch:{before(){}}}}};
  runInNewContext(source, ctx);
  const control=label=>app.find(ctx.pluginTests.PickerGenders({genders:['FEMALE','MALE'],excluded:selected,setExcluded:v=>selected=v}),n=>n.props?.['aria-label']===label);
  assert.equal(control('Enable all genders').props.disabled,true);
  for(const label of ['Disable all genders','Enable all genders']){
    let prevented=false;
    control(label).props.onMouseDown({preventDefault:()=>{prevented=true;}});
    assert.equal(prevented,true);
    control(label).props.onClick();
    assert.equal(control(label).props.disabled,true);
  }
  assert.equal(selected.length,0);
});

test('folders collapse, show breadcrumb, and support drag drop and Move dialog',async()=>{
  const view={...savedFixture,folder:'folder'};
  const app=interactiveApp({savedView:view,folders:[{id:'folder',name:'Favorites'}]});let tree=app.render();
  assert.ok(app.find(tree,n=>n.type==='button'&&n.children[0]==='Favorites'));
  const browser=()=>app.find(app.render(),n=>n.type?.name==='LibraryPane').props.browser;
  const menu=app.find(tree,n=>n.type?.name==='ActionsMenu'&&n.props.items.some(i=>i.label==='Move…'));
  menu.props.items.find(i=>i.label==='Move…').run();
  assert.equal(browser().dialog.action,'move');
  assert.deepEqual([...browser().dialog.ids],['v']);
  const item=browser().index.byId.get('v');
  browser().move([item],'saved','');await flush();
  assert.deepEqual(app.calls[0].args,{op:'move_items',folder:'',views:['v'],folders:[],kind:'saved'});
  app.calls[0].finish(null,{folders:[{id:'folder',name:'Favorites'}],locations:{}});await flush();
  browser().fold(['folder'],true);
  assert.ok(browser().folded.has('folder'));
  let transferred;
  const b=browser();
  b.startDrag({dataTransfer:{setData:(type,value)=>{transferred=value;}}},b.index.byId.get('v'));
  assert.equal(transferred,'v');
  b.drop('saved','folder').onDrop({preventDefault:()=>{}});await flush();
  assert.equal(app.calls[1].args.folder,'folder');
  app.calls[1].finish(null,{folders:[{id:'folder',name:'Favorites'}],locations:{v:'folder'}});await flush();
  assert.equal(browser().index.byId.get('v').parent,'folder');
  assert.ok(!browser().folded.has('folder'));
});


test('large catalogs only render picker pages and search across all entries',async()=>{
  const facets=Array.from({length:2000},(_,i)=>({kind:i%2?'tag':'studio',id:String(i),name:'Item '+i}));
  const app=interactiveApp({facets});
  const {source}=app.bar();
  const first=await source.lookup('tag','',[],1);
  assert.equal(first.more,true);
  assert.equal(first.items.length,80);
  assert.equal(first.items[0].id,'1');
  const last=await source.lookup('tag','Item 1999',[],1);
  assert.equal(last.items.length,1);
  assert.equal(last.items[0].id,'1999');
  assert.equal((await source.lookup('tag','',[],1)).items[0].id,'1');
});

test('opening a Completed link preserves its breadcrumb and uses the real parent for Save as',()=>{
  const savedView={...savedFixture,folder:'real',counters:{k:1,m:0,n:1}};
  const app=interactiveApp({savedView,folders:[{id:'real',name:'Original'}]});
  const b=app.browser();
  b.open(b.index.children.get('completed')[0],'completed');
  assert.equal(app.browser().here('saved'),'completed');
  const menu=app.find(app.render(),n=>n.type?.name==='ActionsMenu');
  menu.props.items.find(item=>item.label==='Save as…').run();
  const dialog=app.find(app.render(),n=>n.type?.name==='NameDialog');
  assert.equal(dialog.props.initialFolder,'real');
  dialog.props.submit('Copy');
  assert.equal(app.calls[0].args.folder,'real');
});

test('Add view creates in the current folder and opens without waiting for counts',async()=>{
  const app=interactiveApp({savedView:{...savedFixture,folder:'nested'},filters:savedFixture.filters,
    folders:[{id:'nested',name:'New releases'}]});
  app.browser().createView('saved');
  const dialog=app.find(app.render(),n=>n.type?.name==='FilterEditor');
  assert.equal(dialog.props.create.folder,'nested');
  assert.equal(dialog.props.source.scope.name,'Sample Artist');
  const next=[{field:'tag',op:'any',value:[{id:'a',name:'Live'}]}];
  const title=dialog.props.source.suggest(next);
  assert.equal(title,'All Sample Artist scenes tagged Live');
  const create=dialog.props.create.submit(title,'nested',next);
  assert.equal(app.calls.length,1);
  const write=app.calls[0];
  assert.equal(write.args.op,'save_view');
  assert.equal(write.args.id,undefined);
  assert.equal(write.args.tracker,'t');
  assert.equal(write.args.folder,'nested');
  assert.deepEqual(write.args.filters.tag,['a']);
  write.finish(null,{id:'created'});await create;
  assert.equal(app.browser().config.pageTitle,title);
  assert.ok(app.browser().index.byId.get('created').active);
  assert.equal(app.bar().rules[0].value[0].name,'Live');
  assert.equal(app.calls.length,1);
  assert.equal(app.find(app.render(),n=>n.type?.name==='FilterEditor'),undefined);
});

test('a suggested title alone can be applied, reverted and saved on a view', () => {
  const app = interactiveApp({ savedView: savedFixture, filters: savedFixture.filters });
  const { rules, source } = app.bar();
  const title = source.suggest(rules);
  app.bar().apply(rules, title);
  assert.equal(app.browser().config.pageTitle, title);
  assert.ok(app.find(app.render(), n => n.props?.className === 'vf-unsaved'));
  const menu = app.find(app.render(), n => n.type?.name === 'ActionsMenu');
  menu.props.items.find(i => i.label === 'Revert changes').run();
  assert.equal(app.browser().config.pageTitle, savedFixture.name);
  app.bar().apply(rules, title);
  assert.equal(app.calls.length, 0);
  app.find(app.render(), n => n.type === 'button' && n.children[0] === 'Save').props.onClick();
  assert.equal(app.calls[0].args.id, savedFixture.id);
  assert.equal(app.calls[0].args.name, title);
});

test('accepting a new title stages it with filter changes and revert restores both',()=>{
  const app=interactiveApp({savedView:savedFixture,filters:savedFixture.filters});
  const rules=[{field:'title',op:'INCLUDES',value:'Festival'}];
  const title=app.bar().source.suggest(rules);
  app.bar().apply(rules,title);
  assert.equal(app.calls.length,0);
  assert.equal(app.browser().config.pageTitle,title);
  app.find(app.render(),n=>n.type?.name==='ActionsMenu').props.items.find(i=>i.label==='Revert changes').run();
  assert.equal(app.browser().config.pageTitle,savedFixture.name);
  assert.equal(app.find(app.render(),n=>n.props?.className==='vf-unsaved'),undefined);
  app.bar().apply(rules,title);
  app.find(app.render(),n=>n.type==='button'&&n.children[0]==='Save').props.onClick();
  assert.equal(app.calls[0].args.name,title);
  assert.equal(app.calls[0].args.filters.search,'Festival');
});
