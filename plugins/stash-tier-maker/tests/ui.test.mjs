import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const source = readFileSync(new URL('../ui/tier-maker.js', import.meta.url), 'utf8');
function app(fetch, react = {}, globals = {}) {
  const api = {
    React: { Component: class {}, ...react },
    libraries: {},
    components: {},
    register: { route() {} },
    patch: { before() {}, after() {} },
  };
  const ctx = { window: { PluginApi: api, innerHeight: 950 }, fetch, crypto, URLSearchParams, ...globals };
  runInNewContext(
    source.replace(
      /api\.register\.route\(PATH,\s*App\);/,
      'globalThis.t={Board,stashCard,candidateValue,withPerformerPlays,criteria,filterKey,layout,previewPosition,moveRows,insertion,proposals,rating,addTier,writeRatings,matching,describe,toggleGender,editableGenderFilters,matchFilters,viewPath,readView,suggestedTitle,Sidebar,sidebarCollapsed,foldedFolders,window};',
    ),
    ctx,
  );
  return ctx.t;
}
const t = app();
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
    React: { Component: class {}, createElement: element, Children: { toArray: (v) => v || [] } },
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
test('both boards have adjoining draggable tiles that open the native card on click', () => {
  for (const kind of ['scenes', 'performers']) {
    let preview;
    const tiles = [], ranges = [], estimates = [];
    const { Board, stashCard } = app(undefined, {
      createElement(type, props, ...children) {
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
    assert.equal(card.props[kind === 'scenes' ? 'scene' : 'performer'], record);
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
      const key = kind === 'scenes' ? 'findScenes' : 'findPerformers';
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
test('scene and performer batches verify by ID and group tied performer scores', async () => {
  for (const kind of ['scenes', 'performers']) {
    const { run, changes, native, writes, reads, progress } = ratingFixture({ kind });
    const result = await run();
    assert.equal(result.saved, 43);
    assert.equal(writes.length, 3);
    assert.deepEqual(progress.map(p => p.saved), [20, 40, 43]);
    assert.deepEqual(reads.map(r => r.length), [20, 20, 20, 20, 3, 3]);
    for (const entry of changes) assert.equal(native.get(entry.id), entry.value);
    if (kind === 'performers') {
      assert.equal(Object.keys(writes[0].v).length, 7);
      assert.deepEqual(writes[0].v.g0, { ids: ['1', '2', '3'], rating100: 100 });
      assert.match(writes[0].query, /bulkPerformerUpdate/);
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
