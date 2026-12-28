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
    useEffect: () => {}, useLayoutEffect: () => {}, useRef: value => ({current:value})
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

function interactiveApp({filters,facets=[],savedView,folders=[],startUrl,jobs=[],synced=null,sceneCount=null,latest=null,localStorage}={}) {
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
      if(!startUrl&&index===0)value={filter_names:facets.map(x=>['source',x.kind,x.id,x.name]),sources:[],trackers:[{id:'t',source:'source',name:'Sample Artist',kind:'performer',complete:true,counters:{k:0,m:0,n:1}}],views:savedView?[savedView]:[],folders,jobs,library_synced:synced,library_scene_count:sceneCount,library_latest:latest};
      if(!startUrl&&index===2&&savedView)value=savedView.id;
      if(!startUrl&&index===1)value='t';
      if(value?.performer_mode&&filters)value={...value,...filters};
      if(!startUrl&&value?.scenes)value={scenes:[{id:'s',source:'source',available:false,preference:'unreviewed',local_ids:[],metadata:{},title:'Test'}],total:1,counters:{k:0,m:0,n:1}};
      values[index]=value;
    }return [values[index],update=>{values[index]=typeof update==='function'?update(values[index]):update;}];},
    useRef:initial=>{const index=cursor++;if(!(index in values))values[index]={current:initial};return values[index];},useEffect:(fn)=>effects.push(fn),useLayoutEffect:(fn)=>effects.push(fn)};
  let suggested;
  const api={React,register:{route:(path,component)=>app=component},patch:{before:()=>{}},
    libraries:{FontAwesomeSolid:{faCog:'stash-cog'},ReactFontAwesome:{FontAwesomeIcon:'stash-icon'}}};
  const ctx={localStorage,window:{PluginApi:api,location:startUrl&&new URL(startUrl),addEventListener(){},removeEventListener(){}},console,URL,URLSearchParams,AbortController,queueMicrotask,document:{visibilityState:'visible'},setInterval:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearInterval:()=>{},
    prompt:(label,initial)=>{suggested=initial;return null;},setTimeout:(fn,ms)=>{timeouts.set(fn,ms);return fn;},clearTimeout:fn=>timeouts.delete(fn),
    fetch:(url,options)=>new Promise((resolve,reject)=>{
      const {signal}=options;
      const {variables,query}=JSON.parse(options.body);
      const request=variables.args;
      if(facets.length && request?.op==='facets'){
        resolve({ok:true,json:async()=>({data:{runPluginOperation:facets.filter(x=>x.kind===request.kind)}})});
        return;
      }
      signal?.addEventListener('abort',()=>reject(signal.reason));
      calls.push({args:request,url,query,variables,signal,fail:reject,graphql:data=>resolve({ok:true,json:async()=>({data})}),finish:(error,data={changed:1})=>resolve({ok:true,json:async()=>({data:{runPluginOperation:error?{error}:data}})})});
    })};
  runInNewContext(source,ctx);
  const {CollectionHeader, SceneResults, SceneListControls, GroupedGrid, ViewDialogs, LibrarySidebar, LibraryDialogs,
    Breadcrumbs, ViewActions, LeaveDialog} = ctx.pluginTests;
  for (const section of [CollectionHeader, SceneResults, SceneListControls, ctx.pluginTests.StatusToggles, GroupedGrid, ViewDialogs, LibrarySidebar, LibraryDialogs,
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

test('the scene list always scrolls without page controls or a display setting', () => {
  const app = interactiveApp();
  assert.equal(app.find(app.render(), n => n.type?.name === 'Pagination' || n.props?.['aria-label'] === 'Scenes per page'), undefined);
  app.find(app.render(), n => n.props?.['aria-label'] === 'Completionist settings').props.onClick();
  app.find(settingsPane(app), n => n.children?.includes('Display')).props.onClick();
  assert.equal(app.find(settingsPane(app), n => n.children?.includes('Endless scrolling')), undefined);
  assert.ok(app.find(settingsPane(app), n => n.children?.includes('Show percentages by default')));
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


test('scrolling fetches the next batch without picker data or any prior scenes', async () => {
  const app = interactiveApp();
  const scene = app.find(app.render(), app.isSceneCard).props.scene;
  app.browseEffect();
  const size = app.calls[0].args.page_size;
  const scenes = Array.from({ length: size }, (_, i) => ({ ...scene, id: String(i) }));
  app.calls[0].finish(null, { scenes, total: size + 10, counters: { k: 0, m: 0, n: size + 10 } });
  await flush();
  nextBatch(app)();
  assert.deepEqual(app.calls.map(c => [c.args.op, c.args.page, c.args.page_size, c.args.include_facets]),
    [['browse', 1, size, false], ['browse', 2, size, false]]);
});

test('the Stash gear opens settings and library activity shows history and sync controls inline',()=>{
  const app=interactiveApp({jobs:[{id:'old',status:'done',kind:'sync'}]});
  const tree=app.render();app.jobEffect();
  assert.equal(app.timers.length,0);
  const jobs=app.find(tree,n=>n.type?.name==='Jobs');
  assert.equal(jobs.type(jobs.props),null);
  assert.equal(app.find(tree,n=>n.type?.name==='Activity'),undefined);
  assert.equal(app.find(tree,n=>n.props?.['aria-label']==='Library activity and recent jobs'),undefined);
  const gear=app.find(tree,n=>n.props?.['aria-label']==='Completionist settings');
  const icon=gear.children[0].type();
  assert.equal(icon.type,'stash-icon');
  assert.equal(icon.props.icon,'stash-cog');
  gear.props.onClick();
  const settings=settingsPane(app);
  app.find(settings,n=>n.children?.includes('Library activity')).props.onClick();
  const activity=section(app,'Activity');
  assert.equal(activity.type,'div');
  assert.ok(app.find(settingsPane(app),n=>n.props?.['aria-current']==='page' && n.children.includes('Library activity')));
  const history=app.find(activity,n=>n.props?.recent);
  assert.equal(history.props.jobs[0].id,'old');
  app.find(activity,n=>n.children?.includes('Sync now')).props.onClick();
  assert.equal(app.calls[0].args.kind,'sync');
  assert.ok(section(app,'Activity'));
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
  assert.ok(first.find(suggestion(first), n => n.children?.includes('Sync your library to see which scenes you already have.')));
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

test('Explore uses the same first-sync prompt as the tracker and hides it after sync', () => {
  for (const synced of [null, 1]) {
    const app = interactiveApp({synced});
    const b = app.browser();
    b.open(b.index.byId.get('@latest'));
    const tree = app.render();
    assert.ok(app.find(tree, n => n.type?.name === 'Explorer'));
    const prompt = app.find(tree, n => n.props?.className === 'sc-sync-suggestion');
    assert.equal(!!prompt, !synced);
    if (prompt) assert.ok(app.find(prompt, n => n.children?.includes('Sync now')));
  }
});

test('Refresh offers only tracker actions and hides the dropdown for combined lists', () => {
  const app = interactiveApp();
  function refresh() {
    const node = app.find(app.render(), n => n.type?.name === 'Refresh');
    return node.type(node.props);
  }
  const options = () => app.find(refresh(), n => n.props?.['aria-label'] === 'Refresh options');
  options().props.onClick();
  const panel = app.find(refresh(), n => n.props?.className === 'sc-refresh-panel');
  assert.deepEqual(panel.children.map(n => n.children[0]), [
    'Update popularity and trending', 'Rebuild full catalog',
  ]);
  app.openWishlist();
  assert.equal(options(), undefined);
  assert.ok(app.find(refresh(), n => n.props?.['aria-label'] === 'Refresh'));
});

test('tracker links use native Stash IDs and only link local profiles when matched', () => {
  const app = interactiveApp();
  const node = app.find(app.render(), n => n.type?.name === 'TrackerLinks');
  const source = { name:'Example', endpoint:'https://test.example/catalog/graphql/' };
  for (const kind of ['performer', 'studio']) {
    const tracker = { name:'Example artist', kind, remote_id:'fictional', local_id:'42' };
    const links = node.type({tracker, source});
    const pill = app.find(links, n => n.props?.className === 'stash-id-pill');
    assert.equal(pill.props['data-endpoint'], 'Example');
    const remote = app.find(pill,n=>n.type==='a');
    assert.equal(remote.props.href, 'https://test.example/catalog/'+kind+'s/fictional');
    assert.equal(remote.props.rel, 'noopener noreferrer');
    assert.equal(remote.children[0], 'fictional');
    const localLink = n => n.children?.includes('Open in Stash');
    assert.equal(app.find(links, localLink).props.href, '/'+kind+'s/42');
    assert.equal(app.find(node.type({tracker:{...tracker, local_id:''},source}), localLink), undefined);
  }
});

test('Display remembers multiple default trending genders and allows returning to all', () => {
  const memory = new Map();
  const localStorage = { getItem: k => memory.get(k), setItem: (k,v) => memory.set(k,v) };
  function display() {
    const app = interactiveApp({localStorage});
    app.find(app.render(), n => n.props?.['aria-label'] === 'Completionist settings').props.onClick();
    app.find(settingsPane(app), n => n.children?.includes('Display')).props.onClick();
    return app.find(settingsPane(app), n => n.props?.labelPrefix === 'Default performer').props;
  }
  assert.deepEqual([...display().selected], []);
  display().onChange(['FEMALE','NON_BINARY']);
  assert.deepEqual([...display().selected], ['FEMALE','NON_BINARY']);
  display().onChange([]);
  assert.deepEqual([...display().selected], []);
});

test('a later Stash edit suggests syncing even when the scene count stays the same',async()=>{
  const app=interactiveApp({synced:3,sceneCount:40,latest:'2026-01-01T12:00:00Z'});
  app.render(); app.libraryCountEffect();
  app.calls[0].graphql({findScenes:{count:40,scenes:[{updated_at:'2026-01-02T12:00:00Z'}]}});
  await flush();
  assert.ok(app.find(app.render(),n=>n.props?.className==='sc-sync-suggestion'));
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

test('New from Trackers starts with all missing releases and includes unreleased scenes on demand',async()=>{
  const app=interactiveApp();
  const b=app.browser();
  b.open(b.index.byId.get('@recent'));
  const tree=app.render();
  assert.ok(app.find(tree,n=>n.type==='h1'&&n.children[0]==='New from Trackers'));
  app.browseEffect();
  assert.equal(app.calls[0].args.tracker,'@recent');
  assert.equal(app.calls[0].args.filters.releases,'released');
  assert.deepEqual(app.calls[0].args.filters.statuses,['unreviewed','wishlisted']);
  assert.equal(app.calls[0].args.sort,'date');
  const scene={id:'s',source:'source',available:false,preference:'unreviewed',local_ids:[],metadata:{},title:'Demo'};
  app.calls[0].finish(null,{scenes:[scene],total:1,counters:{k:0,m:0,n:1}});
  await flush();
  app.cardControl('Wishlist').onClick();
  await flush();
  assert.deepEqual(app.calls[1].args.items,[{source:'source',id:'s'}]);
  const toggle = () => app.find(app.render(),n=>n.props?.['aria-label']==='Show unreleased scenes').props;
  assert.equal(app.find(tree,n=>n.props?.['aria-label']==='Date range'),undefined);
  assert.equal(toggle()['aria-pressed'],false);
  toggle().onClick();
  const select=app.find(app.render(),n=>n.props?.['aria-label']==='Sort scenes by');
  assert.deepEqual(Array.from(select.children,n=>n.props.value),['date','created']);
  select.props.onChange({target:{value:'created'}});
  assert.equal(toggle()['aria-pressed'],true);
  app.browseEffect();
  assert.equal(app.calls[2].args.filters.releases,'all');
  assert.equal(app.calls[2].args.sort,'created');
  toggle().onClick();
  app.render();app.browseEffect();
  assert.equal(app.calls[3].args.filters.releases,'released');
  assert.equal(app.calls[3].args.sort,'created');
});

async function firstRun(boxes,seen=false) {
  const values=new Map();
  if(seen)values.set('stash-completionist.browser.welcome','done');
  const app=interactiveApp({startUrl:'https://example.com/plugins/stash-completionist',localStorage:{
    getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)
  }});
  app.render(); app.loadEffect();
  app.calls[0].finish(null,{sources:[],trackers:[],views:[],jobs:[]});await flush();
  const render=()=>{
    const welcome=app.find(app.render(),n=>n.type?.name==='Welcome');
    return welcome?.type(welcome.props);
  };
  if(render()){
    app.effects.find(fn=>fn.name==='loadTourSources')();
    app.calls[1].finish(null,boxes);
    await flush();
  }
  const action=name=>app.find(render(),n=>n.type==='button'&&n.children.includes(name))?.props;
  return {app,render,action,values};
}

test('the first-run tour is skippable, checks setup and never syncs without a choice',async()=>{
  const {app,render,action,values}=await firstRun([]);
  assert.ok(app.find(render(),n=>n.props?.href==='/settings'));
  assert.equal(action('Sync and continue'),undefined);
  action('Skip tour').onClick();
  assert.equal(render(),null);
  assert.equal(values.get('stash-completionist.browser.welcome'),'done');
  assert.deepEqual(app.calls.map(c=>c.args.op),['dashboard','sources']);
  const reopened=await firstRun([],true);
  assert.equal(reopened.render(),null);
  assert.equal(reopened.app.calls.length,1);
});

test('the tour lets a newcomer choose between instant browsing and a library sync',async()=>{
  for(const sync of [false,true]){
    const {app,action}=await firstRun([{id:'source',name:'Demo'}]);
    action(sync?'Sync and continue':'Sync later').onClick();
    assert.equal(app.calls.length,sync?3:2);
    if(sync)assert.equal(app.calls[2].args.kind,'sync');
    action('Explore').onClick();
    const page=app.find(app.render(),n=>n.type?.name==='Explorer');
    assert.equal(page.props.collection.trackerId,'@latest');
  }
});

test('Explore is reachable without trackers and never browses a fake tracker',async()=>{
  const app=interactiveApp({startUrl});
  app.render();app.loadEffect();
  app.calls[0].finish(null,{sources:[],trackers:[],views:[],jobs:[]});await flush();
  const b=app.browser();
  assert.equal(b.index.byId.get('@latest').name,'Explore');
  assert.equal(b.index.byId.get('@latest').group,'saved');
  assert.equal(b.index.children.has('explore'),false);
  b.open(b.index.byId.get('@latest'));
  const explorer=app.find(app.render(),n=>n.type?.name==='Explorer');
  assert.equal(explorer.props.collection.trackerId,'@latest');
  const current=app.browser();
  app.effects.find(fn=>fn.name==='updateLibraryAdapter')();
  current.open(current.index.byId.get('@latest'));
  const reopened=app.find(app.render(),n=>n.type?.name==='Explorer');
  assert.equal(reopened.props.views.feedVisit,explorer.props.views.feedVisit+1);
  app.browseEffect();
  assert.equal(app.calls.length,1);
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

const studioToggle = app => app.find(app.render(), n => n.children?.includes('By studio')).props;
function groupInput(app) {
  const box = app.find(app.render(), n => n.type?.name === 'GroupSearch');
  return app.find(box.type(box.props), n => n.type === 'input').props;
}

test('studio grouping keeps saved rules intact and reloads flat results after a group search', async () => {
  const app = interactiveApp({ savedView: savedFixture, filters: savedFixture.filters });
  const scene = app.find(app.render(), app.isSceneCard).props.scene;
  const page = { scenes: [scene], total: 1, counters: { k: 0, m: 0, n: 1 } };
  assert.equal(studioToggle(app)['aria-pressed'], false);
  app.browseEffect();
  assert.equal(app.calls[0].args.group_by, undefined);
  app.calls[0].finish(null, page);
  await flush();
  app.cardControl('Select Test').onChange();
  studioToggle(app).onClick();
  assert.equal(studioToggle(app)['aria-pressed'], true);
  assert.equal(app.find(app.render(), n => n.props?.className === 'sc-selection-count'), undefined);
  app.browseEffect();
  const grouped = app.calls[1];
  assert.equal(grouped.args.group_by, 'studio');
  assert.equal(grouped.args.page, 1);
  assert.deepEqual(grouped.args.filters, savedFixture.filters);
  const counters = { k: 7, m: 10, n: 31, total: 36 };
  const studio = { source: 'source', id: 'one', name: 'Neon', total: 31, counters };
  const rows = [
    { ...scene, studio_group: studio },
    { ...scene, id: 'two', studio_group: studio },
    { ...scene, id: 'three', studio_group: { source: '', id: '', name: '', total: 1 } },
  ];
  grouped.finish(null, { ...page, scenes: rows, total: 32 });
  await flush();
  const tree = app.render();
  const group = app.find(tree, n => n.props?.className === 'sc-grid sc-scene-group');
  assert.equal(group.children.filter(app.isSceneCard).length, 2);
  assert.ok(app.find(group, n => n.children?.includes('7+10/31+5')));
  const meter = app.find(group, n => n.type?.name === 'CompletionBar');
  assert.deepEqual(meter.props.c, counters);
  assert.equal(meter.props.label, 'Neon breakdown');
  assert.ok(app.find(tree, n => n.type === 'h2' && n.children[0] === 'No studio'));
  assert.equal(app.find(tree, n => n.props?.['aria-label'] === 'Show only Neon'), undefined);
  assert.ok(app.find(group, n => n.children?.includes('23%')));
  groupInput(app).onChange({ target: { value: 'Neon' } });
  app.runTimer();
  assert.ok(app.find(app.render(), n => n.props?.className === 'vf-unsaved'));
  app.browseEffect();
  assert.equal(app.calls[2].args.studio_search, 'Neon');
  app.calls[2].finish(null, { ...page, scenes: rows.slice(0, 1) });
  await flush();
  studioToggle(app).onClick();
  app.render();
  app.browseEffect();
  assert.equal(app.calls[3].args.group_by, undefined);
  app.calls[3].finish(null, page);
  await flush();
  assert.equal(app.find(app.render(), app.isSceneCard).props.scene.studio_group, undefined);
});

const coappearanceToggle = app => app.find(app.render(), n => n.children?.includes('By coappearance')).props;

test('group buttons, group search and gender filtering share the status row', () => {
  const app = interactiveApp();
  for (const mode of ['flat', 'studio', 'coappearance']) {
    if (mode === 'studio') studioToggle(app).onClick();
    if (mode === 'coappearance') coappearanceToggle(app).onClick();
    const tree = app.render();
    const row = app.find(tree, n => n.props?.className === 'sc-list-controls');
    const top = app.find(tree, n => n.props?.className === 'sc-toolbar sc-scene-toolbar');
    const buttons = app.find(row, n => n.props?.['aria-label'] === 'Group scenes');
    assert.ok(app.find(row, n => n.props?.['aria-label'] === 'Scene statuses'));
    assert.ok(app.find(buttons, n => n.children?.includes('By studio')));
    assert.ok(app.find(buttons, n => n.children?.includes('By coappearance')));
    assert.equal(!!app.find(row, n => n.type?.name === 'CoappearanceGenders'), mode === 'coappearance');
    assert.equal(!!app.find(row, n => n.type?.name === 'GroupSearch'), mode !== 'flat');
    assert.equal(app.find(top, n => n.type?.name === 'GroupSearch'), undefined);
    assert.equal(!!app.find(row, n => n.props?.className === 'sc-scene-count'), mode === 'flat');
    assert.equal(!!app.find(row, n => n.props?.['aria-label'] === 'Collapse all'), mode !== 'flat');
    assert.ok(app.find(top, n => n.props?.['aria-label'] === 'Sort scenes by'));
  }
});

test('coappearance groups share selections and review writes while showing their own full meters', async () => {
  const app = interactiveApp({ savedView: savedFixture, filters: savedFixture.filters });
  const scene = app.find(app.render(), app.isSceneCard).props.scene;
  studioToggle(app).onClick();
  coappearanceToggle(app).onClick();
  assert.equal(studioToggle(app)['aria-pressed'], false);
  assert.equal(coappearanceToggle(app)['aria-pressed'], true);
  assert.equal(groupInput(app)['aria-label'], 'Search performers');
  app.render();
  app.browseEffect();
  assert.equal(app.calls[0].args.group_by, 'coappearance');
  assert.deepEqual(app.calls[0].args.filters, savedFixture.filters);
  const counters = { k: 1, m: 1, n: 3, total: 4 };
  const scenes = ['Avery', 'Blair'].map(name => ({
    ...scene, coappearance_group: { id: name, name, source: 'source', total: 3, counters },
  }));
  app.calls[0].finish(null, { scenes, total: 6, scene_total: 4, counters });
  await flush();
  const sections = () => app.find(app.render(), n => n.children?.[0]?.props?.className === 'sc-grid sc-scene-group').children;
  assert.equal(sections().length, 2);
  assert.ok(sections().every(group => app.find(group, n => n.children?.includes('1+1/3+1'))));
  assert.deepEqual(sections().map(group => app.find(group, n => n.type?.name === 'CompletionBar').props.c), [counters, counters]);
  assert.equal(app.find(app.render(), n => n.props?.className === 'sc-scene-count'), undefined);
  app.cardControl('Select Test').onChange();
  app.find(app.render(), n => n.props?.['aria-label'] === 'Select loaded scenes').props.onClick();
  assert.ok(sections().every(group => app.find(group, app.isSceneCard).props.selected));
  app.find(app.render(), n => n.props?.['aria-label'] === 'Wishlist selected').props.onClick();
  await flush();
  assert.equal(app.calls.length, 2);
  assert.deepEqual(app.calls[1].args.ids, ['s']);
  assert.ok(sections().every(group => app.find(group, app.isSceneCard).props.scene.status === 'wishlisted'));
  app.calls[1].finish();
  await flush();
});

test('old exact coappearance links still work and search and studio switching clear the selection', async () => {
  const app = interactiveApp({
    startUrl: startUrl + '&group=coappearance&coappearanceSearch=Blair&coappearanceSource=box&coappearanceId=b&coappearanceGenders=MALE,FEMALE,MALE',
  });
  app.render();
  app.loadEffect();
  app.calls[0].finish(null, dashboard);
  await flush();
  assert.equal(groupInput(app).value, 'Blair');
  const menu = () => app.find(app.render(), n => n.type?.name === 'CoappearanceGenders');
  assert.deepEqual([...menu().props.selected], ['FEMALE','MALE']);
  app.render();
  app.browseEffect();
  assert.deepEqual(app.calls[1].args.coappearance_only, { source: 'box', id: 'b' });
  assert.equal(app.calls[1].args.page, 1);
  groupInput(app).onChange({ target: { value: 'Aver' } });
  app.runTimer();
  app.render();
  app.browseEffect();
  assert.equal(app.calls[2].args.coappearance_search, 'Aver');
  assert.equal(app.calls[2].args.coappearance_only, undefined);
  assert.equal(app.calls[2].args.page, 1);
  const counters = { k: 0, m: 1, n: 1, total: 1 };
  const coappearance_group = { id: 'a', source: 'box', name: 'Avery', total: 1, counters };
  app.calls[2].finish(null, { scenes: [{ id:'s', source:'box', local_ids:[], coappearance_group }], total: 2, counters });
  await flush();
  assert.equal(app.find(app.render(), n => n.props?.['aria-label'] === 'Show only Avery'), undefined);
  studioToggle(app).onClick();
  app.render();
  app.browseEffect();
  assert.equal(app.calls[3].args.group_by, 'studio');
  for (const call of app.calls.slice(1,3)) assert.deepEqual(call.args.coappearance_genders, ['FEMALE','MALE']);
  assert.equal(menu(), undefined);
  assert.equal(app.calls[3].args.coappearance_genders, undefined);
  assert.equal(app.calls[3].args.coappearance_search, undefined);
  assert.equal(app.calls[3].args.studio_search, '');
  assert.ok(app.find(app.render(), n => n.props?.className === 'vf-unsaved'));
});

test('gender choices restart scrolling without changing saved rules', async () => {
  const app = interactiveApp({ savedView: savedFixture, filters: savedFixture.filters });
  const control = () => app.find(app.render(), n => n.type?.name === 'CoappearanceGenders');
  assert.equal(control(), undefined);
  coappearanceToggle(app).onClick();
  assert.ok(!coappearanceToggle(app).title.toLowerCase().includes('experimental'));
  assert.ok(control().props.genders.includes('UNKNOWN'));
  const empty = { scenes: [], total: 0, counters: { k: 0, m: 0, n: 0 } };
  for (const genders of [[], ['MALE'], ['FEMALE'], []]) {
    control().props.onChange(genders);
    app.render();
    app.browseEffect();
    app.calls.at(-1).finish(null, empty);
    await flush();
    assert.ok(app.find(app.render(), n => n.props?.className === 'vf-unsaved'));
  }
  assert.deepEqual(app.calls.map(c => c.args.coappearance_genders), [undefined, ['MALE'], ['FEMALE'], undefined]);
  for (const {args} of app.calls) {
    assert.equal(args.page, 1);
    assert.deepEqual(args.filters, savedFixture.filters);
  }
});

test('Save restores coappearance options on reopen, Revert and Save as, and can clear them', async () => {
  const app = interactiveApp({ savedView:savedFixture, filters:savedFixture.filters });
  const control = () => app.find(app.render(), n => n.type?.name === 'CoappearanceGenders');
  const save = () => app.find(app.render(), n => n.type === 'button' && n.children[0] === 'Save').props;
  const action = label => app.find(app.render(), n => n.type?.name === 'ActionsMenu').props.items.find(i => i.label === label).run();
  assert.ok(save().disabled);
  coappearanceToggle(app).onClick();
  control().props.onChange(['MALE']);
  groupInput(app).onChange({ target: { value:'Avery' } });
  app.runTimer();
  assert.equal(save().disabled, false);
  const grouping = { kind:'coappearance', search:'Avery', genders:['MALE'] };
  const write = save().onClick();
  assert.deepEqual(app.calls[0].args.grouping, grouping);
  app.calls[0].finish(null, {id:'v'});
  await write;
  assert.ok(save().disabled);
  studioToggle(app).onClick();
  assert.equal(save().disabled, false);
  action('Revert changes');
  assert.equal(coappearanceToggle(app)['aria-pressed'], true);
  assert.deepEqual([...control().props.selected], ['MALE']);
  assert.ok(save().disabled);
  app.openWishlist();
  assert.equal(control(), undefined);
  app.browser().config.open(app.browser().index.byId.get('v'));
  assert.equal(coappearanceToggle(app)['aria-pressed'], true);
  app.render();
  app.browseEffect();
  assert.equal(app.calls[1].args.coappearance_search, 'Avery');
  assert.deepEqual(app.calls[1].args.coappearance_genders, ['MALE']);
  action('Save as…');
  const create = app.find(app.render(), n => n.type?.name === 'NameDialog').props.submit('Copy', '');
  assert.deepEqual(app.calls[2].args.grouping, grouping);
  app.calls[2].finish(null, {id:'copy'});
  await create;
  assert.equal(coappearanceToggle(app)['aria-pressed'], true);
  assert.ok(save().disabled);
  coappearanceToggle(app).onClick();
  const clear = save().onClick();
  assert.equal(app.calls[3].args.grouping, null);
  app.calls[3].finish(null,{id:'copy'});
  await clear;
  assert.ok(save().disabled);
});

test('view links use saved group defaults, with explicit flat and grouped overrides', async () => {
  const grouping = { only:{id:'s',source:'box'}, search:'Aurora', kind:'studio' };
  const loaded = { ...dashboard, views:[{...savedFixture,grouping}] };
  for (const [extra, expected] of [['','studio'],['&group=none',undefined],['&group=coappearance','coappearance']]) {
    const app = interactiveApp({ startUrl:startUrl+extra });
    app.render(); app.loadEffect();
    app.calls[0].finish(null, loaded); await flush();
    app.render(); app.browseEffect();
    assert.equal(app.calls[1].args.group_by, expected);
    if (!extra) assert.deepEqual(app.calls[1].args.studio_only,grouping.only);
    assert.equal(!!app.find(app.render(),n=>n.props?.className==='vf-unsaved'), !!extra);
  }
});

async function studioHeadings(ids, endpoint = 'https://stashdb.org/graphql') {
  const app = interactiveApp({ startUrl: startUrl + '&group=studio' });
  app.render();
  app.loadEffect();
  app.calls[0].finish(null, { ...dashboard, sources: [{ id: 'box', endpoint: endpoint + '/' }] });
  await flush();
  app.render();
  app.browseEffect();
  const scenes = ids.map((id, i) => ({
    source: 'box', id: String(i), local_ids: [],
    studio_group: { source: 'box', id, name: id, total: ids.filter(x => x === id).length },
  }));
  app.calls[1].finish(null, { scenes, total: scenes.length, counters: { k: 0, m: 0, n: scenes.length } });
  await flush();
  function renderLogos() {
    const tree = app.render();
    const start = app.effects.length;
    const grid = app.find(tree, n => n.children?.[0]?.props?.className === 'sc-grid sc-scene-group');
    const logos = grid.children.map(section => {
      const logo = section.children[0].children.find(node => node?.type !== 'button');
      return logo.type === 'svg' ? logo : logo.type(logo.props).children[0];
    });
    const effects = app.effects.slice(start);
    return {
      logos,
      mount: () => effects.map(effect => effect()),
      fallbacks: effects.filter(effect => effect.name === 'loadStashDBLogo'),
    };
  }
  return { app, endpoint, renderLogos };
}

test('other catalogs use only local logos and fall back to icons for missing, foreign and broken images', async () => {
  const { app, endpoint, renderLogos } = await studioHeadings(
    ['one', 'one', 'two', 'three', ''], 'https://catalog.example/graphql',
  );
  const initial = renderLogos();
  assert.ok(initial.logos.every(node => node.type === 'svg'));
  initial.mount();
  await flush();
  assert.equal(app.calls.length, 3);
  const lookup = app.calls[2];
  assert.equal(lookup.url, '/graphql');
  assert.match(lookup.query, /findStudios/);
  assert.deepEqual(lookup.variables.ids, ['one', 'two', 'three']);
  const rows = [
    { id: '1', image_path: '/studio/1/image', stash_ids: [{ endpoint, stash_id: 'one' }] },
    { id: '2', image_path: '/studio/2/image?default=true', stash_ids: [{ endpoint, stash_id: 'two' }] },
    { id: '3', image_path: 'https://outside.test/logo', stash_ids: [{ endpoint, stash_id: 'three' }] },
  ];
  lookup.graphql({ matches: { rows, count: rows.length } });
  await flush();
  const { logos } = renderLogos();
  assert.equal(logos[0].props.src, 'https://example.com/studio/1/image');
  assert.equal(logos[0].props.loading, 'lazy');
  assert.ok(logos.slice(1).every(node => node.type === 'svg'));
  logos[0].props.onError();
  assert.equal(renderLogos().logos[0].type, 'svg');
  renderLogos().fallbacks.forEach(load => load());
  await flush();
  assert.equal(app.calls.length, 3);
});

test('StashDB logos wait for local artwork and only fill gaps or broken images', async () => {
  const { app, endpoint, renderLogos } = await studioHeadings(['local', 'generic', 'missing', '']);
  renderLogos().mount();
  await flush();
  assert.equal(app.calls.length, 3, 'only the local batch should be pending');
  const rows = [
    { id: '1', image_path: '/studio/1/image', stash_ids: [{ endpoint, stash_id: 'local' }] },
    { id: '2', image_path: '/studio/2/image?default=true', stash_ids: [{ endpoint, stash_id: 'generic' }] },
  ];
  app.calls[2].graphql({ matches: { rows, count: rows.length } });
  await flush();
  renderLogos().fallbacks.forEach(load => load());
  await flush();
  assert.deepEqual(app.calls[3].args, { op: 'studio_logos', source: 'box', ids: ['generic', 'missing'] });
  app.calls[3].finish(null, { logos: { generic: 'studio-logos/abc.png', missing: 'studio-logos/../invalid.png' } });
  await flush();
  const { logos } = renderLogos();
  assert.equal(logos[0].props.src, 'https://example.com/studio/1/image');
  assert.equal(logos[1].props.src, '/plugin/stash-completionist/assets/thumbnails/studio-logos/abc.png');
  assert.ok(logos.slice(2).every(node => node.type === 'svg'));
  logos[0].props.onError();
  renderLogos().fallbacks[0]();
  await flush();
  assert.deepEqual(app.calls[4].args.ids, ['local']);
  app.calls[4].finish(null, { logos: { local: 'studio-logos/cafe.webp' } });
  await flush();
  assert.match(renderLogos().logos[0].props.src, /studio-logos\/cafe.webp$/);
  renderLogos().mount();
  await flush();
  assert.equal(renderLogos().logos[0].props.src, 'https://example.com/studio/1/image');
  logos[1].props.onError();
  assert.equal(renderLogos().logos[1].type, 'svg');
});

test('StashDB SVG logos only use base64 image data, never inline markup or persistent client cache', async () => {
  const { app, renderLogos } = await studioHeadings(['vector', 'bad', 'html', 'file']);
  renderLogos().mount();
  await flush();
  app.calls[2].graphql({ matches: { rows: [], count: 0 } });
  await flush();
  renderLogos().fallbacks.forEach(load => load());
  await flush();
  const encoded = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  const vector = 'data:image/svg+xml;base64,' + encoded;
  app.calls[3].finish(null, { logos: {
    vector, bad: 'data:image/svg+xml;base64,<svg/>',
    html: 'data:text/html;base64,' + encoded, file: 'studio-logos/vector.svg',
  } });
  await flush();
  const { logos, fallbacks } = renderLogos();
  assert.equal(logos[0].type, 'img');
  assert.equal(logos[0].props.src, vector);
  assert.ok(logos.slice(1).every(node => node.type === 'svg'));
  fallbacks[0]();
  await flush();
  assert.deepEqual(app.calls[4].args.ids, ['vector']);
  app.calls[4].finish(null, { logos: {} });
  await flush();
});

test('StashDB fallback deduplicates, serializes batches of eight and skips unmounted headings', async () => {
  const ids = Array.from({ length: 18 }, (_, i) => 'studio-' + i);
  const { app, renderLogos } = await studioHeadings(ids);
  renderLogos().mount();
  await flush();
  app.calls[2].graphql({ matches: { rows: [], count: 0 } });
  await flush();
  const cancel = renderLogos().fallbacks.map(load => load());
  renderLogos().fallbacks[0]();
  await flush();
  assert.equal(app.calls.length, 4);
  assert.deepEqual(app.calls[3].args.ids, ids.slice(0, 8));
  cancel[16]();
  cancel[17]();
  app.calls[3].fail(new Error('offline'));
  await flush();
  assert.deepEqual(app.calls[4].args.ids, ids.slice(8, 16));
  app.calls[4].finish(null, { logos: { 'studio-8': 'studio-logos/cafe.jpg' } });
  await flush();
  const { logos, fallbacks } = renderLogos();
  assert.equal(logos[0].type, 'svg');
  assert.equal(logos[8].type, 'img');
  fallbacks[8]();
  await flush();
  assert.equal(app.calls.length, 5, 'success remains cached and cancelled rows stay out of the queue');
  fallbacks[0]();
  await flush();
  assert.deepEqual(app.calls[5].args.ids, [ids[0]], 'remounting after an error can try again');
  app.calls[5].finish(null, { logos: {} });
  await flush();
});

test('studio search waits for a pause, Enter searches immediately and Escape clears the wishlist search', async () => {
  const app = interactiveApp();
  app.openWishlist();
  studioToggle(app).onClick();
  for (const value of ['N', 'Ne', 'Neo']) groupInput(app).onChange({ target: { value } });
  assert.equal(app.timeouts.size, 1);
  app.runTimer();
  app.render();
  app.browseEffect();
  assert.equal(app.calls[0].args.tracker, '@wishlist');
  assert.equal(app.calls[0].args.studio_search, 'Neo');
  const empty = { scenes: [], total: 0, counters: { k: 0, m: 0, n: 0 } };
  app.calls[0].finish(null, empty);
  await flush();
  assert.ok(app.find(app.render(), n => n.children?.includes('No scenes match this studio search.')));
  groupInput(app).onChange({ target: { value: 'Neon' } });
  groupInput(app).onKeyDown({ key: 'Enter', nativeEvent: {} });
  assert.equal(app.timeouts.size, 0);
  app.render();
  app.browseEffect();
  assert.equal(app.calls[1].args.studio_search, 'Neon');
  app.calls[1].finish(null, empty);
  await flush();
  groupInput(app).onKeyDown({ key: 'Escape', nativeEvent: {}, preventDefault() {} });
  app.render();
  app.browseEffect();
  assert.equal(app.calls[2].args.studio_search, '');
  assert.equal(app.calls[2].args.group_by, 'studio');
});

test('reloading a studio page restores the exact studio and leaving the view clears it', async () => {
  const app = interactiveApp({
    startUrl: startUrl + '&group=studio&studioSearch=Amber+Moon&studioSource=box&studioId=1',
  });
  app.render();
  app.loadEffect();
  const grouping = { kind:'studio', search:'Amber Moon', only:{source:'box', id:'1'} };
  app.calls[0].finish(null, { ...dashboard, views:[{ ...savedFixture, grouping }] });
  await flush();
  assert.equal(groupInput(app).value, 'Amber Moon');
  app.browseEffect();
  assert.equal(app.calls[1].args.page, 1);
  assert.deepEqual(app.calls[1].args.studio_only, { source: 'box', id: '1' });
  app.openWishlist();
  assert.equal(studioToggle(app)['aria-pressed'], false);
});

test('opening the main tab shows the saved collection without a setup prompt',async()=>{
  const app=interactiveApp({startUrl:startUrl.split('?')[0]});
  app.render();app.loadEffect();app.calls[0].finish(null,dashboard);await flush();
  const ready=app.render();
  const pane=app.find(ready,n=>n.type?.name==='LibraryPane'&&!n.props.side);
  const browser=pane.props.browser;
  assert.equal(browser.home,'covers');
  assert.equal(browser.sidebar,'tree');
  assert.equal(browser.index.children.get('people')[0].name,'Example');
  assert.deepEqual(Array.from(browser.index.children.get('saved'),x=>x.name),['Explore','New from Trackers','Wishlisted','Completed',savedFixture.name]);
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
test('opening a saved view retries interrupted reads and ignores legacy page parameters',async()=>{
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
  assert.equal(args.tracker,'t');assert.equal(args.page,1);assert.equal(args.page_size,40);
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

const nextBatch = app => app.find(app.render(), n => n.type?.name === 'EndlessScroll')?.props.onMore;
const flatCards = app => app.find(app.render(), n => n.props?.className === 'sc-grid').children;

test('Back to top returns focus to the scene pane without reloading scenes or changing groups', () => {
  const app = interactiveApp();
  studioToggle(app).onClick();
  let scroll, focused = false;
  const pane = {
    scrollTop: 0,
    addEventListener(name, fn) { if (name === 'scroll') scroll = fn; },
    removeEventListener(name, fn) { if (name === 'scroll' && scroll === fn) scroll = undefined; },
    focus(options) { focused = options.preventScroll; },
  };
  function button() {
    const tree = app.render();
    const main = app.find(tree, n => n.type === 'main');
    assert.equal(main.props.tabIndex, -1);
    main.props.ref.current = pane;
    const control = app.find(main, n => n.type?.name === 'BackToTop');
    return control.type(control.props);
  }
  assert.equal(button().props.style.visibility, 'hidden');
  const leave = app.effects.at(-1)();
  pane.scrollTop = 3200;
  scroll();
  const action = button();
  assert.equal(action.props.style.visibility, 'visible');
  assert.equal(action.props['aria-label'], 'Back to top');
  assert.ok(action.children.some(text => String(text).trim() === 'Back to top'));
  assert.ok(action.props.className.includes('btn-secondary'));
  action.props.onClick();
  assert.equal(pane.scrollTop, 0);
  assert.equal(focused, true);
  scroll();
  assert.equal(button().props.style.visibility, 'hidden');
  assert.equal(studioToggle(app)['aria-pressed'], true);
  assert.equal(app.calls.length, 0);
  leave();
  assert.equal(scroll, undefined);
});

test('endless scrolling appends once and retries failed batches in place', async () => {
  const app = interactiveApp();
  const scene = app.find(app.render(), app.isSceneCard).props.scene;
  app.browseEffect();
  const size = app.calls[0].args.page_size;
  assert.equal(app.calls[0].args.page, 1);
  const total = size + 1, counters = { k: 0, m: 0, n: total };
  const rows = Array.from({ length: size }, (_, i) => ({ ...scene, id: String(i) }));
  app.calls[0].finish(null, { scenes: rows, total, counters });
  await flush();
  const more = nextBatch(app);
  more();
  more();
  assert.equal(app.calls.length, 2);
  assert.equal(nextBatch(app), undefined);
  for (let i = 1; i <= 3; i++) {
    if (i > 1) app.runTimer();
    assert.equal(app.calls[i].args.page, 2);
    app.calls[i].finish('Temporarily unavailable');
    await flush();
  }
  assert.equal(flatCards(app).length, size);
  assert.equal(nextBatch(app), undefined);
  app.find(app.render(), n => n.children?.[0] === 'Retry').props.onClick();
  assert.deepEqual(app.calls[4].args, app.calls[1].args);
  app.calls[4].finish(null, { scenes: [scene], total, counters });
  await flush();
  assert.deepEqual(flatCards(app).map(c => c.props.id), [...rows, scene].map(s => s.id));
  assert.equal(nextBatch(app), undefined);
});

test('endless coappearance sections span batches and share one selection for repeated scenes', async () => {
  const app = interactiveApp();
  const scene = app.find(app.render(), app.isSceneCard).props.scene;
  coappearanceToggle(app).onClick();
  app.render();
  app.browseEffect();
  const size = app.calls[0].args.page_size;
  const counters = { k: 0, m: 0, n: size + 1 };
  const stats = { counters, total: size + 2, scene_total: size + 1 };
  const group = { source: 'source', id: 'a', name: 'Avery', counters };
  const rows = Array.from({ length: size }, (_, i) => ({ ...scene, id: String(i), coappearance_group: group }));
  app.calls[0].finish(null, { ...stats, scenes: rows });
  await flush();
  app.cardControl('Select Test').onChange();
  nextBatch(app)();
  app.calls[1].finish(null, { ...stats, scenes: [
    { ...scene, coappearance_group: group },
    { ...rows[0], coappearance_group: { ...group, id: 'b', name: 'Blair' } },
  ] });
  await flush();
  const sections = app.find(app.render(), n => n.children?.[0]?.props?.className === 'sc-grid sc-scene-group').children;
  assert.deepEqual(sections.map(s => s.children.filter(app.isSceneCard).length), [size + 1, 1]);
  assert.ok(sections.every(s => app.find(s, app.isSceneCard).props.selected));
  app.find(app.render(), n => n.props?.['aria-label'] === 'Select loaded scenes').props.onClick();
  const count = app.find(app.render(), n => n.props?.className === 'sc-selection-count');
  assert.equal(app.find(count, n => n.type === 'span').children[0], size + 1);
  assert.equal(nextBatch(app), undefined);
});

test('collapsing a studio keeps its counter, excludes its cards from bulk select and leaves other groups open', async () => {
  const app = interactiveApp();
  const scene = app.find(app.render(), app.isSceneCard).props.scene;
  const counters = { k: 0, m: 0, n: 1, total: 1 };
  const groups = ['source', 'other'].map(source => ({ id: 'a', source, name: 'Atlas', counters }));
  const scenes = groups.map((studio_group, i) => ({ ...scene, id: String(i), studio_group }));
  studioToggle(app).onClick();
  app.render();
  app.browseEffect();
  app.calls[0].finish(null, { scenes, counters, total: 2 });
  await flush();
  const first = () => app.find(app.render(), n => n.props?.className === 'sc-group-heading');
  const pane = {
    scrollTop: 1400,
    querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 115 }) }),
  };
  const heading = {
    closest: () => pane,
    parentElement: { getBoundingClientRect: () => ({ top: -885 }) },
  };
  first().props.onClick({ currentTarget: heading });
  assert.equal(pane.scrollTop, 400, 'collapsing a pinned section keeps its header next to the controls');
  assert.equal(app.find(first(), n => n.type === 'button').props['aria-expanded'], false);
  assert.ok(app.find(first(), n => n.type?.name === 'CompletionBar'));
  assert.equal(app.find(app.render(), app.isSceneCard).props.id, '1');
  app.cardControl('Select Test').onChange();
  app.find(app.render(), n => n.props?.['aria-label'] === 'Select loaded scenes').props.onClick();
  const count = app.find(app.render(), n => n.props?.className === 'sc-selection-count');
  assert.equal(app.find(count, n => n.type === 'span').children[0], 1);
  app.browseEffect();
  assert.deepEqual(app.calls[1].args.folds, { all: false, exceptions: ['source:a'] });
  app.calls[1].finish(null, { scenes: scenes.slice(1), groups, row_total: 2, row_count: 2, counters, total: 2 });
  await flush();
  first().props.onClick({ currentTarget: heading });
  assert.equal(pane.scrollTop, 400, 'expanding a section leaves the current scroll position alone');
  app.render();
  app.browseEffect();
  assert.equal(app.calls[2].args.folds, undefined);
});

test('collapse all covers unseen sections, scrolls by headers and can open just one group', async () => {
  const app = interactiveApp();
  const label = name => app.find(app.render(), n => n.props?.['aria-label'] === name);
  const counters = { k: 0, m: 0, n: 1000, total: 1000 };
  coappearanceToggle(app).onClick();
  label('Collapse all').props.onClick();
  app.render();
  app.browseEffect();
  const size = app.calls[0].args.page_size;
  const groups = Array.from({length: size + 1}, (_, i) => ({ source: 's', id: String(i), name: 'Guest ' + i, counters }));
  const base = { scenes: [], total: 1500, scene_total: 1000, row_total: groups.length, counters };
  assert.deepEqual(app.calls[0].args.folds, { all: true, exceptions: [] });
  app.calls[0].finish(null, { ...base, groups: groups.slice(0, size), row_count: size });
  await flush();
  assert.ok(label('Expand all'));
  assert.equal(app.find(app.render(), app.isSceneCard), undefined);
  assert.equal(app.find(app.render(), n => n.props?.className === 'sc-empty'), undefined);
  nextBatch(app)();
  assert.equal(app.calls[1].args.page, 2);
  assert.deepEqual(app.calls[1].args.folds, app.calls[0].args.folds);
  app.calls[1].finish(null, { ...base, groups: groups.slice(size), row_count: 1 });
  await flush();
  assert.equal(nextBatch(app), undefined);
  assert.equal(label('Expand Guest ' + size).props['aria-expanded'], false);
  app.find(app.render(), n => n.props?.className === 'sc-group-heading').props.onClick();
  app.render();
  app.browseEffect();
  assert.deepEqual(app.calls[2].args.folds, { all: true, exceptions: ['s:0'] });
  label('Collapse all').props.onClick();
  label('Expand all').props.onClick();
  app.render();
  app.browseEffect();
  assert.equal(app.calls[3].args.page_size, size);
  assert.equal(app.calls[3].args.folds, undefined);
  label('Collapse all').props.onClick();
  studioToggle(app).onClick();
  app.render();
  app.browseEffect();
  assert.equal(app.calls[4].args.folds, undefined);
});

test('returning to a view restores its collapsed headers, loaded range and scroll position together', async () => {
  const data = new Map();
  const localStorage = {
    getItem: key => data.get(key),
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  const counters = { k: 0, m: 0, n: 1, total: 1 };
  const groups = Array.from({ length: 80 }, (_, i) => ({ source: 's', id: String(i), name: 'Group ' + i, counters }));
  const batch = rows => ({ scenes: [], groups: rows, row_count: rows.length, row_total: 80, total: 80, counters });
  async function visit(id = 'v', kind = 'studio', search = '') {
    const app = interactiveApp({ startUrl: startUrl.replace('view=v', 'view=' + id), localStorage });
    app.render();
    app.loadEffect();
    const view = { ...savedFixture, id, grouping: { kind, search } };
    app.calls[0].finish(null, { ...dashboard, views: [view] });
    await flush();
    app.render();
    return app;
  }
  function show(app) {
    const listeners = {};
    const pane = {
      scrollTop: 0, querySelector: () => null,
      addEventListener(name, fn) { listeners[name] = fn; },
      removeEventListener(name) { delete listeners[name]; },
    };
    app.find(app.render(), n => n.type === 'main').props.ref.current = pane;
    app.effects.find(fn => fn.name === 'trackSceneRows')();
    const leave = app.effects.find(fn => fn.name === 'rememberScenePosition')();
    return { pane, listeners, leave };
  }

  const first = await visit();
  first.find(first.render(), n => n.props?.['aria-label'] === 'Collapse all').props.onClick();
  first.render();
  first.browseEffect();
  first.calls[1].finish(null, batch(groups.slice(0, 40)));
  await flush();
  nextBatch(first)();
  first.calls[2].finish(null, batch(groups.slice(40)));
  await flush();
  const active = show(first);
  active.pane.scrollTop = 2180;
  active.listeners.scroll();
  active.pane.scrollTop = 0; // the outgoing grid has already unmounted
  active.leave();
  assert.deepEqual(first.calls.map(c => c.args.op), ['dashboard', 'browse', 'browse']);

  for (const other of [await visit('copy'), await visit('v', 'coappearance')]) {
    other.browseEffect();
    assert.equal(other.calls[1].args.folds, undefined);
    assert.equal(other.calls[1].args.page_size, 40);
  }
  const searched = await visit('v', 'studio', 'Group 1');
  searched.browseEffect();
  assert.deepEqual(searched.calls[1].args.folds, { all: true, exceptions: [] });
  assert.equal(searched.calls[1].args.page_size, 40);

  const back = await visit();
  back.browseEffect();
  assert.deepEqual(back.calls[1].args.folds, { all: true, exceptions: [] });
  assert.equal(back.calls[1].args.page_size, 80);
  back.calls[1].finish(null, batch(groups));
  await flush();
  const restored = show(back);
  assert.equal(restored.pane.scrollTop, 2180);
  back.find(back.render(), n => n.props?.className === 'sc-group-heading').props.onClick();
  restored.pane.scrollTop = 0;
  restored.listeners.scrollend();
  restored.leave();
  const reopened = await visit();
  reopened.browseEffect();
  assert.equal(reopened.calls[1].args.page_size, 40);
  assert.deepEqual(reopened.calls[1].args.folds, { all: true, exceptions: ['s:0'] });
});

test('group memory ignores corrupt storage and still works within a tab when browser writes fail', () => {
  const app = interactiveApp({ localStorage: {
    getItem: () => '{',
    setItem: () => { throw new Error('Storage disabled'); },
  } });
  studioToggle(app).onClick();
  app.render();
  app.browseEffect();
  assert.equal(app.calls[0].args.folds, undefined);
  app.find(app.render(), n => n.props?.['aria-label'] === 'Collapse all').props.onClick();
  coappearanceToggle(app).onClick();
  app.render();
  app.browseEffect();
  assert.equal(app.calls[1].args.folds, undefined);
  studioToggle(app).onClick();
  app.render();
  app.browseEffect();
  assert.deepEqual(app.calls[2].args.folds, { all: true, exceptions: [] });
});

test('endless scrolling discards pending batches on a sort change and refreshes the loaded range in place', async () => {
  const app = interactiveApp();
  const scene = app.find(app.render(), app.isSceneCard).props.scene;
  const leave = app.browseEffect();
  const size = app.calls[0].args.page_size;
  const rows = Array.from({ length: size * 3 }, (_, i) => ({ ...scene, id: String(i) }));
  const finish = async (call, start, end) => {
    call.finish(null, { scenes: rows.slice(start, end), total: rows.length, counters: { k: 0, m: 0, n: rows.length } });
    await flush();
  };
  await finish(app.calls[0], 0, size);
  nextBatch(app)();
  await finish(app.calls[1], size, size * 2);
  leave();
  app.render();
  app.browseEffect();
  assert.equal(flatCards(app).length, size * 2);
  assert.equal(app.calls[2].args.page_size, size * 2);
  await finish(app.calls[2], 0, size * 2);
  nextBatch(app)();
  assert.equal(app.calls[3].args.page, 3);
  app.find(app.render(), n => n.props?.['aria-label'] === 'Sort scenes by').props.onChange({ target: { value: 'title' } });
  app.render();
  app.browseEffect();
  assert.equal(app.calls[4].args.page, 1);
  assert.equal(app.calls[4].args.sort, 'title');
  await finish(app.calls[4], 0, size);
  await finish(app.calls[3], size * 2, size * 3);
  assert.equal(flatCards(app).length, size);
});

test('native card batches can complete out of order without dropping earlier cards', async () => {
  const app = interactiveApp();
  const scene = app.find(app.render(), app.isSceneCard).props.scene;
  app.browseEffect();
  const size = app.calls[0].args.page_size;
  const total = size + 1;
  const rows = Array.from({ length: total }, (_, i) => ({
    ...scene, id: String(i), available: true, local_ids: [i + 1],
  }));
  const stats = { total, counters: { k: total, m: 0, n: total } };
  app.calls[0].finish(null, { ...stats, scenes: rows.slice(0, size) });
  await flush();
  nextBatch(app)();
  app.calls[2].finish(null, { ...stats, scenes: rows.slice(size) });
  await flush();
  assert.equal(app.calls.length, 4);
  assert.equal(app.calls[1].variables.ids.length, size);
  assert.deepEqual(app.calls[3].variables.ids, [total]);
  for (const i of [3, 1]) {
    const request = app.calls[i];
    request.graphql({ findScenes: { scenes: request.variables.ids.map(id => ({ id })) } });
    await flush();
  }
  assert.deepEqual(flatCards(app).map(c => c.props.local.id), rows.map(s => s.local_ids[0]));
});

test('refreshing a long endless list stays within the browse limit and resumes at the next row', async () => {
  const app = interactiveApp();
  const scene = app.find(app.render(), app.isSceneCard).props.scene;
  const leave = app.browseEffect();
  const total = 1301;
  const rows = Array.from({ length: total }, (_, i) => ({ ...scene, id: String(i) }));
  const respond = async offset => {
    const call = app.calls.at(-1);
    const { page, page_size: size } = call.args;
    assert.ok(size > 0 && size <= 1000);
    assert.equal((page - 1) * size, offset);
    call.finish(null, { scenes: rows.slice(offset, offset + size), total, counters: { k: 0, m: 0, n: total } });
    await flush();
    return offset + size;
  };
  let end = await respond(0);
  while (end < 1280) {
    nextBatch(app)();
    end = await respond(end);
  }
  leave();
  app.render();
  app.browseEffect();
  let offset = 0;
  while (offset < end) offset = await respond(offset);
  assert.equal(flatCards(app).length, end);
  nextBatch(app)();
  await respond(end);
  assert.equal(nextBatch(app), undefined);
  assert.deepEqual(flatCards(app).map(c => c.props.id), rows.map(s => s.id));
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


test('selection mode keeps the filter row and replaces statuses with bulk controls',()=>{
  const app=interactiveApp();let tree=app.render();
  app.cardControl('Select Test').onChange();tree=app.render();
  assert.ok(app.find(tree,n=>n.props?.className==='sc-filters'));
  assert.equal(app.find(tree,n=>n.type?.name==='PageSize'),undefined);
  assert.equal(app.find(tree,n=>n.props?.className==='sc-status-toggles'),undefined);
  assert.ok(app.find(tree,n=>n.props?.className==='sc-selection-count'));
  assert.equal(app.find(tree,app.isSceneCard).props.selected,true);
});


test('counter percentages use available, non-ignored scenes or job progress',async()=>{
  const counters={k:2,m:3,n:7,total:9};
  const app=interactiveApp({
    savedView:{...savedFixture,counters},
    facets:[{kind:'studio',id:'s',name:'Studio',...counters}],
    jobs:[{id:'one',status:'running',kind:'full',processed:3,total:4}],
  });
  const values=node=>app.find(node,n=>n.props?.className==='sc-ratio').children.map(n=>n.children[0]);
  assert.deepEqual(values(app.browser().index.byId.get('v').detailContent),['2+3/7','29%']);
  const picker=await app.bar().source.lookup('studio','',[],1);
  assert.deepEqual(values(picker.items[0].detail),['2+3/7','29%']);
  const jobs=app.find(app.render(),n=>n.type?.name==='Jobs');
  assert.deepEqual(values(jobs.type(jobs.props)),['3/4','75%']);
  app.render();app.browseEffect();
  app.calls[0].finish(null,{scenes:[],total:0,counters:{k:0,m:0,n:0,total:2}});
  await flush();
  assert.deepEqual(values(app.find(app.render(),n=>n.props?.className==='sc-count')),['0/0','0%']);
});

test('completion segments include ignored at the right and use total catalog size',()=>{
  const app=interactiveApp();const component=app.find(app.render(),n=>n.type?.name==='CompletionBar');
  const tree=component.type({c:{k:4,m:2,n:8,total:10}});
  assert.deepEqual(Array.from(tree.children[0].children,n=>n.props['aria-label']),['4 available','2 wishlisted','2 unreviewed','2 ignored']);
  assert.equal(tree.children[0].children[0].props.style.width,'40%');
  assert.equal(component.type({c:{k:0,m:0,n:0,total:0}}).children[0].children.length,4);
});

test('URL navigation restores saved views, ignores paging and rejects stale IDs',()=>{
  const context={window:{PluginApi:{React:{Component:class{},memo:f=>f},register:{route(){}},patch:{before(){}}}},URL};
  runInNewContext(source, context);
  const {restoreNavigation: restore} = context.pluginTests;
  const state={trackers:[{id:'t'}],views:[{id:'v',tracker:'t',filters:{tag:['tag']}}]};
  assert.equal(restore('https://example.com/?settings=activity',state).settings,'activity');
  assert.equal(restore('https://example.com/?settings=unknown',state).settings,'');
  assert.equal(restore('https://example.com/?settings=display',state).settings,'display');
  assert.equal(restore('https://example.com/?tracker=t&trackerKind=studio',state).path.trackerKind,'studio');
  assert.equal(restore('https://example.com/?tracker=t&tab=views',state).path.tab,undefined);
  assert.equal(restore('https://example.com/?tab=trackers&trackerKind=bad',state).path.trackerKind,undefined);
  let nav=restore('https://example.com/plugins/stash-completionist?tracker=wrong&view=v&page=3',state);
  assert.equal(nav.tracker,'t');assert.equal(nav.view.id,'v');
  assert.equal(nav.page, undefined);
  assert.equal(nav.pageSize, undefined);
  assert.equal(restore('https://example.com/?tracker=t&pageSize=120',state).pageSize, undefined);
  nav=restore('https://example.com/?tracker=deleted&view=deleted&page=4',state);assert.equal(nav.tracker,'');
  nav=restore('https://example.com/?tracker=%40wishlist&page=2',state);assert.equal(nav.tracker,'@wishlist');
});

test('tracker subtabs follow direct links and switch independently of the open collection',async()=>{
  const app=interactiveApp({startUrl:'https://example.com/plugins/stash-completionist?tracker=s'});
  const t={id:'t',kind:'performer',name:'Artist'},s={id:'s',kind:'studio',name:'Studio'};
  app.render(); app.loadEffect();
  app.calls[0].finish(null,{...dashboard,trackers:[t,s]}); await flush();
  const browser=()=>app.browser();
  assert.equal(browser().config.path.tab,'trackers');
  assert.equal(browser().config.path.trackerKind,'studio');
  browser().config.switchTab('trackers','performer');
  assert.equal(browser().config.path.trackerKind,'performer');
  assert.ok(browser().index.byId.get('s').active);
  browser().config.switchTab('');
  browser().config.switchTab('trackers');
  assert.equal(browser().config.path.trackerKind,'performer');
  browser().open(browser().index.byId.get('t'));
  assert.equal(browser().config.path.trackerKind,'performer');
  assert.ok(browser().index.byId.get('t').active);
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

test('Create offers both paths and choosing View opens the tracker picker',()=>{
  const app=interactiveApp();
  const add=()=>app.find(app.render(),n=>n.children?.includes('Create')).props.onClick();
  const chooser=()=>app.find(app.render(),n=>n.type?.name==='AddDialog');
  add();
  assert.equal(chooser().props.hasTrackers,true);
  chooser().props.addView();
  assert.equal(chooser(),undefined);
  const create=app.find(app.render(),n=>n.type?.name==='FilterEditor').props.create;
  const picker=create.tracker(()=>{});
  assert.equal(picker.type.name,'TrackerPicker');
  assert.equal(picker.props.selected.name,'Sample Artist');
  assert.equal(app.calls.length,0);
  app.find(app.render(),n=>n.type?.name==='FilterEditor').props.close();
  add();
  chooser().props.addTracker();
  assert.equal(chooser(),undefined);
  assert.ok(app.find(app.render(),n=>n.type?.name==='AddTracker'));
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

function settingsPane(app) {
  const tree = app.render();
  const main = app.find(tree, n => n.type === 'main');
  assert.ok(app.find(tree, n => n.type === 'aside'));
  assert.ok(!app.find(main, n => n.type?.name === 'LibraryPane' || n.props?.className === 'sc-grid' || n.type === 'dialog'));
  const panel = app.find(main, n => n.type?.name === 'Settings');
  assert.ok(panel);
  const pane = panel.type(panel.props);
  assert.equal(pane.type, 'section');
  return pane;
}

function section(app, name) {
  const node = app.find(settingsPane(app), n => n.type?.name === name);
  return node.type(node.props);
}

test('Completionist settings loads on demand and keeps Whisparr credentials out of sync jobs', async () => {
  const app = interactiveApp({synced:1});
  const settings = () => section(app, 'WhisparrSettings');
  const button = label => app.find(settings(), n => n.type === 'button' && n.children.includes(label));
  const field = type => app.find(settings(), n => n.props?.type === type);
  const input = (type, value) => field(type).props.onChange({ target: { value } });
  assert.equal(app.find(app.render(), n => n.type?.name === 'Settings'), undefined);
  assert.equal(app.calls.length, 0);
  app.find(app.render(), n => n.props?.['aria-label'] === 'Completionist settings').props.onClick();
  const initial = settingsPane(app);
  assert.ok(app.find(initial, n => n.props?.['aria-current'] === 'page' && n.children.includes('Catalog')));
  app.find(initial, n => n.children?.includes('Whisparr')).props.onClick();
  settings();
  app.effects.find(fn => fn.name === 'loadSettings')();
  assert.deepEqual(app.calls[0].args, { op: 'whisparr_settings' });
  app.calls[0].finish(null, { config: null, options: null, eligible: 2 });
  await flush();
  const url = 'https://whisparr.example';
  input('url', url);
  assert.ok(button('Test connection').props.disabled);
  input('password', 'sample');
  button('Test connection').props.onClick();
  assert.deepEqual(app.calls[1].args, { op: 'whisparr_test', url, api_key: 'sample' });
  const options = { roots: ['/collection'], profiles: [{ id: 8, name: 'HD' }] };
  app.calls[1].finish(null, options);
  await flush();
  assert.equal(field('checkbox').props.checked, false);
  field('checkbox').props.onChange({ target: { checked: true } });
  app.find(settings(), n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  const config = { url, root: '/collection', profile: 8, auto: true, search: false };
  assert.deepEqual(app.calls[2].args, { op: 'whisparr_save', api_key: 'sample', ...config });
  app.calls[2].finish(null, { config, options, eligible: 2 });
  await flush();
  assert.equal(field('password').props.value, '');
  input('url', 'https://another.example');
  assert.ok(button('Test connection').props.disabled);
  assert.ok(button('Sync wishlist').props.disabled);
  input('url', url);
  assert.equal(button('Sync wishlist').props.disabled, false);
  button('Sync wishlist').props.onClick();
  assert.deepEqual(app.calls[3].args, { op: 'start_job', kind: 'whisparr' });
});

test('the wishlist opens the same settings page without starting a sync', () => {
  const app = interactiveApp();
  app.openWishlist();
  app.find(app.render(), n => n.props?.title === 'Whisparr settings and wishlist sync').props.onClick();
  const pane = settingsPane(app);
  assert.ok(app.find(pane, n => n.props?.['aria-current'] === 'page' && n.children.includes('Whisparr')));
  app.browseEffect();
  assert.equal(app.calls.length, 0);
  app.find(pane, n => n.props?.title === 'Back to collection').props.onClick();
  assert.ok(app.browser().index.byId.get('@wishlist').active);
});

test('Display inverts all counters immediately and the main meter has no extra percentage',()=>{
  const app=interactiveApp();
  const tree=app.render();
  const progress=app.find(tree,n=>n.props?.className==='sc-progress');
  assert.equal(app.find(progress,n=>n.type==='small'),undefined);
  assert.equal(tree.props['data-counter-format'],'counts');
  app.find(tree,n=>n.props?.['aria-label']==='Completionist settings').props.onClick();
  app.find(settingsPane(app),n=>n.children?.includes('Display')).props.onClick();
  const toggle=()=>app.find(settingsPane(app),n=>n.props?.type==='checkbox').props;
  assert.equal(toggle().checked,false);
  toggle().onChange({target:{checked:true}});
  assert.equal(app.render().props['data-counter-format'],'percent');
  assert.equal(toggle().checked,true);
  toggle().onChange({target:{checked:false}});
  assert.equal(app.render().props['data-counter-format'],'counts');
  assert.equal(app.calls.length,0);
});

test('settings sections can switch, save catalog pacing and return via the sidebar', async () => {
  const app = interactiveApp();
  const open = () => app.find(app.render(), n => n.props?.['aria-label'] === 'Completionist settings').props.onClick();
  open();
  const pane = settingsPane(app);
  app.find(pane, n => n.children?.includes('Catalog')).props.onClick();
  assert.ok(app.find(settingsPane(app), n => n.props?.['aria-current'] === 'page' && n.children.includes('Catalog')));
  const form = () => section(app, 'CatalogSettings');
  const input = () => app.find(form(), n => n.props?.type === 'number');
  input().props.onChange({target:{value:'2.5'}});
  const save = form().props.onSubmit({preventDefault() {}});
  assert.deepEqual(app.calls[0].args, {op:'settings', request_interval:2.5});
  app.calls[0].finish(null, {ok:true});
  await save;
  assert.ok(app.find(form(), n => n.props?.role === 'status'));
  const browser = app.browser();
  assert.equal(browser.config.pageTitle, 'Settings');
  assert.ok(!browser.index.byId.get('t').active);
  browser.open(browser.index.byId.get('t'));
  assert.ok(app.browser().index.byId.get('t').active);
  open();
  app.openWishlist();
  assert.ok(app.browser().index.byId.get('@wishlist').active);
});

test('a settings URL restores the requested section without browsing a saved tracker', async () => {
  const app = interactiveApp({startUrl:'https://example.com/plugins/stash-completionist?tracker=t&page=2&settings=catalog'});
  app.render();
  app.loadEffect();
  app.calls[0].finish(null, {jobs:[],sources:[],trackers:[{id:'t', name:'Artist', kind:'performer'}],views:[]});
  await flush();
  const pane = settingsPane(app);
  assert.ok(app.find(pane, n => n.children?.includes('Catalog') && n.props['aria-current']));
  section(app, 'WhisparrSettings');
  app.effects.find(fn => fn.name === 'loadSettings')();
  app.browseEffect();
  assert.equal(app.calls.length,1);
  app.find(pane, n => n.props?.title === 'Back to collection').props.onClick();
  app.render();
  app.browseEffect();
  assert.equal(app.calls[1].args.page,1);
  assert.equal(app.calls[1].args.tracker,'t');
});
