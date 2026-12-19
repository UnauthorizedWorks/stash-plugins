import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './harness.mjs';

const reply = (data) => ({ ok: true, json: async () => ({ data }) });
const signal = () => new AbortController().signal;
const subject = { kind: 'scenes', item: '6' };
const noop = () => {};

test('Global rank skips deleted records in bounded ID-only batches and never queries lists', async () => {
  const ids = Array.from({ length: 1100 }, (_, i) => String(i + 1));
  const lookups = [];
  const ui = app(async (_, init) => {
    const { query, variables: v } = JSON.parse(init.body);
    if (v.args) {
      assert.deepEqual(v.args, {
        op: 'rankContext',
        kind: 'scenes',
        item: '1100',
        includeLists: true,
        verify: true,
      });
      return reply({ runPluginOperation: { rev: 5, ids } });
    }
    lookups.push(v.ids);
    assert.match(query, /scenes\{id\}/);
    if (v.ids.includes('104'))
      return { ok: true, json: async () => ({ errors: [{ message: 'scene with id 104 not found' }] }) };
    return reply({ findScenes: { scenes: v.ids.filter((id) => id !== '847').map((id) => ({ id })) } });
  });
  const { overall } = await ui.readRank({ kind: 'scenes', item: '1100' }, signal());
  assert.equal(overall, 1098);
  assert.equal(lookups.length, 4);
  assert.ok(lookups.every((chunk) => chunk.length <= 500 && !chunk.includes('1100')));
});

test('One snapshot checks the global position and hundreds of scene lists without searching the library', async () => {
  const views = Array.from({ length: 200 }, (_, i) => ({
    id: String(i),
    name: 'List ' + i,
    filters: { performers: [{ id: String(i) }] },
  }));
  views.push({
    id: 'combo',
    name: 'Combined',
    filters: {
      performers: [{ id: '2' }, { id: '3' }],
      performer_mode: 'all',
      studios: [{ id: '8' }],
      tag_exclude: [{ id: '11' }],
      played: 'yes',
      o: 'no',
      rating: 'yes',
    },
  });
  const context = {
    ids: ['5', '8', '6', '3'],
    rev: 9,
    views,
    folders: [],
    facts: {
      performers: ['2,3', '3', '2,3', '2'],
      studios: [8, 3, 8, 2],
      tags: ['11', null, '1,14', null],
      play_count: [1, 1, 1, 0],
      o_counter: [0, 0, 0, 1],
      rating100: [70, 70, 70, null],
    },
  };
  let calls = 0;
  const ui = app(async (_, init) => {
    calls++;
    const { args } = JSON.parse(init.body).variables;
    assert.equal(args.verify, true);
    return reply({ runPluginOperation: context });
  });
  const rank = await ui.readRank(subject, signal());
  assert.equal(rank.overall, 3);
  const result = await ui.savedRanks(subject, rank.context, signal(), noop);
  assert.equal(calls, 1);
  assert.equal(result.searched, false);
  assert.equal(result.failed.length, 0);
  assert.deepEqual(
    Array.from(result.rows, (r) => [r.id, r.rank, r.population]),
    [
      ['combo', 1, 1],
      ['2', 2, 3],
      ['3', 3, 3],
    ],
  );
});

test('Bulk performer matching includes unset genders and linked studios in the ranked population', async () => {
  const ui = app();
  const context = {
    ids: ['1', '2', '6', '7'],
    rev: 3,
    folders: [],
    views: [
      {
        id: 'a',
        name: 'Favorites',
        filters: {
          genders: ['UNSET', 'FEMALE'],
          o: 'yes',
          played: 'no',
          rules: [{ field: 'filter_favorites', value: true }],
        },
      },
      { id: 'b', name: 'Studio', filters: { studios: [{ id: '3' }], studio_exclude: [{ id: '8' }] } },
    ],
    facts: {
      gender: [null, 'MALE', 'FEMALE', 'FEMALE'],
      filter_favorites: [1, 1, 1, 0],
      play_count: [0, 0, 0, 1],
      o_counter: [1, 1, 1, 0],
      studios: ['3,8', '3', '1,3', null],
    },
  };
  const result = await ui.savedRanks({ kind: 'performers', item: '6' }, context, signal(), noop);
  assert.deepEqual(
    Array.from(result.rows, (r) => [r.id, r.rank, r.population]),
    [
      ['a', 2, 2],
      ['b', 2, 2],
    ],
  );
  assert.equal(result.failed.length, 0);
  assert.equal(result.searched, false);
});

test('Only unresolved filters on potentially matching lists fall back to Stash', async () => {
  const calls = [];
  const ui = app(async (_, init) => {
    const { f, where } = JSON.parse(init.body).variables;
    calls.push(f.q || Object.keys(where)[0]);
    return reply({ findScenes: { count: 1, scenes: [{ id: '6' }] } });
  });
  const filters = [
    { q: 'unrelated', studios: [{ id: '7' }] },
    { q: 'full text', studios: [{ id: '3' }] },
    { base: { OR: { organized: true } } },
    { rules: [{ field: 'play_count', op: 'GREATER_THAN', value: 1 }] },
    { played: 'yes' },
    { studios: [{ id: '3' }] },
  ];
  const context = {
    ids: ['1', '6'],
    rev: 0,
    folders: [],
    views: filters.map((f, i) => ({ filters: f, name: 'List ' + i, id: String(i) })),
    facts: { studios: [3, 3], play_count: [0, 1] },
  };
  assert.equal(calls.length, 0);
  const r = await ui.savedRanks(subject, context, signal(), noop);
  assert.equal(r.failed.length, 0);
  assert.deepEqual(calls.sort(), ['AND', 'full text', 'play_count']);
  assert.equal(r.searched, true);
  assert.equal(r.rows.length, 5);
  assert.equal(r.rows.at(-1).rank, 2);
});

test('Unplaced items and first place need only the placement lookup', async () => {
  let calls = 0;
  const ui = app(async (_, init) => {
    calls++;
    const { args } = JSON.parse(init.body).variables;
    return reply({ runPluginOperation: { rev: 2, ids: args.item === '6' ? ['6'] : [] } });
  });
  assert.equal((await ui.readRank(subject, signal())).overall, 1);
  assert.equal((await ui.readRank({ ...subject, item: '7' }, signal())).overall, 0);
  assert.equal(calls, 2);
});

test('List ranks use board order, deduplicate queries, sort ties, and isolate retries', async () => {
  const ids = ['3', '5', '6', '2', '1', '4'];
  const folders = [
    { id: 'a', name: 'Works' },
    { id: 'b', name: 'Shorts', parent: 'a' },
  ];
  const views = [
    { name: 'Identical', folder: 'b', filters: { q: 'big', played: 'yes' } },
    { name: 'Top pick', filters: { q: 'best' } },
    { name: 'Identical', filters: { q: 'few' } },
    { name: 'Another', filters: { played: 'yes', q: 'big' } },
    { name: 'Top pick', filters: { q: 'none' } },
    { name: 'All scenes', filters: { q: 'retry' } },
  ].map((v, i) => ({ ...v, id: String(i) }));
  const pools = {
    big: ['1', '6', '4', '3', '12'],
    best: ['6', '1', '11'],
    few: ['2', '6', '5'],
    none: ['3'],
    retry: ['5', '6', '3'],
  };
  const calls = [],
    updates = [];
  let active = 0,
    peak = 0;
  const ui = app(async (_, init) => {
    const { f } = JSON.parse(init.body).variables;
    peak = Math.max(peak, ++active);
    await new Promise(setImmediate);
    active--;
    calls.push(f.q);
    if (f.q === 'retry' && calls.filter((x) => x === 'retry').length === 1) throw Error('Temporary error');
    const scenes = pools[f.q].map((id) => ({ id, rating100: 85 }));
    return reply({ findScenes: { count: scenes.length, scenes } });
  });
  const context = { ids, folders, views, rev: 1 };
  const r = await ui.savedRanks(subject, context, signal(), (...p) => updates.push(p));
  assert.equal(peak, 3);
  assert.deepEqual(calls.sort(), Object.keys(pools).sort());
  assert.deepEqual(updates.at(-1), [6, 6]);
  assert.deepEqual(
    Array.from(r.rows, (x) => [x.name, x.rank, x.population, x.folder]),
    [
      ['Top pick', 1, 2, undefined],
      ['Another', 2, 4, undefined],
      ['Identical', 2, 4, 'Works / Shorts'],
      ['Identical', 2, 3, 'Top level'],
    ],
  );
  assert.equal(r.failed.length, 1);
  const recovered = await ui.savedRanks(subject, context, signal(), noop, r);
  assert.equal(calls.length, 6);
  assert.equal(calls.at(-1), 'retry');
  assert.equal(recovered.failed.length, 0);
  assert.equal(recovered.rows.at(-1).rank, 3);
  assert.equal(recovered.rows.at(-1).folder, 'Top level');
  assert.equal(recovered.rows.length, 5);
});

test('Saved performer rankings merge unset genders and drop missing items', async () => {
  const ui = app(async (_, init) => {
    const { where } = JSON.parse(init.body).variables;
    const items = where.gender.modifier === 'IS_NULL' ? ['6', '4'] : ['3', '1'];
    return reply({ findPerformers: { count: items.length, performers: items.map((id) => ({ id })) } });
  });
  const context = {
    ids: ['5', '4', '1', '6', '3'],
    views: [{ id: 'v', name: 'Cast', filters: { genders: ['UNSET', 'FEMALE'] } }],
    folders: [],
  };
  const result = await ui.savedRanks({ kind: 'performers', item: '6' }, context, signal(), noop);
  assert.equal(result.rows[0].rank, 3);
  assert.equal(result.rows[0].population, 4);
  const empty = await ui.savedRanks(subject, { ...context, views: [] }, signal(), noop);
  assert.equal(empty.rows.length, 0);
});

test('Leaving the page aborts queued list searches and ignores late replies', async () => {
  const controller = new AbortController(),
    pending = Promise.withResolvers();
  const calls = [],
    progress = [];
  const ui = app(async (_, init) => {
    calls.push(init.signal);
    return pending.promise;
  });
  const views = Array.from({ length: 25 }, (_, i) => ({
    id: String(i),
    name: 'List ' + i,
    filters: { q: String(i) },
  }));
  const task = ui.savedRanks(subject, { ids: ['6'], views, folders: [] }, controller.signal, (n) =>
    progress.push(n),
  );
  controller.abort();
  pending.resolve(reply({ findScenes: { scenes: [{ id: '6' }], count: 1 } }));
  await assert.rejects(task, { name: 'AbortError' });
  assert.equal(calls.length, 3);
  assert.ok(calls.every((s) => s === controller.signal));
  assert.deepEqual(progress, [0]);
});

test('Item fragments apply to stable board URLs only', () => {
  const ui = app();
  const url = (path) => new URL(path, 'https://stash.test');
  for (const view of ['all', '1'.repeat(32)]) {
    const path = ui.rankPath('performers', view, '42');
    assert.equal(path, ui.viewPath('performers', view) + '#item=42');
    assert.equal(ui.readView(url(path)).target, '42');
    for (const invalid of ['0', '00', '-3', '1.2', '2&edit=1', 'x', '1'.repeat(20)])
      assert.equal(ui.readView(url(path.replace('42', invalid))).target, undefined);
  }
  const draft = url(ui.viewPath('scenes', 'draft', { q: 'Title' }) + '&item=42');
  assert.equal(ui.readView(draft).target, undefined);
  assert.equal(ui.readView(draft).filters.q, 'Title');
});

test('Removed lists and changed filters redirect to the global item before opening a candidate session', async () => {
  const view = 'a'.repeat(32);
  for (const removed of [true, false]) {
    let effect, replacement;
    const calls = [];
    const ui = app(
      async (_, init) => {
        const { args } = JSON.parse(init.body).variables;
        calls.push(args?.op ?? 'match');
        if (!args) return reply({ findScenes: { count: 1, scenes: [{ id: '7' }] } });
        const views = removed ? [] : [{ kind: 'scenes', id: view, filters: { q: 'changed' } }];
        return reply({ runPluginOperation: { views, folders: [] } });
      },
      {
        useState: (initial) => [typeof initial === 'function' ? initial() : initial, noop],
        useMemo: (fn) => fn(),
        useRef: (current) => ({ current }),
        useEffect: (fn) => {
          effect ??= fn;
        },
        createElement: noop,
      },
      { AbortController },
    );
    ui.Workspace({
      selection: { kind: 'scenes', view, filters: {}, target: '6' },
      history: { location: {}, replace: (path) => (replacement = path) },
      setLibrary: noop,
    });
    const cleanup = effect();
    await new Promise(setImmediate);
    cleanup();
    assert.equal(replacement, ui.rankPath('scenes', 'all', '6'));
    assert.deepEqual(calls, removed ? ['library'] : ['library', 'match']);
  }
});

test('A jump waits for measurement and matching, finds a virtual tile, then respects later scrolling', () => {
  let highlighted = '',
    timer,
    cleanup;
  const ui = app(
    undefined,
    {
      useState: () => [highlighted, (v) => (highlighted = v)],
      useLayoutEffect: (fn) => fn(),
      useEffect: (fn) => (cleanup = fn()),
    },
    {
      setTimeout: (fn, ms) => {
        timer = { fn, ms };
        return 1;
      },
      clearTimeout: () => (timer = null),
    },
  );
  const ids = Array.from({ length: 50000 }, (_, i) => String(i + 1));
  const grid = ui.layout([{ id: 'A' }, { id: 'B' }], { A: ['a', 'b', 'c', 'd'], B: ids }, 210, 350, 0, 70);
  assert.ok(!grid[1].shown.some((cell) => cell.id === '49888'));
  const pane = { current: { scrollTop: 0 } },
    visited = { current: null };
  const render = (ready, h = 350) =>
    ui.useRankJump('49888', ready, grid, { pane, dim: { w: 210, h }, size: 70, visited });
  render(false);
  render(true, 0);
  assert.equal(pane.current.scrollTop, 0);
  render(true);
  assert.equal(pane.current.scrollTop, 143 + Math.floor(49887 / 3) * 70 - 140);
  assert.equal(highlighted, '49888');
  pane.current.scrollTop = 70;
  render(true);
  assert.equal(pane.current.scrollTop, 70);
  assert.equal(timer.ms, 2000);
  timer.fn();
  assert.equal(highlighted, '');
  cleanup();
  assert.equal(timer, null);
  assert.equal(ui.targetTop(grid, 'unknown', 70, 350), null);
});
