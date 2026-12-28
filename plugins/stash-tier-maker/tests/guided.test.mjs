import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { app } from './harness.mjs';

const { startSearch, compare, narrow, opponent, answer, gaps, refine, refineStep, destination, moveRows } =
  app();
const names = [...'SABCDF'];
function ranking(rows = {}) {
  return {
    rev: 15,
    tiers: names.map((id, i) => ({ id, name: id, color: '#8877aa', low: [90, 80, 70, 60, 50, 1][i] })),
    rows: Object.fromEntries(names.map((id) => [id, rows[id] ?? []])),
  };
}
function run(search, prefer) {
  let step = compare(search);
  const seen = new Set();
  while (step.question) {
    const { id, row } = step.question;
    assert.notEqual(id, search.item);
    assert(!seen.has(id));
    seen.add(id);
    step = answer(search, step, prefer(row, id));
  }
  return step;
}
const ids = (n) => Array.from({ length: n }, (_, i) => String(i + 1));

test('narrowing samples tiers independent of size and uses the original tier only to break ties', () => {
  const rows = { A: ['a', 'b'], B: ids(500), C: ['x', 'y'] };
  for (const source of ['new', 'a', 'x', '2']) {
    const board = ranking(rows);
    const search = startSearch(board, source);
    assert.equal(compare(search).question.row, 2);
    const result = run(search, (i) => i >= 2);
    assert.equal(result.result.tier, source === 'a' ? 1 : 2);
    assert.deepEqual([...result.result.choices], [1, 2]);
    assert.ok(result.picks.length >= 3 && result.picks.length <= 6);
    assert.equal(board.rows.B.length, 500);
  }
});

test('a split within B recommends B despite messy ordering and refinement handles the contradiction manually', () => {
  const search = startSearch(ranking({ B: ids(10) }), 'new');
  const picks = [1, 7, 4].map((at) => ({ ...opponent(search, 2, at), won: at < 4 }));
  const step = compare(search, picks);
  assert.equal(step.result.tier, 2);
  const manual = refineStep(search, step);
  assert.equal(manual.manual, true);
  const range = gaps(search, 2, picks);
  assert.deepEqual([range.start, range.end], [1, 8]);
  assert.equal(destination(search, 2, range.start).move.anchor, '2');
  assert.equal(destination(search, 2, range.end).move.anchor, '9');
});

test('a gap offers all tiers, favors the current tier then the lower middle, and excludes empty extremes', () => {
  for (const [item, tier] of [
    ['new', 3],
    ['old', 2],
  ]) {
    const search = startSearch(ranking({ A: ['a'], B: ['old'], F: ['f'] }), item, new Set(['a', 'f']));
    const step = run(search, (i) => i === 5);
    assert.deepEqual([...step.result.choices], [2, 3, 4]);
    assert.equal(step.result.tier, tier);
    assert.equal(run(search, () => true).result.tier, 1);
    assert.equal(run(search, () => false).result.tier, 5);
  }
  const search = startSearch(ranking({ A: ['a'], D: ['d'] }), 'item');
  assert.equal(run(search, (i) => i === 4).result.tier, 3);
});

test('Back can restore a complete pair and skips neither vote nor expand the filter', () => {
  const search = startSearch(ranking({ B: ids(12) }), '4', new Set(['4', '5', '6']));
  const first = compare(search);
  const skipped = answer(search, first, null);
  assert.notEqual(first.question.id, skipped.question.id);
  assert.equal(first.picks.length, 0);
  assert.equal(skipped.picks[0].won, null);
  assert.deepEqual(new Set([skipped.question.id, first.question.id]), new Set(['5', '6']));
  assert.equal(answer(search, skipped, null).result, undefined);
  assert.equal(answer(search, skipped, true).result.tier, 2);
  assert.equal(compare(startSearch(ranking({ B: ['4'] }), '4')).question, undefined);
});

test('filtered insertion takes the midpoint of the full gap, excluding the original item', () => {
  const board = ranking({ B: ids(10) });
  const filtered = startSearch(board, 'new', new Set(['2', '9']));
  for (const [slot, index] of [
    [0, 1],
    [1, 5],
    [2, 10],
  ]) {
    const target = destination(filtered, 2, slot);
    assert.equal(target.index, index);
    assert.equal(moveRows(board.rows, target.move).B.indexOf('new'), index);
  }
  const blind = destination(startSearch(board, 'new', new Set()), 2, 0);
  assert.deepEqual([blind.index, blind.count, blind.value], [5, 11, 75]);
  const existing = startSearch(board, '6', new Set(['2', '6', '9']));
  const same = destination(existing, 2, 1);
  assert.equal(same.count, 10);
  assert.ok(same.unchanged);
  assert.deepEqual(board.rows.B, ids(10));
});

test('manual drops use the board midpoint on wrapped rows and preserve filtered positions', () => {
  const { layout, slotAt, markerStyle } = app();
  const board = ranking({ B: ids(10) });
  const visible = ['1', '3', '7', '8', '9', '10'];
  const search = startSearch(board, 'new', new Set(visible));
  const [row] = layout([board.tiers[2]], { B: visible }, 300, 200, 0, 100);
  for (const [x, y, slot, index] of [
    [-4, 0, 0, 0],
    [49, 30, 0, 0],
    [50, 30, 1, 2],
    [199, 55, 2, 5],
    [290, 95, 3, 7],
    [0, 100, 3, 7],
    [250, 150, 6, 10],
    [330, 240, 6, 10],
  ]) {
    assert.equal(slotAt(row, 100, x, y), slot);
    assert.equal(destination(search, 2, slot).index, index);
  }
  assert.deepEqual({ ...markerStyle(row, 100, 3) }, { top: 100, left: 0, height: 100 });
  assert.deepEqual({ ...markerStyle(row, 100, 6) }, { top: 100, left: 297, height: 100 });
});

test('refinement finds every insertion gap, reuses earlier votes and never asks for a skipped item', () => {
  const search = startSearch(ranking({ B: ids(37) }), 'new');
  for (let slot = 0; slot <= 37; slot++) {
    const picks = [];
    let result;
    while ((result = refine(search, 2, picks)).next) {
      const next = result.next;
      assert(!picks.some((p) => p.id === next.id));
      picks.push({ ...next, won: next.at >= slot });
    }
    assert.equal(result.range.slot, slot);
    assert.ok(picks.length <= 6);
  }
  const skipped = { ...opponent(search, 2, 18), won: null };
  assert.notEqual(refine(search, 2, [skipped]).next.id, skipped.id);
});

test('the search can exceed six comparisons on 100 populated tiers without scanning whole tiers', () => {
  const tiers = ids(100).map((id, i) => ({ id, low: 100 - i }));
  const rows = Object.fromEntries(tiers.map(({ id }) => [id, [id + 'a', id + 'b']]));
  const search = startSearch({ tiers, rows, rev: 0 }, 'new');
  for (let i = 1; i < 100; i++) {
    const step = run(search, (row) => row >= i);
    assert.equal(step.result.tier, i);
    assert.ok(step.picks.length > 6 && step.picks.length <= 10);
  }
});

test('each comparison uses blind native card copies, separate vote buttons and local navigation', () => {
  const ui = app(undefined, React);
  const host = { push: () => assert.fail('original tab navigated') };
  ui.window.PluginApi.libraries.ReactRouterDOM = {
    Router: ({ children }) => children,
    useHistory: () => host,
  };
  for (const kind of ['scenes', 'performers', 'studios']) {
    const key = kind.slice(0, -1);
    const records = new Map([
      ['1', { id: '1', name: 'Sun', rating100: 88 }],
      ['2', { id: '2', name: 'Moon', rating100: 59 }],
    ]);
    const Native = (props) => {
      const item = props[key];
      assert.equal(item.rating100, null);
      assert.equal(item[ui.blindCard], true);
      return React.createElement('a', { href: '/' + kind + '/' + item.id }, item.name);
    };
    const markup = renderToStaticMarkup(
      React.createElement(ui.Comparison, { kind, records, ids: ['1', '2'], Native, ready: true }),
    );
    assert.match(markup, /Choose Sun/);
    assert.match(markup, /Choose Moon/);
    assert.equal(markup.match(/<button/g).length, 2);
    assert.equal(records.get('1').rating100, 88);
    assert.equal(records.get('2')[ui.blindCard], undefined);
  }
});

test('a result offers refinement only if it can show another opponent', () => {
  const ui = app(undefined, React);
  const search = ui.startSearch(ranking({ B: ids(4) }), 'new');
  const html = (answers) => {
    const picks = answers.map(([at, won]) => ({ ...ui.opponent(search, 2, at), won }));
    const step = { result: { tier: 2, choices: [2] }, picks, slot: 2 };
    return renderToStaticMarkup(
      React.createElement(ui.Result, {
        kind: 'scenes',
        search,
        step,
        lists: { lists: [] },
        subject: { title: 'Example' },
      }),
    );
  };
  assert.match(html([[0, false]]), /Refine position/);
  for (const answers of [
    [
      [0, true],
      [3, false],
    ],
    [
      [1, false],
      [2, true],
    ],
    [
      [0, false],
      [1, null],
      [2, null],
      [3, true],
    ],
  ]) {
    const markup = html(answers);
    assert.doesNotMatch(markup, /Refine position/);
    assert.match(markup, /Place manually/);
    assert.match(markup, /This tier/);
    assert.match(markup, /All scenes/);
    assert.ok(!markup.includes(String.fromCharCode(183)));
  }
});

test('preview ranks count an existing subject once across tier, overall and filtered positions', () => {
  const { previewRanks, listPosition } = app();
  const search = startSearch(
    ranking({ A: ['1', '2', '3'], B: ['4', '5', '6', '7', '8'], C: ['9'] }),
    '1',
    new Set(['1', '3', '4', '8', '9']),
  );
  const target = destination(search, 2, 1);
  assert.deepEqual([target.index, target.count], [3, 6]);
  assert.deepEqual(
    { ...previewRanks(search, 2, 1, target.index) },
    { overall: 6, total: 9, filtered: 3, matches: 5 },
  );
  for (const [rank, expected] of [
    [1, 1],
    [2, 2],
    [3, 2],
    [5, 3],
    [9, 4],
  ])
    assert.equal(listPosition([0, 2, 4], rank), expected);
});

test('preview indexes matching saved lists once and reuses their positions across moves and ratings', async () => {
  const context = {
    rev: 15,
    ids: ['1', '2', '3', '4', 'new'],
    folders: [],
    views: [
      { id: 'active', name: 'Current', filters: { q: 'ignore' } },
      { id: 'a', name: 'First', filters: { q: 'sample' } },
      { id: 'b', name: 'Second', filters: { q: 'sample' } },
      { id: 'rated', name: 'Rated', filters: { rating: 'yes' } },
      {
        id: 'best',
        name: 'Top scores',
        filters: { rules: [{ field: 'rating100', op: 'GREATER_THAN', value: 75 }] },
      },
      { id: 'studio', name: 'Studio', filters: { studios: [{ id: '3' }] } },
    ],
    facts: { rating100: [85, 60, null, 80, null], studios: [3, 2, 2, 3, 3] },
  };
  const calls = [];
  const ui = app(async (_, init) => {
    const { variables: v } = JSON.parse(init.body);
    calls.push(v);
    const data = v.args
      ? { runPluginOperation: context }
      : { findScenes: { count: 3, scenes: ['4', 'new', '1'].map((id) => ({ id })) } };
    return { ok: true, json: async () => ({ data }) };
  });
  const search = startSearch(ranking({ B: ids(4) }), 'new');
  const { lists, failed } = await ui.listRanks('scenes', search, 'active', new AbortController().signal);
  assert.equal(failed, false);
  const rows = new Map(lists.map((row) => [row.id, row]));
  assert.ok(!rows.has('active'));
  for (const id of ['a', 'b', 'studio', 'best']) {
    const row = rows.get(id);
    assert.deepEqual([...row.positions], [0, 3]);
    assert.equal(row.population, 3);
    assert.equal(ui.listPosition(row.positions, 2), 2);
    assert.equal(ui.listPosition(row.positions, 5), 3);
  }
  assert.equal(rows.get('rated').accepts(), false);
  assert.equal(rows.get('rated').accepts(75), true);
  assert.equal(rows.get('best').accepts(75), false);
  assert.equal(rows.get('best').accepts(76), true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].args.preview, true);
  assert.equal(calls[1].f.q, 'sample');
});

test('detail choices use matching lists with ranked opponents and preserve global insertion points', async () => {
  const studio = { studios: [{ id: '7' }] };
  const context = {
    rev: 15,
    ids: ['1', '2', '3', '4', '5', '6', 'subject'],
    folders: [{ id: 'folder', name: 'Favorites' }],
    views: [
      { id: 'studio', name: 'Moonlight', filters: studio },
      { id: 'copy', name: 'Moonlight', folder: 'folder', filters: studio },
      { id: 'other', name: 'Wrong studio', filters: { studios: [{ id: '8' }] } },
      { id: 'alone', name: 'Just me', filters: { tags: [{ id: '9' }] } },
      { id: 'rated', name: 'Rated', filters: { rating: 'yes' } },
      { id: 'unrated', name: 'Unrated', filters: { rating: 'no' } },
    ],
    facts: {
      studios: [8, 7, 8, 7, 8, 8, 7],
      tags: [null, null, null, null, null, null, 9],
      rating100: [null, 93, 85, 71, 70, 64, null],
    },
  };
  let calls = 0;
  const ui = app(async () => {
    calls++;
    return { ok: true, json: async () => ({ data: { runPluginOperation: structuredClone(context) } }) };
  }, React);
  for (const placed of [false, true]) {
    const board = ranking({
      S: ['removed', '1', '2'],
      A: placed ? ['subject'] : [],
      B: ['3', '4', '5'],
      C: ['6'],
    });
    const full = ui.startSearch(board, 'subject');
    const lists = await ui.listRanks('scenes', full, undefined, new AbortController().signal);
    assert.equal(ui.detailScope(full, lists), 'pick');
    const picker = renderToStaticMarkup(
      React.createElement(ui.ScopePicker, {
        kind: 'scenes',
        search: full,
        lists,
      }),
    );
    assert.match(picker, /All scenes.*6 opponents/);
    assert.match(picker, /Moonlight \(Favorites\).*2 opponents/);
    assert.match(picker, /Moonlight \(Top level\)/);
    assert.match(picker, /Unrated.*1 opponent</);
    assert.doesNotMatch(picker, /Wrong studio|Just me|Rated/);
    const selected = lists.lists.find((r) => r.id === 'studio');
    const scoped = ui.searchAmong(full, selected.positions);
    const all = ui.searchAmong(full, lists.verified);
    assert.deepEqual([...all.rows[0].positions], [1, 2]);
    assert.equal(scoped.current, placed ? 1 : -1);
    assert.deepEqual(
      [...scoped.rows.flatMap(({ ids, positions }) => positions.map((i) => ids[i]))],
      ['2', '4'],
    );
    assert.deepEqual([...run(scoped, () => true).picks.map((p) => p.id)], ['4', '2']);
    assert.equal(ui.destination(scoped, 2, 0).move.anchor, '4');
    assert.equal(ui.destination(scoped, 2, 1).count, 4);
    const result = (list) =>
      renderToStaticMarkup(
        React.createElement(ui.Result, {
          kind: 'scenes',
          search: ui.searchAmong(full, list.positions),
          detail: true,
          lists,
          list,
          step: { picks: [], result: { tier: 2, choices: [2] }, slot: 0 },
          subject: { title: 'Fictional' },
        }),
      );
    const preview = result(selected);
    assert.equal(preview.match(/>Moonlight \(Top level\)</g).length, 1);
    assert.match(preview, /#2 of 3/);
    assert.ok(preview.indexOf('Moonlight (Top level)') < preview.indexOf('Moonlight (Favorites)'));
    const unrated = lists.lists.find((r) => r.id === 'unrated');
    assert.deepEqual(unrated.filters, { rating: 'no' });
    assert.doesNotMatch(result(unrated), /Unrated/);
    assert.match(result(unrated), /Rated/);
  }
  assert.equal(calls, 2);
});

test('detail ranking skips the picker only when All is the sole usable list after matching', () => {
  const { detailScope } = app();
  const search = startSearch(ranking({ A: ['1', '2'] }), '1');
  assert.equal(detailScope(search, {}), 'loading');
  assert.equal(detailScope(search, { lists: [] }), 'all');
  assert.equal(
    detailScope(search, { lists: [{ positions: [] }, { positions: [0], accepts: () => false }] }),
    'all',
  );
  assert.equal(detailScope(search, { lists: [{ positions: [0] }] }), 'pick');
  assert.equal(detailScope(search, { lists: [], failed: true }), 'pick');
  assert.equal(detailScope(search, { lists: [], verified: [] }), 'pick');
  assert.equal(detailScope(startSearch(ranking({ A: ['1'] }), '1'), {}), 'pick');
});

test('detail picker keeps the global option on a partial failure and handles an empty board', () => {
  const ui = app(undefined, React);
  const picker = (rows, lists) =>
    renderToStaticMarkup(
      React.createElement(ui.ScopePicker, {
        kind: 'performers',
        search: ui.startSearch(ranking(rows), '1'),
        lists,
      }),
    );
  const failed = picker({ B: ['1', '2'] }, { lists: [], failed: true });
  assert.match(failed, /All performers.*1 opponent</);
  assert.match(failed, /Retry unavailable lists/);
  const empty = picker({ B: ['1'] }, { lists: [] });
  assert.match(empty, /No opponents available/);
  assert.doesNotMatch(empty, /All performers/);
});

test('a live Stash match without snapshot ratings can leave its selected list on confirmation', async () => {
  const context = {
    rev: 15,
    ids: ['1', '2', 'new'],
    folders: [],
    views: [{ id: 'unrated', name: 'Unrated', filters: { rating: 'no' } }],
  };
  const ui = app(async (_, { body }) => {
    const { variables } = JSON.parse(body);
    if (variables.args) return { ok: true, json: async () => ({ data: { runPluginOperation: context } }) };
    assert.equal(variables.where.rating100.modifier, 'IS_NULL');
    const data = { findScenes: { count: 2, scenes: [{ id: '2' }, { id: 'new' }] } };
    return { ok: true, json: async () => ({ data }) };
  });
  const full = ui.startSearch(ranking({ B: ['1', '2'] }), 'new');
  const { lists } = await ui.listRanks('scenes', full, undefined, new AbortController().signal);
  assert.deepEqual([...lists[0].positions], [1]);
  assert.equal(lists[0].accepts(), true);
  assert.equal(lists[0].accepts(71), false);
});
