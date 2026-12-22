import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './harness.mjs';

const reply = (data) => ({ ok: true, json: async () => ({ data }) });
const signal = new AbortController().signal;
const parent = { id: '1', name: 'Nova House' };
const child = { id: '2', name: 'Lemon Light', parent_studio: { id: '1' } };

test('a studio list selects direct parents and counts children from a single cached tree', async () => {
  let queries = 0;
  const ui = app(async (_, { body }) => {
    queries++;
    assert.match(JSON.parse(body).query, /findStudios/);
    const studios = [parent, child, { id: '3', name: 'Films', parent_studio: { id: '2' } }];
    return reply({ findStudios: { count: studios.length, studios } });
  });
  const source = ui.boardSource('studios');
  const cache = new Map();
  const { tree, items } = await source.lookup('studio', '', [], 1, signal, cache);
  assert.deepEqual(
    Array.from(items, (x) => [x.name, x.total]),
    [
      ['Nova House', 1],
      ['Lemon Light', 1],
    ],
  );
  assert.deepEqual([...tree.branch('1')], ['1']);
  await source.lookup('studio', 'Lemon', [], 1, signal, cache);
  assert.equal(queries, 1);
});

test('studio creation, preview, saved filters and matching use the same Stash criteria', async () => {
  const requests = [];
  const ui = app(async (_, { body }) => {
    const { query, variables } = JSON.parse(body);
    if (query.includes('findTags')) {
      assert.match(query, /total:studio_count/);
      return reply({ findTags: { count: 0, items: [] } });
    }
    assert.match(query, /StudioFilterType!/);
    assert.match(query, /findStudios.*studio_filter:\$where/);
    requests.push(variables);
    return reply({ findStudios: { count: 1, studios: [child] } });
  });
  const source = ui.boardSource('studios');
  const rules = [
    { field: 'studio', op: 'any', value: [parent] },
    { field: 'tag', op: 'any', value: [{ id: '3', name: 'Independents' }] },
    { field: 'favorite', op: 'EQUALS', value: true },
    { field: 'organized', op: 'EQUALS', value: false },
    { field: 'scene_count', op: 'GREATER_THAN', value: 2 },
  ];
  assert.equal(source.noun, 'studio');
  assert.ok(!source.fields.some((f) => ['performer', 'gender', 'play_count', 'o_counter'].includes(f.key)));
  assert.match(source.suggest(rules), /All studios under Nova House tagged Independents/);
  await source.lookup('tag', '', [], 1, signal, new Map());
  const filters = ui.boardFilters(rules);
  const url = new URL(ui.viewPath('studios', 'draft', filters), 'https://stash.test');
  const reopened = ui.readView(url);
  assert.equal(ui.filterIdentity(ui.boardRules('studios', reopened.filters)), ui.filterIdentity(rules));
  assert.equal(await source.preview(rules, signal), 1);
  const result = await ui.matching('studios', reopened.filters, signal, '-scenes_count');
  assert.deepEqual([...result.ids], ['2']);
  assert.equal(requests[1].f.sort, 'scenes_count');
  assert.equal(requests[1].f.direction, 'DESC');
  assert.deepEqual(requests[0].where, requests[1].where);
  assert.deepEqual(requests[0].where, {
    parents: { modifier: 'INCLUDES', value: ['1'] },
    tags: { modifier: 'INCLUDES', value: ['3'] },
    favorite: true,
    organized: false,
    scene_count: { modifier: 'GREATER_THAN', value: 2 },
  });
  await assert.rejects(ui.matching('studios', {}, signal, 'play_duration'), /Unknown candidate order/);
});

test('studio ranks use parent, tag, status and count facts without a request per list', async () => {
  const ui = app(async () => {
    throw Error('Unexpected lookup');
  });
  const views = [
    {
      id: 'a',
      name: 'Favorites',
      filters: { studios: [parent], rules: [{ field: 'favorite', op: 'EQUALS', value: true }] },
    },
    {
      id: 'b',
      name: 'Labels',
      filters: { tags: [{ id: '3' }], rules: [{ field: 'child_count', op: 'EQUALS', value: 0 }] },
    },
    {
      id: 'c',
      name: 'Small',
      filters: { rules: [{ field: 'scene_count', op: 'BETWEEN', value: 1, value2: 9 }] },
    },
    {
      id: 'd',
      name: 'Unorganized',
      filters: { rules: [{ field: 'organized', op: 'EQUALS', value: false }] },
    },
  ];
  const facts = {
    parents: [null, 1, 1],
    favorite: [1, 1, 1],
    tags: ['3', null, '3'],
    child_count: [2, 0, 0],
    scene_count: [1, 2, 20],
    organized: [0, 0, 1],
  };
  const result = await ui.savedRanks(
    { kind: 'studios', item: '3' },
    { ids: ['1', '2', '3'], views, facts, folders: [] },
    signal,
    () => {},
  );
  assert.equal(result.failed.length, 0);
  assert.deepEqual(
    Array.from(result.rows, (x) => [x.id, x.rank]),
    [
      ['b', 1],
      ['a', 2],
    ],
  );
});
