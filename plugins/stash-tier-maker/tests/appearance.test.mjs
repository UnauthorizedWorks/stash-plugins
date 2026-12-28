import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { app } from './harness.mjs';

const ui = app(undefined, { ...React, useLayoutEffect: React.useEffect });
const settings = { defaults: {}, overrides: {} };
const render = (options = {}, rating100 = 71) =>
  renderToStaticMarkup(
    React.createElement(ui.Ribbon, {
      tier: {
        name: 'S / A very long name',
        short: 'Top',
        color: '#ff8282',
        rank: 23,
        appearance: { ...ui.defaults, ...options },
      },
      rating100,
    }),
  );

test('Double Band starts top left, includes the actual score and omits rank until enabled', () => {
  const html = render();
  assert.match(html, /data-corner="tl"/);
  assert.match(html, /tm-ribbon-stacked tm-two-bands/);
  assert.match(html, /aria-label="S \/ A very long name, Rating 7.1"/);
  assert.match(html, />Top</);
  assert.doesNotMatch(html, /#23/);
  const rank = render({ rank: true, rating: false });
  assert.match(rank, /Overall rank #23/);
  assert.doesNotMatch(rank, /tm-band-score|7\.1/);
  assert.doesNotMatch(render({}, null), /tm-two-bands|tm-band-numbers/);
  assert.doesNotMatch(render({ tier: false, rating: false }), /role="img"/);
  assert.match(render({ position: 'br', style: 'flag' }), /data-corner="br".*tm-ribbon-flag/);
  assert.match(render({ style: 'split', tier: false }), /tm-ribbon-split.*Rating 7.1/);
});

test('native scores respect star precision, decimal settings and localized punctuation', () => {
  assert.equal(ui.ratingText({ textContent: 'Rating: 3.5' }, 71), '3.5');
  assert.equal(ui.ratingText({ textContent: 'Score : 7,1' }, 71), '7,1');
  assert.equal(ui.ratingText(null, 100), '10');
  assert.equal(ui.ratingText(null, null), '');
});

test('only edited fields override shared values, including explicit false and zero', () => {
  const { change, cardLayout: layout } = ui;
  let current = change(settings, 'scenes', 'position', 'br');
  current = change(current, 'scenes', 'rating', false);
  current = change(current, 'scenes', 'spacing', 0);
  current = change(current, 'defaults', 'spacing', 30);
  current = change(current, 'defaults', 'style', 'flag');
  assert.equal(layout(current, 'scenes').style, 'flag');
  assert.equal(layout(current, 'scenes').position, 'br');
  assert.equal(layout(current, 'scenes').spacing, 0);
  assert.equal(layout(current, 'scenes').rating, false);
  assert.equal(layout(current, 'performers').rating, true);
  assert.equal(layout(current, 'studios').position, 'tl');
  const reset = change(current, 'scenes', 'spacing');
  assert.equal(layout(reset, 'scenes').spacing, 30);
  assert.equal(layout(reset, 'scenes').rating, false);
  assert.deepEqual(layout(change(reset, 'scenes'), 'scenes'), layout(current, 'defaults'));
  assert.deepEqual(settings, { defaults: {}, overrides: {} });
});

test('one verified prefix serves a grid when the backend cannot read Stash locally', async () => {
  const requests = [];
  const fetch = async (_, { body }) => {
    const { args, ids } = JSON.parse(body).variables;
    requests.push(args || ids);
    const data = args
      ? {
          runPluginOperation: {
            appearance: { rank: true },
            prefix: ['3', '4', '1', '2'],
            tiers: [{ ids: ['1', '2'], name: 'High', color: '#ffffff', short: 'H' }],
          },
        }
      : { findScenes: { scenes: [{ id: '2' }, { id: '1' }, { id: '3' }] } };
    return { ok: true, json: async () => ({ data }) };
  };
  const document = { addEventListener() {}, removeEventListener() {} };
  const { cardTiers } = app(fetch, {}, { document, AbortController, queueMicrotask });
  const result = {};
  const subscribe = cardTiers('scenes');
  const remove = ['1', '2'].map((id) =>
    subscribe({
      id,
      show: (tier) => {
        result[id] = tier;
      },
    }),
  );
  await new Promise(setImmediate);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].appearance, true);
  assert.deepEqual(requests[1], ['3', '4', '1', '2']);
  assert.equal(result['1'].short, 'H');
  assert.equal(result['1'].rank, 2);
  assert.equal(result['2'].rank, 3);
  remove.forEach((fn) => fn());
});

test('settings use a dedicated path with links to each tier editor', () => {
  const root = '/plugins/stash-tier-maker';
  assert.equal(ui.readSettings({ pathname: root }), null);
  for (const kind of ['scenes', 'performers', 'studios']) {
    const url = new URL(ui.settingsPath('tiers', kind), 'http://localhost');
    assert.equal(url.pathname, root + '/settings');
    assert.equal(ui.readSettings(url).section, 'tiers');
    assert.equal(ui.readSettings(url).kind, kind);
  }
  assert.equal(ui.readSettings({ pathname: root + '/settings/' }).section, 'appearance');
});

test('short names do not save board definitions and removed populated tiers need destinations', () => {
  const saved = {
    ...settings,
    version: 3,
    labels: { scenes: {}, performers: {}, studios: {} },
    revisions: { scenes: 8 },
    counts: { scenes: { S: 20 } },
    boards: {
      scenes: [
        { id: 'S', name: 'Top', low: 90 },
        { id: 'A', name: 'Good', low: 1 },
      ],
      performers: [],
      studios: [],
    },
  };
  const draft = ui.draftFrom(saved);
  assert.equal(ui.changes(saved, draft).dirty, false);
  draft.settings.labels = { ...saved.labels, scenes: { S: 'Best' } };
  const edits = ui.changes(saved, draft);
  assert.equal(edits.dirty, true);
  assert.equal(Object.keys(edits.payload.changes).length, 0);
  draft.boards = { ...saved.boards, scenes: [saved.boards.scenes[1]] };
  assert.equal(ui.changes(saved, draft).invalid, 'scenes');
  draft.destinations.scenes = { S: 'A' };
  const update = ui.changes(saved, draft);
  assert.equal(update.invalid, undefined);
  assert.equal(update.payload.changes.scenes.rev, 8);
});
