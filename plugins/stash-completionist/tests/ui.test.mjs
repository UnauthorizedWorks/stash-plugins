import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';

function renderApp(tracked = false) {
  let route, patch, hook = 0;
  const React = {memo:fn=>fn,useMemo:fn=>fn(),
    createElement: (type, props, ...children) => ({type, props: props || {}, children}),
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
  runInNewContext(readFileSync(new URL('../ui/completionist.js',import.meta.url),'utf8'), {window:{PluginApi:api}, console});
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

function interactiveApp({filters,facets=[],savedView,folders=[],startUrl}={}) {
  let app, cursor=0;
  const values=[], calls=[], effects=[], timers=[];
  const timeouts=new Map();
  const React={memo:fn=>fn,useMemo:fn=>fn(),createElement:(type,props,...children)=>({type,props:props||{},children}),Component:class{},Fragment:Symbol(),Children:{toArray:x=>x||[]},
    useState:initial=>{const index=cursor++;if(!(index in values)){
      let value=typeof initial==='function'?initial():initial;
      if(!startUrl&&index===0)value={sources:[],trackers:[{id:'t',source:'source',name:'Sample Artist',kind:'performer',complete:true,counters:{k:0,m:0,n:1}}],views:savedView?[savedView]:[],folders,jobs:[]};
      if(!startUrl&&index===2&&savedView)value=savedView.id;
      if(!startUrl&&index===1)value='t';
      if(value?.performer_mode&&filters)value={...value,...filters};
      if(!startUrl&&index===4)value={tracker:'t',rows:facets};
      if(!startUrl&&value?.scenes)value={scenes:[{id:'s',source:'source',available:false,preference:'unreviewed',local_ids:[],metadata:{},title:'Test'}],total:1,counters:{k:0,m:0,n:1}};
      values[index]=value;
    }return [values[index],update=>{values[index]=typeof update==='function'?update(values[index]):update;}];},
    useRef:initial=>{const index=cursor++;if(!(index in values))values[index]={current:initial};return values[index];},useEffect:(fn)=>effects.push(fn)};
  let suggested;
  const api={React,register:{route:(path,component)=>app=component},patch:{before:()=>{}}};
  runInNewContext(readFileSync(new URL('../ui/completionist.js',import.meta.url),'utf8'),{window:{PluginApi:api,location:startUrl&&new URL(startUrl)},console,URL,URLSearchParams,AbortController,document:{visibilityState:'visible'},setInterval:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearInterval:()=>{},
    prompt:(label,initial)=>{suggested=initial;return null;},setTimeout:(fn,ms)=>{timeouts.set(fn,ms);return fn;},clearTimeout:fn=>timeouts.delete(fn),
    fetch:(url,options)=>new Promise((resolve,reject)=>{
      const {signal}=options;
      signal?.addEventListener('abort',()=>reject(signal.reason));
      calls.push({args:JSON.parse(options.body).variables.args,signal,fail:reject,finish:(error,data={changed:1})=>resolve({ok:true,json:async()=>({data:{runPluginOperation:error?{error}:data}})})});
    })});
  function render(){cursor=0;effects.length=0;return app();}
  function find(node,predicate){if(!node)return; if(predicate(node))return node;for(const child of [node.children||[],node.props?.empty].flat(2)){if(typeof child==='object'){const match=find(child,predicate);if(match)return match;}}}
  function runTimer(){
    const [fn]=[...timeouts].sort((a,b)=>a[1]-b[1])[0]||[];
    assert.ok(fn,'expected a scheduled timeout');
    timeouts.delete(fn);fn();
  }
  function open(kind) {
    const field=find(render(),n=>n.type?.name==='FacetDropdown'&&n.props.kind===kind);
    find(field.type(field.props),n=>n.type==='input').props.onFocus();
    return render();
  }
  function cardControl(name) {
    const card=find(render(),n=>n.type?.name==='SceneCard');
    return find(card.type(card.props),n=>n.props?.['aria-label']===name).props;
  }
  return {render,open,cardControl,find,calls,effects,timers,timeouts,runTimer,
    loadEffect:()=>effects.find(fn=>fn.toString().includes('restoreNavigation')&&!fn.toString().includes('popstate'))(),
    countEffect:()=>effects.find(fn=>fn.toString().includes('counts_pending'))(),
    facetEffect:()=>effects.find(fn=>fn.toString().includes("'facets'"))(),
    browseEffect:()=>effects.find(fn=>fn.toString().includes("'browse'"))(),suggested:()=>suggested};
}
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
test('review feedback is immediate and repeated clicks save in order',async()=>{
  const app=interactiveApp();
  const card=()=>app.find(app.render(),n=>n.type?.name==='SceneCard');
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
  const app=interactiveApp();const card=()=>app.find(app.render(),n=>n.type?.name==='SceneCard');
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
  const card=app.find(app.render(),n=>n.type?.name==='SceneCard');
  const imageFor=scene=>app.find(card.type({...card.props,scene:{...card.props.scene,...scene}}),n=>n.type==='img');
  let image=imageFor({image_url:'https://stashdb.org/images/example'});
  assert.equal(image.props.src,'https://stashdb.org/images/example');
  assert.equal(image.props.loading,'lazy');
  image=imageFor({image_url:'https://stashdb.org/images/example',thumbnail:'source/scene.jpg'});
  assert.equal(image.props.src,'/plugin/stash-completionist/assets/thumbnails/source/scene.jpg');
  assert.equal(imageFor({image_url:'javascript:alert(1)'}),undefined);
});


test('returning to a visited page uses the cache and new pages reuse facets',async()=>{
  const app=interactiveApp();
  app.render();app.browseEffect();app.facetEffect();await flush();
  assert.equal(app.calls[0].args.include_facets,false);
  assert.deepEqual(app.calls[1].args,{op:'facets',tracker:'t'});
  const result={scenes:[],total:75,counters:{k:0,m:0,n:75}};
  app.calls[0].finish(null,result);app.calls[1].finish(null,[]);await flush();
  let pager=app.find(app.render(),n=>n.type?.name==='Pagination');pager.props.changePage(2);
  app.render();app.browseEffect();app.facetEffect();await flush();
  assert.equal(app.calls.length,3);assert.equal(app.calls[2].args.include_facets,false);
  app.calls[2].finish(null,result);await flush();
  pager=app.find(app.render(),n=>n.type?.name==='Pagination');pager.props.changePage(1);
  app.render();app.browseEffect();await flush();
  assert.equal(app.calls.length,3,'cached page should not launch another plugin process');
});


test('only the jobs sidebar schedules polling; the scene page has no refresh timer',()=>{
  const app=interactiveApp();const tree=app.render();
  for(const effect of [...app.effects])effect();
  assert.equal(app.timers.length,0,'mounting the scene page must not schedule periodic refreshes');
  const jobs=app.find(tree,n=>n.type?.name==='Jobs');
  app.effects.length=0;jobs.type(jobs.props);
  for(const effect of [...app.effects])effect();
  assert.equal(app.timers.length,0,'idle sidebar must not spawn relay processes');
  const active=interactiveApp();
  const live=active.find(active.render(),n=>n.type?.name==='Jobs');
  active.effects.length=0;
  live.type({...live.props,jobs:[{id:'one',status:'running',kind:'full'}]});
  for(const effect of active.effects)effect();
  assert.equal(active.timers.length,1);assert.equal(active.timers[0].ms,2000);
});


test('sidebar wishlist opens a global browse without tracker-only actions',async()=>{
  const app=interactiveApp();
  app.find(app.render(),n=>n.type==='button'&&n.children[0]==='♡ Wishlisted').props.onClick();
  const tree=app.render();
  assert.ok(app.find(tree,n=>n.type==='h1'&&n.children[0]==='Wishlisted'));
  assert.equal(app.find(tree,n=>n.type==='button'&&n.children[0]==='Remove tracker'),undefined);
  app.browseEffect();app.facetEffect();await flush();
  assert.equal(app.calls.length,1);
  assert.equal(app.calls[0].args.tracker,'@wishlist');
  assert.equal(app.calls[0].args.include_facets,false);
});

test('refreshing after a review keeps the existing scene grid visible',async()=>{
  const app=interactiveApp();app.render();app.browseEffect();await flush();
  const scene={id:'s',source:'source',available:false,preference:'unreviewed',local_ids:[],metadata:{},title:'Test'};
  app.calls[0].finish(null,{scenes:[scene],total:1,counters:{k:0,m:0,n:1},facets:[]});await flush();
  let card=app.find(app.render(),n=>n.type?.name==='SceneCard');
  app.cardControl('Wishlist').onClick();await flush();app.calls[1].finish();await flush();
  app.render();app.browseEffect();await flush();
  card=app.find(app.render(),n=>n.type?.name==='SceneCard');
  assert.ok(card,'background reconciliation must not unmount the scene cards');
  assert.equal(card.props.scene.preference,'wishlisted');
  assert.equal(app.find(app.render(),n=>n.props?.role==='status'&&n.children[0]==='Loading scenes…'),undefined);
  app.calls[2].finish(null,{scenes:[{...scene,preference:'wishlisted'}],total:1,counters:{k:0,m:1,n:1},facets:[]});await flush();
  assert.ok(app.find(app.render(),n=>n.type?.name==='SceneCard'));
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
  assert.equal(browser.index.children.get('saved')[0].name,savedFixture.name);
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
  assert.equal(app.find(tree,n=>n.type?.name==='EditableTitle').props.name,savedFixture.name);
  assert.equal(app.find(tree,n=>n.props?.role==='alert'),undefined);
  app.browseEffect();await flush();
  assert.deepEqual(app.calls.map(c=>c.args.op),['dashboard','dashboard','dashboard','browse']);
  const args=app.calls[3].args;
  assert.equal(args.tracker,'t');assert.equal(args.page,3);assert.equal(args.page_size,40);
  assert.deepEqual(args.filters,savedFixture.filters);
});
test('slow or failed filter counts never block scenes, and retry only reloads filters',async()=>{
  const app=interactiveApp({startUrl});app.render();app.loadEffect();
  app.calls[0].finish(null,dashboard);await flush();
  app.render();app.browseEffect();app.facetEffect();
  const scene={id:'s',source:'source',available:false,local_ids:[],metadata:{},title:'Example'};
  app.calls[1].finish(null,{scenes:[scene],total:81,counters:{k:0,m:0,n:81}});await flush();
  const ready=app.render();
  assert.ok(app.find(ready,n=>n.type?.name==='SceneCard'));
  assert.ok(app.find(ready,n=>n.children?.[0]==='Loading filters…'));
  for(let i=2;i<5;i++){
    if(i>2){app.runTimer();await flush();}
    app.calls[i].finish('Busy');await flush();
  }
  const failed=app.render();
  assert.ok(app.find(failed,n=>n.type?.name==='SceneCard'));
  app.find(failed,n=>n.children?.[0]==='Retry').props.onClick();
  app.render();app.facetEffect();
  app.calls[5].finish(null,[{kind:'tag',id:'a',name:'Example tag'}]);await flush();
  assert.ok(app.find(app.open('tag'),n=>n.type==='label'&&n.props.key==='a'));
  assert.equal(app.calls.filter(c=>c.args.op==='browse').length,1);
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
  app.find(app.render(),n=>n.type==='button'&&n.children[0]==='♡ Wishlisted').props.onClick();
  let tree=app.render();assert.ok(app.find(tree,n=>n.type?.name==='Modal'&&n.props.title==='Unsaved changes'));
  assert.ok(app.find(tree,n=>n.type?.name==='EditableTitle'));
  app.find(tree,n=>n.type==='button'&&n.children[0]==='Keep editing').props.onClick();
  assert.equal(app.find(app.render(),n=>n.type?.name==='Modal'&&n.props.title==='Unsaved changes'),undefined);
  app.find(app.render(),n=>n.type==='button'&&n.children[0]==='♡ Wishlisted').props.onClick();
  app.find(app.render(),n=>n.type==='button'&&n.children[0]==='Discard changes').props.onClick();
  assert.ok(app.find(app.render(),n=>n.type==='h1'&&n.children[0]==='Wishlisted'));
});
test('inline rename calls the name-only operation without saving pending filters',async()=>{
  const app=interactiveApp({savedView:savedFixture,filters:{search:'edited'}});
  app.find(app.render(),n=>n.type?.name==='EditableTitle').props.save('Renamed');await flush();
  assert.equal(app.calls.length,0);
  app.find(app.render(),n=>n.type==='button'&&n.children[0]==='Save').props.onClick();await flush();
  assert.equal(app.calls[0].args.op,'save_view');assert.equal(app.calls[0].args.name,'Renamed');assert.equal(app.calls[0].args.filters.search,'edited');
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

test('studio branches select descendants and preserve siblings when a child is cleared',async()=>{
  const facets=[{kind:'studio',id:'parent',name:'Parent'},{kind:'studio',id:'a',name:'Child A',parent_id:'parent'},{kind:'studio',id:'b',name:'Child B',parent_id:'parent'},{kind:'studio',id:'g',name:'Grandchild',parent_id:'a'}];
  const app=interactiveApp({facets});
  const checkbox=(tree,id)=>app.find(tree,n=>n.type==='label'&&n.props.key===id).children[0];
  let tree=app.open('studio');
  assert.equal(app.find(tree,n=>n.props?.id==='sc-child-studios'),undefined);
  checkbox(tree,'parent').props.onChange();tree=app.render();
  for(const id of ['parent','a','b','g'])assert.equal(checkbox(tree,id).props.checked,true);
  checkbox(tree,'a').props.onChange();tree=app.render();
  assert.equal(checkbox(tree,'b').props.checked,true);
  assert.equal(checkbox(tree,'g').props.checked,false);
  assert.equal(checkbox(tree,'parent').props['aria-checked'],'mixed');
  const node={};checkbox(tree,'parent').props.ref(node);assert.equal(node.indeterminate,true);
  app.browseEffect();await flush();
  assert.equal(app.calls[0].args.filters.studio_descendants,false);
  assert.deepEqual(Array.from(app.calls[0].args.filters.studio).sort(),['b','parent']);
  app.calls[0].finish(null,{scenes:[],total:0,counters:{k:0,m:0,n:0},facets});await flush();tree=app.render();
  checkbox(tree,'parent').props.onChange();tree=app.render();
  assert.equal(checkbox(tree,'parent').props.checked,true);
  checkbox(tree,'parent').props.onChange();tree=app.render();
  for(const id of ['parent','a','b','g'])assert.equal(checkbox(tree,id).props.checked,false);
});

test('legacy saved studio subtree filters display every descendant as selected',()=>{
  const app=interactiveApp({filters:{studio:['p'],studio_descendants:true},facets:[{kind:'studio',id:'p',name:'Parent'},{kind:'studio',id:'c',name:'Child',parent_id:'p'}]});
  const tree=app.open('studio');
  const child=app.find(tree,n=>n.type==='label'&&n.props.key==='c').children[0];
  assert.equal(child.props.checked,true);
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

test('studio and tag filters use dropdowns and new tracker filters hide ignored',()=>{
  const app=interactiveApp();let tree=app.render();
  assert.ok(app.find(tree,n=>n.type?.name==='FacetDropdown'&&n.props.kind==='studio'));
  assert.ok(app.find(tree,n=>n.type?.name==='FacetDropdown'&&n.props.kind==='tag'));
  assert.equal(app.find(tree,n=>n.props?.['aria-label']==='Show ignored').props['aria-pressed'],false);
});


test('scene pairings dropdown contains gender and match controls',()=>{
  const app=interactiveApp();const tree=app.open('performer');
  const dropdown=app.find(tree,n=>n.type?.name==='FacetDropdown'&&n.props.kind==='performer');
  assert.ok(dropdown);
  assert.ok(app.find(dropdown,n=>n.props?.['aria-label']==='Scene pairing genders'));
  assert.ok(app.find(dropdown,n=>n.props?.['aria-label']==='performer match mode'));
  assert.equal(app.find(dropdown,n=>n.props?.['aria-label']==='Search performer filters'),undefined);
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
  const app=interactiveApp();const card=app.find(app.render(),n=>n.type?.name==='SceneCard');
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


test('gender icon filters allow combinations and preserve selected pairings',()=>{
  const facets=[{kind:'performer',id:'f',name:'Female performer',gender:'FEMALE'},{kind:'performer',id:'m',name:'Male performer',gender:'MALE'},{kind:'performer',id:'u',name:'Unknown performer',gender:null}];
  const app=interactiveApp({facets,filters:{performer:['f']}});let tree=app.open('performer');
  const toggle=(label)=>app.find(tree,n=>n.props?.['aria-label']===`Show ${label} pairings`);
  assert.equal(toggle('Female').props['aria-pressed'],true);
  toggle('Female').props.onClick();tree=app.render();
  assert.equal(app.find(tree,n=>n.type==='label'&&n.props.key==='f'),undefined);
  assert.ok(app.find(tree,n=>n.type==='label'&&n.props.key==='m'));
  assert.ok(app.find(tree,n=>n.type==='label'&&n.props.key==='u'));
  toggle('Unknown').props.onClick();tree=app.render();
  assert.equal(app.find(tree,n=>n.type==='label'&&n.props.key==='u'),undefined);
  toggle('Female').props.onClick();tree=app.render();
  assert.equal(app.find(tree,n=>n.type==='label'&&n.props.key==='f').children[0].props.checked,true);
});


test('Any All switches toggle the match mode for pairings and tags',()=>{
  const app=interactiveApp();let tree=app.render();
  for(const kind of ['performer','tag']) {
    tree=app.open(kind);
    const control=app.find(tree,n=>n.type?.name==='MatchSwitch'&&n.props.kind===kind);
    const rendered=control.type(control.props);
    const toggle=app.find(rendered,n=>n.props?.role==='switch');
    assert.equal(toggle.props['aria-checked'],false);
    toggle.props.onClick();tree=app.render();
    const updated=app.find(tree,n=>n.type?.name==='MatchSwitch'&&n.props.kind===kind);
    assert.equal(updated.props.value,'all');
    app.find(updated.type(updated.props),n=>n.props?.role==='switch').props.onClick();tree=app.render();
    assert.equal(app.find(tree,n=>n.type?.name==='MatchSwitch'&&n.props.kind===kind).props.value,'any');
  }
});

test('dropdown background clicks retain focus while buttons remain focusable',()=>{
  const app=interactiveApp();const dropdown=app.find(app.render(),n=>n.type?.name==='FacetDropdown');
  const rendered=dropdown.type({...dropdown.props,children:dropdown.children});
  const panel=app.find(rendered,n=>n.props?.className==='sc-facet-dropdown-menu');
  let prevented=false;
  panel.props.onMouseDown({target:{closest:()=>null},preventDefault:()=>{prevented=true;}});
  assert.equal(prevented,true);
  prevented=false;
  panel.props.onMouseDown({target:{closest:selector=>selector==='label'?null:{}},preventDefault:()=>{prevented=true;}});
  assert.equal(prevented,false);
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
  assert.equal(app.find(tree,n=>n.type?.name==='SceneCard').props.selected,true);
});


test('completion segments include ignored at the right and use total catalog size',()=>{
  const app=interactiveApp();const component=app.find(app.render(),n=>n.type?.name==='CompletionBar');
  const tree=component.type({c:{k:4,m:2,n:8,total:10}});
  assert.deepEqual(Array.from(tree.children[0].children,n=>n.props['aria-label']),['4 available','2 wishlisted','2 unreviewed','2 ignored']);
  assert.equal(tree.children[0].children[0].props.style.width,'40%');
  assert.equal(component.type({c:{k:0,m:0,n:0,total:0}}).children[0].children.length,4);
});

test('URL navigation restores saved views, tracker pages and rejects stale IDs',()=>{
  const source=readFileSync(new URL('../ui/completionist.js',import.meta.url),'utf8');
  const fn=source.slice(source.indexOf('function restoreNavigation('),source.indexOf('function App()'));
  const context={URL};const validation="const validPageSize=value=>Number.isInteger(Number(value))&&Number(value)>=1&&Number(value)<=1000?Number(value):null;";runInNewContext(validation+fn+';this.restore=restoreNavigation;',context);
  const state={trackers:[{id:'t'}],views:[{id:'v',tracker:'t',filters:{tag:['tag']}}]};
  let nav=context.restore('https://example.com/plugins/stash-completionist?tracker=wrong&view=v&page=3',state);
  assert.equal(nav.tracker,'t');assert.equal(nav.view.id,'v');assert.equal(nav.page,3);assert.equal(nav.pageSize,20);
  assert.equal(context.restore('https://example.com/?tracker=t&pageSize=120',state,40).pageSize,120);
  assert.equal(context.restore('https://example.com/?tracker=t&pageSize=invalid',state,40).pageSize,40);
  nav=context.restore('https://example.com/?tracker=t&page=-2',state);assert.equal(nav.page,1);
  nav=context.restore('https://example.com/?tracker=deleted&view=deleted&page=4',state);assert.equal(nav.tracker,'');assert.equal(nav.page,1);
  nav=context.restore('https://example.com/?tracker=%40wishlist&page=2',state);assert.equal(nav.tracker,'@wishlist');assert.equal(nav.page,2);
});


test('gender shortcuts enable and disable every gender without clearing selections',()=>{
  const app=interactiveApp({filters:{performer:['p']},facets:[{kind:'performer',id:'p',name:'Person',gender:'FEMALE'}]});
  let tree=app.open('performer');
  const control=label=>app.find(tree,n=>n.props?.['aria-label']===label);
  assert.equal(control('Enable all genders').props.disabled,true);
  assert.equal(control('Disable all genders').props.disabled,false);
  control('Disable all genders').props.onClick();tree=app.render();
  assert.equal(control('Disable all genders').props.disabled,true);
  assert.equal(app.find(tree,n=>n.type==='label'&&n.props.key==='p'),undefined);
  control('Enable all genders').props.onClick();tree=app.render();
  assert.equal(control('Enable all genders').props.disabled,true);
  assert.equal(app.find(tree,n=>n.type==='label'&&n.props.key==='p').children[0].props.checked,true);
});


test('gender shortcuts retain input focus when disabling themselves',()=>{
  const app=interactiveApp();const tree=app.open('performer');
  for(const label of ['Enable all genders','Disable all genders']){
    const control=app.find(tree,n=>n.props?.['aria-label']===label);
    let prevented=false;control.props.onMouseDown({preventDefault:()=>{prevented=true;}});
    assert.equal(prevented,true);
    assert.equal(control.children[0].type,'svg');
  }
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


test('only the open filter creates options, and closing it clears search',()=>{
  const facets=Array.from({length:2000},(_,i)=>({kind:i%2?'tag':'studio',id:String(i),name:'Item '+i}));
  const app=interactiveApp({facets});
  const option=tree=>app.find(tree,n=>n.type==='label');
  const tag=tree=>app.find(tree,n=>n.type?.name==='FacetDropdown'&&n.props.kind==='tag');
  assert.equal(option(app.render()),undefined);
  const open=tag(app.open('tag'));
  assert.equal(option(open).props.key,'1');
  open.props.onSearch('Item 1999');
  const filtered=tag(app.render());
  assert.equal(option(filtered).props.key,'1999');
  filtered.type(filtered.props).props.onBlur({currentTarget:{contains:()=>false}});
  assert.equal(option(app.render()),undefined);
  assert.equal(option(tag(app.open('tag'))).props.key,'1');
});
