import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Exercise the shared browser from each independently generated plugin bundle.
function load(slug, storage = new Map(), fetch) {
  const bundle = readFileSync(new URL(`../plugins/stash-${slug}/ui/${slug}.js`, import.meta.url), 'utf8');
  const React = {
    Component: class {}, memo: f => f, useMemo: f => f(), useEffect() {},
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: current => ({current}), createElement: (type, props, ...children) => ({type, props, children}),
  };
  const ctx = {
    URL, URLSearchParams, fetch, queueMicrotask,
    window: {innerWidth: 1400, location: new URL('http://local/plugins/stash-' + slug),
      PluginApi: { React, register: {}, patch: {before() {}, after() {}} }},
    localStorage: {getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v)},
  };
  const entries = slug === 'completionist' ? 'completionEntries' : 'tierEntries';
  runInNewContext(bundle.replace(/api\.register\.route\(PATH,\s*App\);/, `globalThis.lib = {
    libraryIndex, visibleEntries, folderChoices, moveRoots, canFile, selectLibraryRange,
    useLibraryBrowser, LibraryPane, readLibraryPath, libraryQuery, artUrl, artKey, artCache, lookupArt,
    mosaicPieces, artworkBatch, requestArt, entries:${entries}
  };`), ctx);
  return ctx.lib;
}
const sample = [
  {group:'scenes',name:'View 10',id:'v10'},
  {group:'scenes',name:'View 2',id:'v2'},
  {group:'scenes',name:'Z',id:'a',directory:true},
  {group:'scenes',name:'Inbox',id:'b',directory:true,parent:'a'},
  {group:'scenes',name:'With a filter',id:'v3',parent:'b',subjects:[{kind:'tag',id:'41',name:'Long takes'}]},
  {group:'performers',name:'Long takes',id:'v4'},
];
const ids = items => Array.from(items, item=>item.id);
const options = {path:{},groups:[],ready:true,home:true,entries:sample};

test('layouts default independently, survive remounts and never leak to the other plugin', () => {
  const storage=new Map([['stash-completionist.browser.sidebar','details']]);
  const c=load('completionist',storage), t=load('tier-maker',storage);
  const a=c.useLibraryBrowser(options);
  assert.equal(a.sidebar,'tree');
  assert.equal(a.home,'covers');
  a.setSidebar('covers');
  a.setHome('tree');
  a.setWidth('390');
  a.setCollapsed('true');
  const restored=c.useLibraryBrowser(options), other=t.useLibraryBrowser(options);
  assert.deepEqual([restored.sidebar,restored.home,restored.width,restored.hidden], ['covers','tree','390',true]);
  assert.deepEqual([other.sidebar,other.home,other.width,other.hidden], ['tree','covers','268',false]);
  other.setSidebar('covers');
  assert.equal(t.useLibraryBrowser(options).home,'covers');
  assert.equal(c.useLibraryBrowser(options).home,'tree');
});
test('the sidebar tree highlights the folder while browsing and only the child once opened', () => {
  for (const slug of ['completionist','tier-maker']) {
    const lib=load(slug);
    const group=slug==='completionist'?'saved':'scenes';
    for (const home of [true,false]) {
      const entries=sample.map(x=>({...x,group,active:!home&&x.id==='v3'}));
      const browser=lib.useLibraryBrowser({...options,home,entries,path:{[group]:'b'},
        groups:[{id:group,label:'Library',glyph:'scene'}]});
      const pane=lib.LibraryPane({browser,side:true});
      const highlighted=[], current=[];
      function visit(node) {
        if (node?.props?.className?.split(' ').includes('lb-current')) highlighted.push(node.props.key);
        if (node?.props?.['aria-current']==='page') current.push(node.props.title);
        node?.children?.flat().forEach(visit);
      }
      visit(pane);
      assert.deepEqual(highlighted,[home?'b':'v3']);
      assert.deepEqual(current,[home?'Inbox · 1':'With a filter']);
    }
  }
});
test('folder paths, natural sorting and recursive search respect group boundaries', () => {
  const lib=load('tier-maker'), index=lib.libraryIndex(sample);
  const rows=(tree,folded=[],search='',folder='')=>Array.from(
    lib.visibleEntries(index,'scenes',folder,tree,new Set(folded),search),r=>r.x.id);
  assert.deepEqual(rows(false),['a','v2','v10']);
  assert.deepEqual(rows(true),['a','b','v3','v2','v10']);
  assert.deepEqual(rows(true,['a']),['a','v2','v10']);
  assert.deepEqual(rows(false,[],'','b'),['v3']);
  assert.deepEqual(rows(true,['a'],'long takes'),['v3']);
  assert.deepEqual(ids(lib.libraryIndex(sample,true).children.get('scenes')),['a','v10','v2']);
  assert.equal(lib.folderChoices(sample.filter(x=>x.directory)).find(([id])=>id==='b')[1],'Z / Inbox');
  const path=lib.readLibraryPath('?scenes=a&performers=b&saved=../&tab=wrong');
  assert.equal(lib.libraryQuery(path),'scenes=a&performers=b');
});
test('range selection, nested moves and impossible drops', () => {
  const lib=load('tier-maker'), index=lib.libraryIndex(sample);
  const order=['a','b','v3','v2','v10'];
  const selected=lib.selectLibraryRange(order,['a'],'a','v2',true,false);
  assert.deepEqual([...selected],['a','b','v3','v2']);
  assert.deepEqual([...lib.selectLibraryRange(order,selected,'a','v3',false,true)],['a','b','v2']);
  const items=lib.moveRoots(index,selected);
  assert.deepEqual(ids(items),['a','v2']);
  assert.ok(!lib.canFile(index,items,'scenes','b'));
  assert.ok(!lib.canFile(index,items,'performers',''));
  assert.ok(!lib.canFile(index,items,'scenes',''));
  assert.ok(lib.canFile(index,lib.moveRoots(index,['v2']),'scenes','b'));
});
test('Completionist uses the tracked local ID first and scopes other filters by source', () => {
  const lib=load('completionist');
  const result=lib.entries({sources:[{id:'one',endpoint:'https://BOX.test/graphql/'}],
    trackers:[{id:'t',source:'one',kind:'studio',remote_id:'match',local_id:11,name:'A'}],
    views:[{id:'v',name:'View',tracker:'t',filters:{performer:['p','p'],studio:['match','s'],tag:['tag']}}],
    filter_names:[['one','tag','tag','Correct'],['two','tag','tag','Wrong']]},'t','v');
  assert.equal(result[0].group,'companies');
  const view=result[1];
  assert.deepEqual(ids(view.subjects),['11','p','s','tag']);
  assert.equal(view.subjects[0].endpoint,undefined);
  assert.equal(view.subjects[1].endpoint,'https://box.test/graphql');
  assert.equal(view.subjects[3].name,'Correct');
  assert.ok(view.active);
});
test('Tier Maker takes only positive subjects in artwork priority order', () => {
  const lib=load('tier-maker');
  const [view]=lib.entries({views:[{kind:'scenes',name:'Import',id:'v',filters:{
    performers:[{id:'2',name:'Robin'}], tags:[{id:'10',name:'Archive'}],
    base:{performers:{modifier:'EXCLUDES',value:['1']},studios:{modifier:'INCLUDES',value:['4','5'],excludes:['5']},
      NOT:{tags:{modifier:'INCLUDES_ALL',value:['8']}}}
  }}]},'scenes','v');
  assert.deepEqual(ids(view.subjects),['2','4','10']);
});
test('mosaics skip missing and broken tag images, retain placeholders and cap miniatures at two', () => {
  const lib=load('completionist');
  const branch=Array.from({length:500},(_,id)=>({kind:'studio',id:String(id),endpoint:'https://box.test'}));
  assert.equal(lib.artworkBatch(branch,4,new Set()).length,4);
  const subjects=['studio','tag','performer','tag','tag','tag','tag'].map((kind,i)=>({kind,id:String(i)}));
  for (const x of subjects) {
    const path=['/studio/0?default=true','https://outside.test/img',null,'/missing','/ok','/last','/extra'][+x.id];
    lib.artCache.set(lib.artKey(x),{record:{...x,image_path:path}});
  }
  const pieces=n=>Array.from(lib.mosaicPieces(subjects,n,new Set(['http://local/missing'])),x=>x.src);
  assert.deepEqual(pieces(2),['','']);
  assert.deepEqual(pieces(4),['','','http://local/ok','http://local/last']);
  assert.equal(lib.mosaicPieces([subjects[1]],4,new Set()).length,0);
});
test('both panes batch local image requests, and ambiguous StashBox matches stay blank', async () => {
  const calls=[],endpoint='https://box.test/graphql';
  const lib=load('completionist',undefined,async (url,options)=>{
    assert.equal(url,'/graphql');
    const {variables,query}=JSON.parse(options.body);
    calls.push(variables.ids);
    const rows=query.includes('stash_ids_endpoint')
      ? [endpoint+'/',endpoint,endpoint,'https://different.test/graphql'].map((url,i)=>({
          id:String(i),stash_ids:[{endpoint:url,stash_id:i===0?'unique':i===3?'wrong':'duplicate'}]}))
      : variables.ids.map(id=>({id,name:'Local '+id}));
    return {ok:true,json:async()=>({data:{matches:{count:rows.length,rows}}})};
  });
  const a={kind:'performer',id:'7'}, b={kind:'performer',id:'8'};
  await Promise.all([[a],[a,b]].map(items=>new Promise(resolve=>lib.requestArt(items,resolve))));
  assert.deepEqual(calls,[['7','8']]);
  const matches=await lib.lookupArt(['unique','duplicate','wrong'].map(id=>({kind:'studio',id,endpoint})));
  assert.equal(matches.size,1);
  assert.equal(matches.get('studio|'+endpoint+'|unique').id,'0');
  assert.ok(!matches.has('studio|'+endpoint+'|wrong'));
  assert.ok(!matches.has('studio|'+endpoint+'|duplicate'));
});
