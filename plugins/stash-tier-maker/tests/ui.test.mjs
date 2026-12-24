import { app, source } from './harness.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
const t = app();

test('the home route reads the library without matching candidates or opening a board', async () => {
  const calls = [];
  let effect, saved;
  const ui = app(async (_, opts) => {
    const {variables: {args}} = JSON.parse(opts.body);
    calls.push(args);
    return {ok:true, json:async()=>({data:{runPluginOperation:{views:[],folders:[]}}})};
  }, {
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useMemo: fn => fn(), useRef: current => ({current}),
    useEffect(fn) {effect ??= fn;},
    createElement(type,props,...children) {return {type,props,children};},
  }, {AbortController});
  const tree=ui.Workspace({home:true, selection:{kind:'scenes',view:'',filters:{}},
    history:{location:{search:'?performers=a'}}, setLibrary:lib=>{saved=lib;}});
  const pane=tree.children[1].children.find(node=>node?.type?.name==='LibraryPane');
  const browser=pane.props.browser;
  assert.equal(browser.config.path.performers,'a');
  assert.deepEqual(Array.from(browser.config.groups,g=>g.fixed.name),['All scenes','All performers','All studios']);
  const cleanup=effect();
  await new Promise(setImmediate);
  cleanup();
  assert.ok(saved);
  assert.deepEqual(calls, [{op:'library',kind:'scenes',view:'',snapshot:false}]);
});
function boardReply(data) {
  return { ok: true, json: async () => ({ data: { runPluginOperation: data } }) };
}
async function openingBoard(rows, open, moves = []) {
  const snapshot = { tiers: [{id: 'S'}], rows, hand: ['2'], rev: 3, generation: 5 };
  const pool = Promise.withResolvers(), next = Promise.withResolvers(), requests = [], slots = [];
  let index, effect, rendered;
  const ui = app(async (_, opts) => {
    const {variables: {args}} = JSON.parse(opts.body);
    if (!args) return pool.promise;
    requests.push(args);
    if (args.op === 'next') return next.promise;
    if (args.op === 'move' && moves.length) return moves.shift().promise;
    if (args.op === 'open' && open) return open.promise;
    const data = args.op === 'library' ? { views: [], orders: {}, snapshot }
      : args.op === 'move' ? { move: args, rev: args.rev + 1, generation: args.generation + 1, hand: [] }
      : { rev: 4, generation: 7, hand: [], remaining: 1, upcoming: ['3'], skipped: 0 };
    return boardReply(data);
  }, {
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }];
    },
    useMemo: fn => fn(),
    useRef(value) { return slots[index++] ??= {current: value}; },
    useEffect(fn) { effect ??= fn; },
    createElement(type, props) { if (type === ui.Board) rendered = props; },
  }, {AbortController});
  const render = async () => {
    await new Promise(setImmediate);
    index = 0;
    ui.Workspace({selection: {kind: 'scenes', view: 'all', filters: {}},
      history: {location: {}}, collapsed: true, setLibrary() {}});
    return rendered;
  };
  await render();
  const cleanup = effect();
  return {render, cleanup, requests, pool, next};
}
test('All scenes renders a resumable board and saves a drag before matching finishes', async () => {
  const {render, cleanup, requests, pool, next} = await openingBoard({ S: ['1'] });
  const early = await render();
  assert.equal(early.opening, true);
  assert.equal(early.busy, false);
  assert.deepEqual([...early.visible], ['2', '1']);
  early.act('move', {item: '2', tier: 'S'});
  const saved = await render();
  assert.equal(saved.placementStatus, 'saved');
  assert.deepEqual([...saved.board.rows.S], ['1', '2']);
  assert.deepEqual(requests.map(a => a.op), ['library', 'move']);
  pool.resolve({ok: true, json: async () => ({data: {findScenes: {count: 3, scenes: ['1','2','3'].map(id => ({id}))}}})});
  const done = await render();
  assert.equal(done.opening, false);
  assert.equal(requests[2].generation, 6);
  assert.equal(requests[2].include_rows, false);
  assert.deepEqual([...done.board.rows.S], ['1', '2']);
  assert.equal(done.board.remaining, 1);
  done.act('next', {});
  const preview = await render();
  assert.deepEqual([...preview.board.hand], ['3']);
  assert.equal(preview.board.remaining, 0);
  assert.equal(preview.saving, true);
  assert.equal(preview.placementStatus, 'idle');
  assert.equal(preview.busy, false);
  next.resolve({ok: true, json: async () => ({data: {runPluginOperation: {error: 'Newer revision'}}})});
  const rollback = await render();
  assert.equal(rollback.board.hand.length, 0);
  assert.equal(rollback.board.remaining, 1);
  assert.equal(rollback.busy, true);
  assert.equal(rollback.placementStatus, 'idle');
  cleanup();
});
test('only the final confirmed placement shows Saved, and a failed drag clears it', async () => {
  const first = Promise.withResolvers(), last = Promise.withResolvers(), failed = Promise.withResolvers();
  const { render, cleanup, requests } = await openingBoard({ S: ['1'], A: [] }, null, [first, last, failed]);
  const board = await render();
  assert.equal(board.placementStatus, 'idle');
  board.act('move', { item: '2', tier: 'S' });
  board.act('move', { item: '1', tier: 'A' });
  assert.equal((await render()).placementStatus, 'placing');
  first.resolve(boardReply({ move: requests[1], rev: 4, generation: 6 }));
  assert.equal((await render()).placementStatus, 'placing');
  last.resolve(boardReply({ move: requests[2], rev: 5, generation: 7 }));
  const confirmed = await render();
  assert.equal(confirmed.placementStatus, 'saved');
  confirmed.act('move', { item: '2', tier: 'A' });
  assert.equal((await render()).placementStatus, 'placing');
  failed.resolve(boardReply({ error: 'Newer revision' }));
  const rollback = await render();
  assert.equal(rollback.placementStatus, 'idle');
  assert.deepEqual([...rollback.board.rows.S], ['2']);
  cleanup();
});
test('drawing the next batch during a move keeps the placement pending through the revision check', async () => {
  const move = Promise.withResolvers();
  const { render, cleanup, requests, pool, next } = await openingBoard({ S: ['1'], A: [] }, null, [move]);
  const scenes = [{ id: '1' }, { id: '3' }];
  pool.resolve({ ok: true, json: async () => ({ data: { findScenes: { count: 2, scenes } } }) });
  const board = await render();
  board.act('move', { item: '1', tier: 'A' });
  (await render()).act('next', {});
  move.resolve(boardReply({ move: requests[2], rev: 5, generation: 8 }));
  const drawing = await render();
  assert.equal(requests[3].op, 'next');
  assert.equal(drawing.placementStatus, 'placing');
  next.resolve(boardReply({ hand: ['3'], remaining: 0, rev: 6, generation: 8 }));
  assert.equal((await render()).placementStatus, 'saved');
  cleanup();
});
test('a drag queued during deletion verification uses the refreshed rows and revision', async () => {
  const open = Promise.withResolvers();
  const {render, cleanup, requests, pool} = await openingBoard({ S: ['1','3'] }, open);
  await render();
  pool.resolve({ok: true, json: async () => ({data: {findScenes: {count: 2, scenes: [{id:'1'},{id:'2'}]}}})});
  const checking = await render();
  assert.deepEqual(requests.map(a => a.op), ['library', 'open']);
  checking.act('move', {item: '2', tier: 'S'});
  const refreshed = {rows: {S:['1']}, hand:['2'], rev:4, generation:5, remaining:0, skipped:0};
  open.resolve({ok:true, json: async () => ({data: {runPluginOperation: refreshed}})});
  const done = await render();
  assert.equal(requests[2].rev, 4);
  assert.deepEqual([...done.board.rows.S], ['1', '2']);
  assert.deepEqual(Array.from(t.proposals(done.board, done.visible, 'all'), p => p.id), ['1', '2']);
  cleanup();
});
test('preloads only after visible cards, warms images and retries a failed preload on demand', async () => {
  const calls = [], warmed = [], state = [], map = new Map();
  let index, previous, cleanup;
  const ui = app(async (_, opts) => {
    const {variables: {ids}} = JSON.parse(opts.body);
    calls.push(ids);
    if (calls.length === 3) throw Error('Speculative request failed');
    const scenes = ids.map(id => ({id, paths: {screenshot: 'thumb-' + id}}));
    return {ok: true, json: async () => ({data: {findScenes: {scenes}}})};
  }, {
    useMemo: () => map,
    useState(initial) {
      const i = index++;
      return [state[i] ??= initial, v => { state[i] = typeof v === 'function' ? v(state[i]) : v; }];
    },
    useEffect(fn, deps) {
      if (previous && deps.every((v, i) => previous[i] === v)) return;
      previous = deps;
      cleanup?.();
      cleanup = fn();
    },
  }, {AbortController, Image: class { set src(url) { warmed.push([url, this.fetchPriority]); } }});
  const render = async (now, upcoming) => {
    index = 0;
    const items = ui.useItems('scenes', [now], true, '', [upcoming]);
    assert.equal(items.error, '');
    await new Promise(setImmediate);
  };
  await render('1','2');
  assert.deepEqual(calls, [['1']]);
  await render('1','2');
  assert.deepEqual(warmed, [['thumb-2', 'low']]);
  await render('2','3');
  await render('2','3');
  assert.deepEqual(calls, [['1'], ['2'], ['3']]);
  await render('3','4');
  assert.equal(map.get('3').id, '3');
  assert.deepEqual(calls.at(-1), ['3']);
  cleanup?.();
});
test('sidebar choices override the screen default, with safe fallback for missing or blocked storage', () => {
  const values = new Map();
  const localStorage = { getItem: key => values.get(key) ?? null };
  const ui = app(undefined, {}, { localStorage });
  ui.window.innerWidth = 720;
  assert.equal(ui.sidebarCollapsed(), true);
  values.set('tm-sidebar-collapsed', 'false');
  assert.equal(ui.sidebarCollapsed(), false);
  ui.window.innerWidth = 1300;
  values.set('tm-sidebar-collapsed', 'true');
  assert.equal(ui.sidebarCollapsed(), true);
  const id = 'a'.repeat(32);
  values.set('tm-sidebar-folders', JSON.stringify([null, 'bogus', id, id]));
  assert.deepEqual([...ui.foldedFolders()], [id]);
  values.set('tm-sidebar-folders', '{');
  assert.equal(ui.foldedFolders().size, 0);
  localStorage.getItem = () => { throw Error('Storage disabled'); };
  assert.equal(ui.sidebarCollapsed(), false);
  assert.equal(ui.foldedFolders().size, 0);
});
test('sidebar restores scroll after links load and saves on pagehide and view changes', () => {
  const el = { scrollTop: 0 };
  let saved = '660', cleanup, onHide;
  const ui = app(undefined, {
    useRef: () => ({ current: el }),
    useLayoutEffect: effect => { cleanup = effect(); },
    createElement() {},
  }, { sessionStorage: { getItem: () => saved, setItem: (_, value) => { saved = value; } } });
  ui.window.addEventListener = (name, fn) => { assert.equal(name, 'pagehide'); onHide = fn; };
  ui.window.removeEventListener = (_, fn) => { assert.equal(fn, onHide); onHide = null; };
  ui.Sidebar({ ready: false });
  assert.equal(el.scrollTop, 0);
  assert.equal(cleanup, undefined);
  ui.Sidebar({ ready: true });
  assert.equal(el.scrollTop, 660);
  el.scrollTop = 350;
  onHide();
  assert.equal(saved, '350');
  el.scrollTop = 122;
  cleanup();
  assert.equal(saved, '122');
  assert.equal(onHide, null);
});
test('board links are stable and never include saved filters or names', () => {
  const id = 'a'.repeat(32);
  for (const kind of ['performers', 'scenes']) {
    const root = '/plugins/stash-tier-maker/' + kind;
    assert.equal(t.viewPath(kind), root);
    assert.equal(t.viewPath(kind, id, { q: 'private' }), root + '/' + id);
    assert.equal(t.readView(new URL(root, 'https://stash.test')).view, 'all');
    const selected = t.readView(new URL(root + '/' + id, 'https://stash.test'));
    assert.equal(selected.view, id);
    assert.equal(selected.kind, kind);
  }
});
test('each draft link restores its filters and edit source independently', () => {
  const id = 'b'.repeat(32);
  const f = { q: 'Plus + & # ?/ İzmir', tags: [{ id: '2', name: 'Festival' }], base: { rating100: { modifier: 'IS_NULL' } } };
  const url = new URL(t.viewPath('scenes', 'draft', f, id), 'https://stash.test');
  assert.equal(url.pathname, '/plugins/stash-tier-maker/scenes/draft');
  assert.equal(url.search, '');
  const parsed = t.readView(url);
  assert.equal(t.filterKey(parsed.filters), t.filterKey(f));
  assert.equal(parsed.edited, id);
  assert.equal(t.readView({ pathname: url.pathname, hash: '#filters=oops' }), null);
  for (const invalid of [{ genders: [123] }, { tags: ['Bad'] }, { q: {} }, { rating: 'invalid' }]) {
    assert.equal(t.readView(new URL(t.viewPath('performers', 'draft', invalid), url)), null);
  }
});
test('view titles follow query, selection, imported names, quick filters and the saved name limit', () => {
  assert.equal(t.suggestedTitle('scenes', {}), 'All scenes');
  const f = {
    rating: 'no', played: 'yes', q: 'festival', performers: [{ name: 'Ari' }, { name: 'Sam' }],
    tags: [{ name: 'Live' }], base: { studios: { modifier: 'INCLUDES', value: ['1'] } },
  };
  assert.equal(t.suggestedTitle('scenes', f, { studios: ['Studio A'] }),
    'All unrated, played scenes with Ari or Sam from Studio A tagged Live matching “festival”');
  assert.equal(t.suggestedTitle('performers', { genders: ['NON_BINARY', 'FEMALE'], o: 'yes' }),
    'All non-binary or female performers with an O-count of at least 1');
  assert.equal(t.suggestedTitle('performers', { genders: ['UNSET'] }), 'All performers with no recorded gender');
  assert.equal([...t.suggestedTitle('scenes', { q: '🎞'.repeat(170) })].length, 120);
});
test('Stash sizes the navigation SVG directly in both compact and desktop menus', () => {
  let patch;
  const element = (type, props, ...children) => ({ type, props, children });
  const svg = Symbol('FontAwesomeIcon');
  const api = {
    React: { Component: class {}, memo: fn => fn, createElement: element, Children: { toArray: (v) => v || [] } },
    libraries: {
      Bootstrap: { Nav: { Link: 'link' }, Button: 'button' },
      ReactRouterDOM: { NavLink: 'navlink' },
      FontAwesomeSolid: { faLayerGroup: 'layers' },
      ReactFontAwesome: { FontAwesomeIcon: svg },
    },
    register: { route() {} },
    patch: { before: (name, fn) => { if (name === 'MainNavBar.MenuItems') patch = fn; }, after() {} },
  };
  runInNewContext(source, { window: { PluginApi: api } });
  const [menu] = patch({ children: [] });
  const [icon, label] = menu.children[0].type().children[0].children;
  assert.equal(icon.type, svg);
  assert.equal(icon.props.icon, 'layers');
  assert.equal(icon.props.className, 'fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0');
  assert.equal(label.children[0], 'Tier Maker');
});
const tiers = [
  { id: 'S', low: 90, name: 'S' },
  { id: 'A', low: 80, name: 'A' },
];
test('half-up scores, full tier ranks, singleton and ties', () => {
  const board = { tiers, rows: { S: ['4'], A: ['1', '2', '3'] } };
  const all = t.proposals(board, new Set(), 'all');
  assert.deepEqual(
    Array.from(all, (r) => r.value),
    [95, 89, 85, 80],
  );
  assert.equal(t.proposals(board, new Set(['2']), 'view')[0].value, 85);
  assert.equal(new Set(Array.from({ length: 5000 }, (_, i) => t.rating(89, 80, i, 5000))).size, 10);
  const plus = t.addTier(tiers, 0);
  assert.equal(plus[0].low, 95);
  assert.equal(t.addTier(plus, 0)[0].low, 98);
});
test('a viewport bounds DOM size while preserving 50k global positions', () => {
  const rows = { S: [], A: Array.from({ length: 50000 }, (_, i) => String(i)) };
  for (const top of [0, 300, 80000, 140000]) {
    const grid = t.layout(tiers, rows, 900, 700, top, 70);
    assert.ok(grid[1].height > 250000);
    assert.ok(grid[1].shown.length < 200);
    assert.ok(grid[1].shown.length > 0);
  }
});
test('scrolling back over recently viewed lines keeps the same grid mounted', () => {
  const rows = { S: Array.from({length: 50000}, (_, i) => String(i)), A: [] };
  const initial = {w: 1200, h: 600, top: 0, bottom: 600};
  const shown = d => t.layout(tiers, rows, d.w, d.bottom - d.top, d.top, 60)[0].shown;
  const first = shown(initial);
  assert.equal(first.length, 12 * 20); // Just the viewport and the normal two lines ahead.
  let dim = initial;
  for (let y = 60; y <= 600; y += 60) dim = t.scrollWindow(dim, y, 60);
  assert.deepEqual(shown(dim).slice(0, first.length), first);
  assert.equal(t.scrollWindow(dim, 0, 60), dim);
  assert.equal(t.scrollWindow(dim, 659, 60), dim);
  const farther = t.scrollWindow(dim, 660, 60);
  assert.equal(farther.top, 60);
  const back = t.scrollWindow(farther, 0, 60);
  assert.equal(back.top, 0);
  assert.equal(back.bottom, dim.bottom);
});
test('long scrolls bound retained tiles on wide boards and distant jumps skip unseen lines', () => {
  for (const w of [360, 1440, 3840]) {
    const h = 600, size = 60, columns = w / size;
    let dim = {w, h, top: 0, bottom: h};
    for (let y = 0; y <= 12000; y += size) {
      dim = t.scrollWindow(dim, y, size);
      assert.ok(dim.top <= y && dim.bottom >= y + h);
      const extra = (dim.bottom - dim.top - h) / size;
      assert.ok(extra <= 10 && extra * columns <= 240);
    }
    const jump = t.scrollWindow(dim, 36000, size);
    assert.deepEqual({...jump}, {w, h, top: 36000, bottom: 36600});
    assert.deepEqual({...t.scrollWindow(jump, 0, size)}, {w, h, top: 0, bottom: h});
  }
});
test('all rows fit exact tile boundaries including wraps and the tier divider', () => {
  const rows = { S: ['1', '2', '3'], A: [] };
  const grid = t.layout(tiers, rows, 210, 700, 0, 70);
  assert.equal(grid[0].columns, 3);
  assert.equal(grid[0].height, 73);
  const wrapped = t.layout(tiers, rows, 209, 700, 0, 70);
  assert.equal(wrapped[0].columns, 2);
  assert.equal(wrapped[1].y, 143);
  assert.equal(wrapped[1].height, 73);
  assert.equal(t.layout(tiers, rows, 210, 700, 0, 50)[0].height, 53);
});
test('native cards open beside their tiles and stay within the viewport', () => {
  const place = (left, top, width = 1000) =>
    t.previewPosition({ left, right: left + 70, top }, 340, 300, width, 600);
  assert.deepEqual({ ...place(200, 150) }, { left: 278, top: 150 });
  assert.deepEqual({ ...place(900, 550) }, { left: 552, top: 292 });
  assert.deepEqual({ ...place(140, -10, 360) }, { left: 8, top: 8 });
  assert.deepEqual(
    { ...t.previewPosition({ left: 650, right: 700, top: 330 }, 240, 460, 750, 540) },
    { left: 402, top: 72 },
  );
});
test('moving the drag marker and scrolling reuse unchanged ranked tiles', () => {
  const renders = [];
  const { BoardRows } = app(undefined, {
    // Model React.memo's shallow comparison for each keyed tile.
    memo(render) {
      const cache = new Map();
      return props => {
        const prev = cache.get(props.key);
        if (prev && Object.keys(props).length === Object.keys(prev).length &&
            Object.keys(props).every(key => Object.is(props[key], prev[key]))) return;
        cache.set(props.key, props);
        return render(props);
      };
    },
    createElement(type, props) {
      if (typeof type === 'function') return type(props);
      if (props?.className?.split(' ').includes('tm-tile')) renders.push(props.title);
    },
  });
  const ids = Array.from({ length: 410 }, (_, i) => String(i + 1));
  const tiers = [{id:'S', name:'S', color:'#ffeeff', low:90}];
  const board = {tiers, rows: {S:ids}, remaining:0};
  const records = new Map(ids.map(id => [id, {id, title:id}]));
  const props = {board, positions:{S:ids.map((_, i) => i)}, size:90, show() {},
    record:id => records.get(id), actions:{drag:{current:'1'}, dragging:'1', setDragging(){}}};
  function render(slot, top = 0) {
    const grid = t.layout(tiers, board.rows, 1800, 900, top, 90, {tier:'S',i:0});
    BoardRows({...props, grid, actions:{...props.actions,mark:{key:'S',slot}}});
    return renders.splice(0);
  }
  const initial = render(1);
  assert.equal(initial.length, 240);
  assert.equal(render(2).length, 0);
  assert.deepEqual(render(3, 90), ids.slice(240, 260));
  records.set('5', {id:'5',title:'Loaded title'});
  assert.deepEqual(render(3, 90), ['Loaded title']);
  props.preview = '8';
  assert.deepEqual(render(3, 90), ['8']);
});
test('all boards have adjoining draggable tiles that open the native card on click', () => {
  for (const kind of ['scenes', 'performers', 'studios']) {
    let preview;
    const tiles = [], ranges = [], estimates = [];
    const { Board, BoardRows, BoardTile, stashCard } = app(undefined, {
      createElement(type, props, ...children) {
        if (type === BoardRows || type === BoardTile) return type(props);
        if (props?.className === 'tm-tile') tiles.push(props);
        if (props?.className === 'tm-range') ranges.push(children[0]);
        if (props?.className === 'tm-estimate') estimates.push(children.at(-1));
        return { type, props, children };
      },
      useState: initial => [typeof initial === 'function' ? initial() : initial, v => { preview = v; }],
      useRef: current => ({ current }),
      useMemo: fn => fn(),
      useLayoutEffect() {},
      useEffect() {},
    });
    const board = { tiers: tiers.map(t => ({ ...t, color: '#ffffff' })), rows: { S: ['3', '1', '2'], A: [] },
      hand: [], remaining: 0 };
    const visible = new Set(['1', '2']);
    Board({ kind, board, visible });
    assert.deepEqual(ranges, ['9.0–10.0', '8.0–8.9']);
    assert.deepEqual(estimates, ['9.5', '9.0']);
    assert.deepEqual(estimates, Array.from(t.proposals(board, visible, 'view'), r => (r.value / 10).toFixed(1)));
    assert.equal(tiles[0].style.width, tiles[1].style.left);
    assert.equal(tiles[0].style.height, tiles[1].style.left);
    assert.equal(tiles[0].draggable, true);
    assert.equal(tiles[0].onContextMenu, undefined);
    const anchor = { top: 100, left: 20, right: 90 };
    tiles[0].onClick({ currentTarget: { getBoundingClientRect: () => anchor } });
    assert.equal(preview.id, '1');
    assert.equal(preview.anchor, anchor);
    const record = { id: preview.id };
    const native = Symbol('Stash card');
    const card = stashCard(kind, preview.id, record, native, 240, 1).children[0];
    assert.equal(card.type, native);
    assert.equal(card.props[kind.slice(0, -1)], record);
    assert.equal(card.props[kind === 'scenes' ? 'width' : 'cardWidth'], 240);
  }
});
test('filtered anchors, append to last visible and unplace', () => {
  const rows = { A: ['1', '2', '3', '4'] };
  const m = t.insertion(['3'], 0, '5', 'A');
  assert.deepEqual([...t.moveRows(rows, m).A], ['1', '2', '5', '3', '4']);
  const tail = t.insertion(['3'], 1, '1', 'A');
  assert.deepEqual([...t.moveRows(rows, tail).A], ['2', '3', '1', '4']);
  assert.deepEqual([...t.moveRows(rows, { item: '3', tier: null }).A], ['1', '2', '4']);
});
test('native criteria remain scoped with independent quick filters', () => {
  const f = t.criteria({ base: { studios: { value: ['1'] } }, rating: 'no', o: 'yes', played: 'no' });
  assert.equal(f.AND.studios.value[0], '1');
  assert.equal(f.rating100.modifier, 'IS_NULL');
  assert.equal(f.o_counter.modifier, 'GREATER_THAN');
  assert.equal(f.play_count.modifier, 'EQUALS');
  assert.equal(t.filterKey({ q: 'same', o: 'yes' }), t.filterKey({ o: 'yes', q: 'same' }));
});
test('picker match modes round-trip without changing old views or imported criteria', () => {
  const pair = [{id:'1', name:'Lou'}, {id:'2', name:'Sam'}];
  const filters = {performers:pair, tags:pair, studios:pair};
  const every = {...filters, performer_mode:'all', tag_mode:'all'};
  const where = t.criteria({...every, base:{tags:{modifier:'EXCLUDES', value:['3']}}});
  assert.equal(t.criteria(filters).performers.modifier, 'INCLUDES');
  assert.equal(where.performers.modifier, 'INCLUDES_ALL');
  assert.equal(where.tags.modifier, 'INCLUDES_ALL');
  assert.equal(where.studios.modifier, 'INCLUDES');
  assert.equal(where.AND.tags.modifier, 'EXCLUDES');
  assert.equal(t.suggestedTitle('scenes',every), 'All scenes with Lou and Sam from Lou or Sam tagged Lou and Sam');
  const route = new URL(t.viewPath('scenes','draft',every), 'https://example.test');
  assert.equal(t.filterKey(t.readView(route).filters),t.filterKey(every));
  assert.equal(t.readView(new URL(t.viewPath('scenes','draft',{tag_mode:'bad'}), route)), null);
});
test('studios join across pages, search with context, and save exact branches without tree metadata', async () => {
  const pages = [
    [{id:'3',name:'West',parent_studio:{id:'1'}},{id:'4',name:'Vault',parent_studio:{id:'3'}}],
    [{id:'1',name:'North'},{id:'2',name:'East',parent_studio:{id:'1'}}],
    [{id:'5',name:'South',parent_studio:{id:'99'}}],
  ];
  let requests = 0;
  const ui = app(async (_, opts) => {
    const {query,variables:{filter}}=JSON.parse(opts.body);
    assert.match(query,/parent_studio\{id\}/);
    assert.doesNotMatch(query,/scene_count|performer_count/);
    assert.equal(filter.page, ++requests);
    return {ok:true,json:async()=>({data:{findStudios:{count:5,studios:pages[filter.page-1]}}})};
  }, {createElement: (type,props,...children) => ({type,props,children}),
    useState: v=>[v,()=>{}], useMemo: fn=>fn(), useEffect(){}});
  const saved = [{id:'1',name:'Old name'},{id:'6',name:'Unavailable'}];
  const {tree}=await ui.loadStudios(saved);
  assert.equal(requests,3);
  assert.deepEqual(Array.from(tree.rows,r=>[r.name,r.depth]),[
    ['North',0],['East',1],['West',1],['Vault',2],['South',0],['Unavailable',0],
  ]);
  const search = term => Array.from(ui.searchStudios(tree.rows,term),r=>r.id);
  assert.deepEqual(search('VAult'),['1','3','4']);
  assert.deepEqual(search('north'),['1','2','3','4']);
  assert.deepEqual(search('absent'),[]);
  let rule={field:'studio',op:'any',value:saved};
  const move=(id,side)=>{rule=ui.changeSelection(rule,tree.branch(id).map(v=>tree.byId.get(v)),side);};
  move('1','value');
  assert.equal(rule.value.length,5);
  move('3','remove');
  assert.deepEqual(Array.from(rule.value,x=>x.id).sort(),['1','2','6']);
  move('3','exclude');
  assert.deepEqual(Array.from(rule.exclude,x=>x.id),['3','4']);
  const values=rule.value;
  assert.ok(values.every(x=>Object.keys(x).sort().join(',')==='id,name'));
  const path = ui.viewPath('scenes','draft',{studios:values});
  const reopened = ui.readView(new URL(path,'https://example.test'));
  assert.deepEqual(Array.from(ui.criteria(reopened.filters).studios.value).sort(),['1','2','6']);
});
test('studio cycles and duplicate names produce one result per ID', async () => {
  const studios=[{id:'1',name:'A',parent_studio:{id:'2'}},{id:'2',name:'A',parent_studio:{id:'1'}},
    {id:'3',name:'A',parent_studio:{id:'3'}}];
  const ui=app(async()=>({ok:true,json:async()=>({data:{findStudios:{count:3,studios}}})}));
  const {tree}=await ui.loadStudios([]);
  assert.deepEqual(Array.from(tree.rows,r=>r.id),['1','2','3']);
  assert.deepEqual(Array.from(tree.branch('1')),['1','2']);
  assert.deepEqual(Array.from(tree.branch('3')),['3']);
});
test('picker searches page Stash, scope gender to suggestions and request the right counts', async () => {
  const calls = [];
  const ui = app(async (_, opts) => {
    const body = JSON.parse(opts.body);
    calls.push(body);
    const key = body.query.match(/find(Studios|Performers|Tags)/)[0];
    return {ok:true, json:async () => ({data:{[key]:{count:1,items:[{id:'4',name:'A'}]}}})};
  });
  for (const entity of ['tag','performer']) {
    const result = await ui.pickerPage(entity,'scenes','test',[],2);
    assert.equal(result.items[0].id,'4');
    assert.deepEqual(calls.at(-1).variables, {filter:{q:'test',sort:'name',page:2,per_page:25}});
    assert.match(calls.at(-1).query,/total:scene_count/);
  }
  await ui.pickerPage('performer','performers','',['MALE'],1);
  const {query,variables:{where}} = calls.at(-1);
  assert.match(query,/total:performer_count/);
  assert.equal(where.OR.gender.modifier,'IS_NULL');
  assert.ok(!where.gender.value_list.includes('MALE'));
  const genders = [...where.gender.value_list, 'MALE', 'UNKNOWN'];
  assert.equal((await ui.pickerPage('performer','scenes','',genders,1)).count,0);
  assert.equal(calls.length,3);
});
test('four scene rules compile to the native Stash query and preview only requests count',async()=>{
  const calls=[];
  const ui=app(async(_,opts)=>{
    calls.push(JSON.parse(opts.body));
    return {ok:true,json:async()=>({data:{findScenes:{count:7570}}})};
  });
  const criteria={o_counter:{modifier:'EQUALS',value:0},orientation:{value:['LANDSCAPE']},
    play_count:{modifier:'LESS_THAN',value:3},play_duration:{modifier:'LESS_THAN',value:10}};
  const rules=ui.boardRules('scenes',{base:criteria});
  assert.equal(rules.length,4);
  const f=ui.boardFilters(rules);
  assert.equal(f.base,undefined);
  assert.equal(await ui.boardCount('scenes',f),7570);
  assert.equal(calls.length,1);
  assert.doesNotMatch(calls[0].query,/runPluginOperation|scenes\s*\{/);
  assert.deepEqual(calls[0].variables.where,criteria);
  const url=ui.viewPath('scenes','draft',f);
  assert.equal(ui.filterKey(ui.readView(new URL(url,'https://stash.test')).filters),ui.filterKey(f));
  assert.equal(ui.readView(new URL(url.replace('/scenes/','/performers/'),'https://stash.test')),null);
  assert.equal(ui.filterSeconds('0:10'),10);
  assert.equal(ui.filterSeconds('1:02:03'),3723);
  assert.ok(Number.isNaN(ui.filterSeconds('0:62')));
});
test('new rules validate ranges and choices, and preserve legacy quick filter semantics',()=>{
  const valid=f=>t.readView(new URL(t.viewPath('scenes','draft',f),'https://stash.test'));
  const r={field:'play_count',op:'BETWEEN',value:0,value2:3};
  assert.ok(valid({rules:[r]}));
  for (const bad of [null,{...r,value:4},{...r,field:'age'},{...r,value:1.5},
    {...r,value:-1},{...r,op:'bogus'},{field:'rating100',op:'EQUALS',value:101},
    {field:'orientation',op:'choose',value:['MISSING']}]){
    assert.equal(valid({rules:[bad]}),null);
  }
  assert.equal(valid({rules:[r,r]}),null);
  assert.equal(valid({rules:[r],played:'yes'}),null);
  const old={rating:'no',o:'yes',played:'no',q:'Example'};
  const rules=t.boardRules('scenes',old);
  assert.equal(t.filterKey(t.criteria(t.boardFilters(rules))),t.filterKey(t.criteria(old)));
  assert.equal(t.filterIdentity(rules),t.filterIdentity([...rules].reverse()));
});
test('native imports keep unsupported criteria intact and honor exclusions',()=>{
  const base={tags:{modifier:'INCLUDES_ALL',value:['1','2'],excludes:['3']},video_codec:{modifier:'EQUALS',value:'h264'}};
  const rules=t.boardRules('scenes',{base});
  assert.equal(rules.length,2);
  assert.equal(rules[0].op,'all');
  assert.equal(rules[1].field,'native');
  const compiled=t.criteria(t.boardFilters(rules));
  assert.equal(t.filterKey(compiled.tags),t.filterKey(base.tags));
  assert.deepEqual(compiled.AND.video_codec,base.video_codec);
  for(const key of ['OR','NOT','AND']){
    const whole={...base,[key]:{play_count:{value:0,modifier:'EQUALS'}}};
    assert.equal(t.filterKey(t.boardFilters(t.boardRules('scenes',{base:whole})).base),t.filterKey(whole));
  }
  const paired=t.boardRules('performers',{base:{performers:base.tags}});
  assert.equal(paired[0].field,'native');
  assert.equal(t.boardRules('performers',{base:{filter_favorites:false}})[0].value,false);
  assert.equal(t.criteria(t.boardFilters([{field:'studio',value:[],exclude:[{id:'2'}],op:'any'}])).studios.modifier,'EXCLUDES');
});
test('performer preview sums disjoint gender counts without opening a board',async()=>{
  const calls=[];
  const ui=app(async(_,opts)=>{
    const {variables}=JSON.parse(opts.body);
    calls.push(variables);
    return {ok:true,json:async()=>({data:{findPerformers:{count:variables.where.gender.modifier==='IS_NULL'?2:5}}})};
  });
  assert.equal(await ui.boardCount('performers',{genders:['UNSET','FEMALE'],rules:[{field:'scene_count',op:'GREATER_THAN',value:1}]}),7);
  assert.equal(calls.length,2);
  assert.ok(calls.every(c=>c.where.scene_count.value===1));
});
test('performer gender selections have stable signatures, clear to Any and never affect scene queries', () => {
  const choose = t.toggleGender;
  const a = choose(choose({}, 'MALE'), 'FEMALE');
  const b = choose(choose({}, 'FEMALE'), 'MALE');
  assert.equal(t.filterKey(a), t.filterKey(b));
  assert.equal(t.describe('performers', a), 'Female or Male');
  assert.equal(t.describe('scenes', a), 'All scenes');
  assert.equal(t.filterKey(t.matchFilters('scenes', a)), '[{}]');
  assert.equal(t.filterKey(choose(a, '')), '{}');
  assert.equal(t.filterKey(choose(choose(a, 'MALE'), 'FEMALE')), '{}');
  assert.equal(t.describe('performers', choose({}, 'UNSET')), 'Not set');
});
test('editing an imported gender preserves other native criteria and complex searches', () => {
  const tags = { modifier: 'INCLUDES', value: ['7'] };
  const original = { base: { tags, gender: { modifier: 'EQUALS', value: 'MALE' } } };
  const editable = t.editableGenderFilters(original);
  assert.equal(t.filterKey(editable), t.filterKey({ base: { tags }, genders: ['MALE'] }));
  assert.equal(t.filterKey(t.toggleGender(editable, '')), t.filterKey({ base: { tags } }));
  assert.equal(original.base.gender.value, 'MALE');
  const compound = { base: { ...original.base, OR: { filter_favorites: true } } };
  assert.equal(t.editableGenderFilters(compound), compound);
});
test('multiple genders and missing gender use disjoint, independently paged Stash queries', async () => {
  const calls = [];
  const request = async (_, args) => {
    const { variables: { f, where } } = JSON.parse(args.body);
    calls.push([where.gender.modifier, f.page]);
    assert.equal(f.q, 'Alex');
    assert.equal(where.rating100.modifier, 'NOT_NULL');
    assert.equal(where.AND.filter_favorites, true);
    const missing = where.gender.modifier === 'IS_NULL';
    if (!missing) assert.deepEqual(where.gender.value_list, ['FEMALE', 'NON_BINARY']);
    const count = missing ? 1001 : 12;
    const offset = (f.page - 1) * 1000;
    const performers = Array.from({ length: Math.min(count - offset, 1000) }, (_, i) => ({
      id: String((missing ? 12 : 0) + offset + i),
    }));
    return { ok: true, json: async () => ({ data: { findPerformers: { count, performers } } }) };
  };
  const { ids } = await app(request).matching('performers', {
    genders: ['FEMALE', 'NON_BINARY', 'UNSET'], rating: 'yes', q: 'Alex', base: { filter_favorites: true },
  });
  assert.equal(ids.size, 1013);
  assert.deepEqual(calls, [['INCLUDES', 1], ['IS_NULL', 1], ['IS_NULL', 2]]);
});
test('scene play time requests native duration order and play count keeps its sort key', async () => {
  const calls = [];
  const request = async (_, args) => {
    const { query, variables: { f } } = JSON.parse(args.body);
    calls.push([f.sort, f.direction]);
    assert.match(query, /scenes\{id\}/);
    const scenes = [{ id: '32' }, { id: '1' }];
    return { ok: true, json: async () => ({ data: { findScenes: { count: 2, scenes } } }) };
  };
  const ui = app(request);
  for (const order of ['-play_duration', 'play_duration', '-play_count'])
    assert.deepEqual([...(await ui.matching('scenes', {}, undefined, order)).ids], ['32', '1']);
  assert.deepEqual(calls, [['play_duration', 'DESC'], ['play_duration', 'ASC'], ['play_count', 'DESC']]);
});
test('performer play time combines fractional seconds, all pages and missing-gender matches', async () => {
  const request = async (_, args) => {
    const { query, variables: { f, where } } = JSON.parse(args.body);
    assert.equal(f.sort, 'id');
    assert.equal(f.q, 'Person');
    assert.match(query, /scenes\{play_duration\}/);
    const unset = where.gender.modifier === 'IS_NULL';
    const durations = unset ? [[30], [null]] : f.page === 1
      ? [[20], ...Array.from({ length: 999 }, () => [])] : [[15.25, 15.5]];
    const performers = durations.map((values, i) => ({
      id: String((unset ? 1002 : f.page === 1 ? 1 : 1001) + i),
      scenes: values.map(play_duration => ({ play_duration })),
    }));
    return { ok: true, json: async () => ({ data: { findPerformers: { count: unset ? 2 : 1001, performers } } }) };
  };
  const ui = app(request);
  const filters = { genders: ['FEMALE', 'UNSET'], q: 'Person' };
  const matches = await ui.matching('performers', filters, undefined, '-play_duration');
  const desc = [...matches.ids];
  assert.equal(matches.playTimes.get('1001'), 30.75);
  assert.equal(ui.candidateValue('play_duration', {}, matches.playTimes.get('1001')), '0:00:31');
  assert.equal(desc.length, 1003);
  assert.deepEqual(desc.slice(0, 3), ['1001', '1002', '1']);
  const asc = [...(await ui.matching('performers', filters, undefined, 'play_duration')).ids];
  assert.deepEqual(asc.slice(-3), ['1', '1002', '1001']);
});
test('candidate values use the selected field, with explicit zeros and missing values', () => {
  const r = { rating100: 87, play_duration: 97261, play_count: 7, o_counter: 0, date: '2021-03-04' };
  assert.equal(t.candidateValue('play_duration', r), '27:01:01');
  assert.equal(t.candidateValue('play_duration', {}, 0), '0:00:00');
  assert.equal(t.candidateValue('play_count', r), '7');
  const performer = t.withPerformerPlays({ id: '1', scenes: [
    { play_history: ['2026-03-15T12:05:01Z', '2026-03-15T12:05:02Z'] },
    { play_history: ['2026-03-15T12:05:01Z'] },
  ] });
  assert.deepEqual({ ...performer }, { id: '1', play_count: 2 });
  assert.equal(t.candidateValue('play_count', performer), '2');
  assert.equal(t.candidateValue('scenes_count', { scene_count: 19 }), '19');
  assert.equal(t.candidateValue('o_counter', r), '0');
  assert.equal(t.candidateValue('date', r), '2021-03-04');
  assert.equal(t.candidateValue('date', {}), '—');
  assert.equal(t.candidateValue('rating', r), '8.7');
  assert.equal(t.candidateValue('rating', { rating100: null }), 'Unrated');
  assert.equal(t.candidateValue('last_played_at', {}), 'Never');
  for (const field of ['created_at', 'last_played_at'])
    assert.equal(t.candidateValue(field, { [field]: '2026-03-15T12:05:01' }), '2026-03-15 12:05');
  for (const field of ['', 'name', 'title']) assert.equal(t.candidateValue(field, r), '');
  assert.equal(t.candidateValue('play_duration', { missing: true }), '');
});
test('ordered searches keep Stash order across selected and missing genders', async () => {
  const request = async (_, args) => {
    const { query, variables: { f, where } } = JSON.parse(args.body);
    assert.equal(f.direction, 'DESC');
    assert.equal(f.sort, 'scenes_count');
    assert.equal(where.gender, undefined);
    assert.equal(where.AND.filter_favorites, true);
    assert.match(query, /id gender/);
    const performers = [
      {id: '8', gender: 'FEMALE'}, {id: '2', gender: null}, {id: '3', gender: 'MALE'},
      {id: '5', gender: 'FEMALE'},
    ];
    return { ok: true, json: async () => ({ data: { findPerformers: { count: 4, performers } } }) };
  };
  const { ids } = await app(request).matching('performers', {
    genders: ['FEMALE', 'UNSET'], base: { filter_favorites: true },
  }, undefined, '-scenes_count');
  assert.deepEqual([...ids], ['8', '2', '5']);
  await assert.rejects(t.matching('scenes', {}, undefined, '-scenes_count'), /Unknown candidate order/);
});
test('only unchanged baselines are submitted, and a lost response never replays a batch', async () => {
  const native = { 1: 30, 2: 50, 3: 90, 4: null };
  const writes = [];
  const request = async (_, args) => {
    const { variables: v } = JSON.parse(args.body);
    let data;
    if (v.args) data = { runPluginOperation: { rev: 1 } };
    else if (v.ids) data = { findScenes: { scenes: v.ids.map((id) => ({ id, rating100: native[id] })) } };
    else {
      writes.push(v.input);
      for (const { id, rating100 } of v.input) native[id] = rating100;
      throw Error('response lost');
    }
    return { ok: true, json: async () => ({ data }) };
  };
  const changes = [30, 40, 50, null].map((old, i) => ({ old, value: 90, id: String(i + 1) }));
  const result = await app(request).writeRatings('scenes', { rev: 1 }, changes, () => {}, { current: false });
  assert.deepEqual(writes, [[{ id: '1', rating100: 90 }, { id: '4', rating100: 90 }]]);
  assert.equal(result.saved, 2);
  assert.equal(result.conflicts, 1);
  assert.equal(result.unchanged, 1);
});

function ratingFixture({ kind = 'scenes', count = 43, partial = false, changeBoard = false, cancelAt = '' } = {}) {
  const native = new Map(), writes = [], reads = [], progress = [], cancel = { current: false };
  const changes = Array.from({ length: count }, (_, i) => {
    const id = String(i + 1);
    native.set(id, null);
    return { id, old: null, value: 100 - Math.floor(i / 3), title: 'Row ' + id };
  });
  let rev = 1;
  const request = async (_, args) => {
    const { query, variables: v } = JSON.parse(args.body);
    let data;
    if (v.args) data = { runPluginOperation: { rev } };
    else if (v.ids) {
      if (cancelAt === 'before') cancel.current = true;
      const key = 'find' + kind[0].toUpperCase() + kind.slice(1);
      reads.push(v.ids);
      data = { [key]: { [kind]: v.ids.filter(id => native.has(id))
        .map(id => ({ id, rating100: native.get(id) })).reverse() } };
    } else {
      writes.push({ query, v });
      if (cancelAt === 'during') cancel.current = true;
      if (changeBoard) rev++;
      const rows = kind === 'scenes' ? v.input :
        Object.values(v).flatMap(({ ids, rating100 }) => ids.map(id => ({ id, rating100 })));
      for (const { id, rating100 } of rows) {
        native.set(id, rating100);
        if (partial) break;
      }
      data = {};
    }
    return { ok: true, json: async () => ({ data }) };
  };
  const run = () => app(request).writeRatings(kind, { rev: 1 }, changes, p => progress.push(p), cancel);
  return { changes, native, writes, reads, progress, run };
}
test('rating batches verify by ID and group tied performer and studio scores', async () => {
  for (const kind of ['scenes', 'performers', 'studios']) {
    const { run, changes, native, writes, reads, progress } = ratingFixture({ kind });
    const result = await run();
    assert.equal(result.saved, 43);
    assert.equal(writes.length, 3);
    assert.deepEqual(progress.map(p => p.saved), [20, 40, 43]);
    assert.deepEqual(reads.map(r => r.length), [20, 20, 20, 20, 3, 3]);
    for (const entry of changes) assert.equal(native.get(entry.id), entry.value);
    if (kind !== 'scenes') {
      assert.equal(Object.keys(writes[0].v).length, 7);
      assert.deepEqual(writes[0].v.g0, { ids: ['1', '2', '3'], rating100: 100 });
      assert.match(writes[0].query, kind === 'studios' ? /bulkStudioUpdate/ : /bulkPerformerUpdate/);
    } else assert.match(writes[0].query, /scenesUpdate/);
  }
});
test('unverified partial writes pause subsequent batches, without replay or false successes', async () => {
  const { run, writes, native } = ratingFixture({ partial: true });
  native.delete('3');
  const result = await run();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].v.input.length, 19);
  assert.equal(result.conflicts, 1);
  assert.equal(result.saved, 1);
  assert.equal(result.failed, 18);
  assert.equal(result.stopped, 23);
});
test('cancellation and board revision checks stop safely at batch boundaries', async () => {
  for (const options of [{ cancelAt: 'before' }, { cancelAt: 'during' }, { changeBoard: true }]) {
    const { run, writes, reads } = ratingFixture(options);
    const result = await run();
    const firstWritten = options.cancelAt !== 'before';
    assert.equal(writes.length, Number(firstWritten));
    assert.equal(reads.length, firstWritten ? 2 : 1);
    assert.equal(result.stopped, firstWritten ? 23 : 43);
    assert.equal(result.saved, firstWritten ? 20 : 0);
  }
});


test('50k lightweight IDs take three ordered reads, with a partial final page handled too',async()=>{
  const calls=[];
  const ui=app(async (_,args)=>{
    const {variables:{f}}=JSON.parse(args.body);
    calls.push(f.page);
    const count=49999, start=(f.page-1)*f.per_page;
    const scenes=Array.from({length:Math.min(f.per_page,count-start)},(_,i)=>({id:String(count-start-i)}));
    return {ok:true,json:async()=>({data:{findScenes:{count,scenes}}})};
  });
  const {ids}=await ui.matching('scenes',{},undefined,'-date');
  assert.deepEqual(calls,[1,2,3]);
  assert.equal(ids.size,49999);
  assert.equal([...ids].at(-1),'1');
});

test('a dragged tile stays mounted when the viewport leaves its tier',()=>{
  const rows={S:['1'],A:Array.from({length:10000},(_,i)=>String(i+2))};
  const grid=t.layout(tiers,rows,900,700,8000,60,{tier:'S',i:0});
  assert.equal(grid[0].shown[0].id,'1');
  assert.ok(grid[1].shown.length<300);
});

test('moving in one tier leaves other rows reusable, including self-adjacent inserts',()=>{
  const rows={S:['1','2','3'],A:['4']};
  const result=t.moveRows(rows,t.insertion(rows.S,3,'1','S'));
  assert.equal(result.A,rows.A);
  assert.deepEqual([...result.S],['2','3','1']);
  assert.deepEqual(rows.S,['1','2','3']);
  assert.equal(t.insertion(rows.S,1,'2','S').anchor,'3');
  assert.equal(t.insertion(rows.S,3,'3','S').anchor,'2');
});

test('compact candidate toolbar retains sorting, docking, and batch actions', () => {
  const actions = [], controls = new Map(), values = new Map();
  const { Board, CandidateTray, SortDirection, ActionButton } = app(undefined, {
    createElement(type, props, ...children) {
      if (type === CandidateTray || type === SortDirection || type === ActionButton) return type(props);
      if (props?.['aria-label']) controls.set(props['aria-label'], props);
      return { type, props, children };
    },
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: current => ({current}), useMemo: fn => fn(), useEffect() {}, useLayoutEffect() {},
  }, {localStorage:{getItem:key=>values.get(key), setItem:(key,value)=>values.set(key,value)}});
  const board = {tiers:[], rows:{}, hand:[], remaining:20, skipped:1, back:'single', order:'-play_duration'};
  Board({kind:'scenes',board,visible:new Set(),act:(op,args)=>actions.push([op,args.order])});
  assert.equal(controls.get('Sort candidates').value,'play_duration');
  controls.get('Sort candidates').onChange({target:{value:'date'}});
  controls.get('Sort ascending').onClick();
  controls.get('Dock candidates').onChange({target:{value:'right'}});
  assert.equal(values.get('tm-dock'),'right');
  controls.get('Next 20').onClick();
  controls.get('Undo skip').onClick();
  for (const [remaining, expected] of [[26, 'Next 25'], [25, 'Next 25'], [1, 'Next 1'], [0, 'Skip remaining'], [null, 'Next']]) {
    controls.clear();
    Board({kind:'scenes',board:{...board, remaining,hand:['1']}, visible:new Set(['1']),act(){}});
    assert.ok(controls.has(expected), expected);
  }
  assert.deepEqual(actions,[['sort','-date'],['sort','play_duration'],['next',undefined],['unskip',undefined]]);
});
