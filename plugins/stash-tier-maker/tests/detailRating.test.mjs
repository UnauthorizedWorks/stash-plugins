import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from './harness.mjs';

const tiers = [
  { id: 'best', low: 93 },
  { id: 'next', low: 67 },
];
const placement = { rev: 6, tier: 'best', tiers };

function fixture({
  kind = 'scenes',
  count = 1,
  baseline = 95,
  current = baseline,
  rev = 7,
  fail = false,
} = {}) {
  const calls = [],
    writes = [];
  const { placeFromDetail } = app(async (_, { body }) => {
    const { variables: v } = JSON.parse(body);
    calls.push(v);
    let data;
    if (v.args?.op === 'setTier') {
      const { tier } = v.args;
      data = { runPluginOperation: { tier, rev: tier === placement.tier ? 6 : 7, count } };
    } else if (v.args?.op === 'revision') data = { runPluginOperation: { rev } };
    else if (v.ids) {
      const key = 'find' + kind[0].toUpperCase() + kind.slice(1);
      data = { [key]: { [kind]: [{ id: '22', rating100: current }] } };
    } else {
      writes.push(v);
      if (fail) throw Error('Unavailable');
      current = (v.input?.[0] ?? v.g0).rating100;
      data = {};
    }
    return { ok: true, json: async () => ({ data }) };
  });
  const pick = (tier) => placeFromDetail({ kind, item: '22', rating100: baseline }, placement, tier);
  return { calls, writes, pick };
}

test('detail ratings match Review ratings at the end of empty and populated custom tiers', async () => {
  for (const kind of ['scenes', 'performers', 'studios']) {
    for (const count of [1, 2, 100]) {
      const { calls, writes, pick } = fixture({ kind, count, baseline: count === 1 ? null : 95 });
      const { next, value, warning } = await pick('next');
      const rows = { best: [], next: [...Array(count - 1).fill('other'), '22'] };
      const expected = app().proposals({ tiers, rows }, new Set(['22']), 'view')[0].value;
      assert.equal(value, expected);
      assert.equal(warning, undefined);
      assert.equal(next.rev, 7);
      assert.deepEqual(calls[0].args, { op: 'setTier', kind, item: '22', tier: 'next', rev: 6 });
      assert.deepEqual(writes, [
        kind === 'scenes'
          ? { input: [{ id: '22', rating100: expected }] }
          : { g0: { ids: ['22'], rating100: expected } },
      ]);
      assert.deepEqual(
        calls.filter((v) => v.ids).map((v) => v.ids),
        [['22'], ['22']],
      );
    }
  }
});

test('removing a placement or keeping the current tier never touches Stash ratings', async () => {
  for (const target of [null, 'best']) {
    const { pick, calls } = fixture();
    assert.equal((await pick(target)).next.tier, target);
    assert.equal(calls.length, 1);
  }
});

test('a concurrent rating or board edit prevents an overwrite after placement', async () => {
  for (const options of [{ current: 13 }, { rev: 8 }]) {
    const { pick, writes } = fixture(options);
    const { next, warning, value } = await pick('next');
    assert.equal(next.tier, 'next');
    assert.match(warning, /Tier saved/);
    assert.equal(value, undefined);
    assert.equal(writes.length, 0);
  }
});

test('an unconfirmed score leaves the new tier in place and never retries the mutation', async () => {
  const { pick, writes } = fixture({ fail: true });
  const { next, warning, value } = await pick('next');
  assert.equal(next.tier, 'next');
  assert.equal(value, undefined);
  assert.match(warning, /Review ratings/);
  assert.equal(writes.length, 1);
});

test('guided detail moves rate only the confirmed position, including same-tier changes', async () => {
  const { placeFromDetail } = app(async (_, { body }) => {
    const { variables: v } = JSON.parse(body);
    let data;
    if (v.args?.op === 'placeAt') {
      assert.deepEqual(v.args, {
        op: 'placeAt',
        kind: 'scenes',
        item: '22',
        rev: 6,
        tier: 'best',
        anchor: '4',
      });
      data = { runPluginOperation: { tier: 'best', rev: 7, index: 1, count: 8 } };
    } else if (v.args) data = { runPluginOperation: { rev: 7 } };
    else if (v.ids) data = { findScenes: { scenes: [{ id: '22', rating100: current }] } };
    else {
      assert.deepEqual(v.input, [{ id: '22', rating100: 99 }]);
      current = v.input[0].rating100;
      data = {};
    }
    return { ok: true, json: async () => ({ data }) };
  });
  let current = 63;
  const result = await placeFromDetail(
    { kind: 'scenes', item: '22', rating100: current },
    placement,
    'best',
    '4',
  );
  assert.equal(result.value, 99);
  assert.equal(current, 99);
});

test('a scoped placement sends the original filter and stops before rating if the list changed', async () => {
  const calls = [];
  const { placeFromDetail } = app(async (_, { body }) => {
    calls.push(JSON.parse(body).variables);
    throw Error('The tier list changed.');
  });
  const selected = { id: 'saved', filters: { studios: [{ id: '7' }], rating: 'no' } };
  await assert.rejects(
    placeFromDetail({ kind: 'scenes', item: '22', rating100: null }, placement, 'best', '4', selected),
    /tier list changed/,
  );
  assert.deepEqual(
    calls.map((call) => call.args),
    [
      {
        op: 'placeAt',
        kind: 'scenes',
        item: '22',
        rev: 6,
        tier: 'best',
        anchor: '4',
        view: 'saved',
        signature: '{"rating":"no","studios":[{"id":"7"}]}',
      },
    ],
  );
});
