import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './harness.mjs';

const t = app();
function fixture(count = 200, low = 80) {
  const tiers = [
    { id: 'up', name: 'Best', low: 90 },
    { id: 'middle', name: 'A', low },
    { id: 'down', name: 'Rest', low: 1 },
  ];
  const ids = Array.from({ length: count }, (_, i) => String(i + 1));
  const rows = { up: ['u'], middle: ids, down: ['d'] };
  const board = { tiers, rows };
  const focus = t.tierFocus(board, tiers[1]);
  return { board, focus, ids, tiers, groups: t.scoreRows(focus, new Set(ids)) };
}

test('score rows partition the existing order and agree with Review ratings across custom cutoffs', () => {
  for (const [n, low] of [
    [0, 80],
    [1, 80],
    [3, 51],
    [200, 80],
    [5000, 89],
    [50000, 70],
  ]) {
    const { board, focus, ids } = fixture(n, low);
    const eligible = new Set(ids.filter((id) => id !== '8' && id !== '10'));
    const grouped = t.scoreRows(focus, eligible);
    const proposed = t.proposals(board, eligible, 'view');
    const actual = [];
    for (const tier of grouped.tiers) {
      const row = grouped.rows[tier.id];
      assert.ok(row.length);
      row.forEach((id, i) => {
        assert.equal(ids[grouped.positions[tier.id][i]], id);
        actual.push([id, tier.low]);
      });
    }
    assert.equal(grouped.count, eligible.size);
    assert.deepEqual(
      actual,
      Array.from(proposed, ({ id, value }) => [id, value]),
    );
    const grid = t.layout(grouped.tiers, grouped.rows, 800, 600, 8000, 64, undefined, 36);
    if (n) assert.equal(grid[0].y, 36);
    assert.ok(grid.reduce((sum, r) => sum + r.shown.length, 0) < 240);
  }
});

test('dragging #115 to #90 shifts only intervening items and moves #100 to 8.4', () => {
  const { board, focus, ids, groups } = fixture();
  const positions = groups.positions['score-85'];
  assert.equal(positions[0], 78);
  assert.equal(positions.at(-1), 99);
  const p = t.scoreDrop(focus, positions, 114, 11);
  assert.equal(p.to, 89);
  assert.equal(p.value, 85);
  const rows = t.moveRows(board.rows, p.move);
  assert.equal(rows.up, board.rows.up);
  assert.equal(rows.down, board.rows.down);
  assert.deepEqual(rows.middle.slice(89, 92), ['115', '90', '91']);
  assert.equal(rows.middle[100], '100');
  assert.equal(t.changedScore(focus, p, 99, 85), 84);
  assert.equal(t.changedScore(focus, p, 89, 85), undefined);
  assert.deepEqual(
    rows.middle.filter((id) => id !== '115'),
    ids.filter((id) => id !== '115'),
  );
});

test('every gap lands in the indicated score, including singletons, ties and both outside edges', () => {
  for (const n of [1, 3, 42]) {
    const { board, focus, ids } = fixture(n);
    const groups = t.scoreRows(focus, new Set(ids.filter((id) => id !== '12')));
    for (const tier of groups.tiers) {
      const positions = groups.positions[tier.id];
      for (let gap = 0; gap <= positions.length; gap++) {
        for (let from = 0; from < n; from++) {
          if (ids[from] === '12') continue;
          const p = t.scoreDrop(focus, positions, from, gap);
          assert.equal(p.move.tier, 'middle');
          assert.equal(p.value, tier.low);
          assert.equal(t.rating(89, 80, p.to, n), tier.low);
          if (p.to === from) continue;
          const result = t.moveRows(board.rows, p.move);
          assert.equal(result.middle[p.to], ids[from]);
          assert.notEqual(p.move.anchor, p.move.item);
        }
      }
    }
  }
  const { focus, groups } = fixture();
  const positions = groups.positions['score-85'];
  assert.equal(t.scoreDrop(focus, positions, 114, positions.length).to, 99);
  assert.equal(t.scoreDrop(focus, positions, 34, 0).to, 78);
  assert.equal(t.scoreDrop(focus, positions, 81, 3).to, 81);
  assert.equal(t.scoreDrop(focus, positions, 81, 4).to, 81);
});

test('an unavailable neighbor never turns a self-drop into a move or offsets a snapped edge', () => {
  const { focus, ids } = fixture();
  const visible = new Set(ids);
  visible.delete('80');
  const positions = t.scoreRows(focus, visible).positions['score-85'];
  assert.deepEqual(Array.from(positions.slice(0, 2)), [78, 80]);
  assert.equal(t.scoreDrop(focus, positions, 78, 1).to, 78);
  assert.equal(t.scoreDrop(focus, positions, 80, 1).to, 80);
  const edge = t.scoreDrop(focus, positions, 12, 0);
  assert.equal(edge.to, 78);
  assert.equal(edge.move.anchor, '79');
  assert.equal(edge.move.after, true);
});

test('adjacent strips use the nearest end and recompute both scores, even on empty tiers', () => {
  for (const n of [1, 2, 30])
    for (const up of [true, false])
      for (const empty of [true, false]) {
        const { board, focus, tiers } = fixture(n);
        assert.equal(t.tierFocus(board, tiers[0]).above, undefined);
        assert.equal(t.tierFocus(board, tiers[2]).below, undefined);
        const key = up ? 'up' : 'down';
        if (empty) board.rows[key] = [];
        const p = t.adjacentDrop(board, focus, Math.floor(n / 2), up);
        const rows = t.moveRows(board.rows, p.move);
        assert.equal(rows[key].at(up ? -1 : 0), p.move.item);
        assert.equal(rows.middle.length, n - 1);
        const proposals = t.proposals({ ...board, rows }, new Set(), 'all');
        const scores = new Map(proposals.map(({ id, value }) => [id, value]));
        assert.equal(scores.get(p.move.item), p.value);
        focus.ids.forEach((id, i) => {
          if (id === p.move.item) return;
          const before = t.rating(89, 80, i, n);
          assert.equal(t.changedScore(focus, p, i, before) ?? before, scores.get(id));
        });
      }
});

test('focused Undo stops at entry and review remembers visited neighbors after Undo', () => {
  const { board, tiers } = fixture(3);
  const visible = new Set(Object.values(board.rows).flat());
  const visit = t.startVisit('middle');
  const review = () =>
    t.proposals(
      board,
      visible,
      'view',
      tiers.filter((tier) => visit.touched.has(tier.id)),
    );
  assert.equal(visit.canUndo(), false);
  assert.equal(review().length, 3);
  visit.saved('move', { tier: 'middle' });
  visit.saved('move', { tier: 'up' });
  visit.saved('undo', { tier: 'middle' });
  assert.equal(visit.canUndo(), true);
  visit.saved('undo', { tier: 'middle' });
  assert.equal(visit.canUndo(), false);
  assert.deepEqual(
    Array.from(review(), (p) => p.id),
    ['u', '1', '2', '3'],
  );
  assert.equal(t.proposals(board, visible, 'all', [tiers[1]]).length, 5);
  assert.deepEqual([...t.startVisit('middle').touched], ['middle']);
});

test('tier URLs retain rank links and only apply to global boards', () => {
  for (const kind of ['scenes', 'performers', 'studios']) {
    for (const view of ['all', 'a'.repeat(32), 'draft']) {
      const url = new URL(t.viewPath(kind, view), 'https://stash.test');
      url.searchParams.set('tier', 'middle');
      if (view !== 'draft') url.hash = 'item=12';
      const selection = t.readView(url);
      assert.equal(selection.tier, view === 'all' ? 'middle' : undefined);
      if (view !== 'draft') assert.equal(selection.target, '12');
    }
  }
});
