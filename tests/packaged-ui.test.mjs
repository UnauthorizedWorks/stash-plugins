import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, Script } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const slugs = ['completionist', 'tier-maker'];
const bundles = new Map(
  slugs.map((slug) => {
    const file = new URL(`../dist/stash-${slug}/ui/${slug}.js`, import.meta.url);
    return [slug, new Script(readFileSync(file, 'utf8'), { filename: file.pathname })];
  }),
);

test('minified scripts tolerate an absent or incomplete host', () => {
  for (const script of bundles.values()) {
    for (const PluginApi of [undefined, {}, { React }]) {
      script.runInNewContext({ window: { PluginApi } });
    }
  }
});

test('Tier Maker loads all detail links on mount without a popover or a second request', async () => {
  const view = 'a'.repeat(32);
  for (const kind of ['scenes', 'performers']) {
    const patches = new Map(),
      effects = [],
      state = [],
      calls = [];
    let cursor = 0;
    const PluginApi = {
      React: {
        ...React,
        useState(initial) {
          const index = cursor++;
          if (!(index in state)) state[index] = initial;
          return [state[index], (value) => (state[index] = value)];
        },
        useEffect: (fn) => effects.push(fn),
      },
      register: { route() {} },
      patch: { before: (name, fn) => patches.set(name, fn) },
      libraries: {
        ReactRouterDOM: { Link: ({ to, children }) => React.createElement('a', { href: to }, children) },
      },
    };
    const snapshot = {
      ids: ['1', '2'],
      rev: 5,
      facts: { studios: [4, 8] },
      folders: [],
      views: [{ id: view, name: 'My list', filters: { studios: [{ id: '8' }] } }],
    };
    bundles.get('tier-maker').runInNewContext({
      window: { PluginApi },
      AbortController,
      document: { addEventListener() {}, removeEventListener() {} },
      fetch: async (_, init) => {
        calls.push(JSON.parse(init.body).variables.args);
        return { ok: true, json: async () => ({ data: { runPluginOperation: snapshot } }) };
      },
    });
    const pane = React.createElement('section', { eventKey: 'scene-details-panel' });
    const detail =
      kind === 'scenes'
        ? patches.get('ScenePage.TabContent')({ scene: { id: '2' }, children: [pane] })[0].children[0].props
            .children[0]
        : patches.get('PerformerDetailsPanel.DetailGroup')({ performer: { id: '2' } })[0].children[0];
    assert.equal(renderToStaticMarkup(detail), '');
    const cleanup = effects.map((effect) => effect());
    await new Promise(setImmediate);
    cursor = 0;
    const html = renderToStaticMarkup(detail);
    for (const fn of cleanup) fn?.();
    assert.deepEqual(calls, [{ op: 'rankContext', kind, item: '2', includeLists: true, verify: true }]);
    assert.doesNotMatch(html, /<button|<dialog|aria-haspopup/);
    assert.ok(html.includes('/plugins/stash-tier-maker/' + kind + '#item=2'));
    assert.ok(html.includes('/plugins/stash-tier-maker/' + kind + '/' + view + '#item=2'));
    assert.match(html, /#2.*All (scenes|performers).*#1.*My list/);
  }
});

for (const order of [[slugs[0]], [slugs[1]], slugs, [...slugs].reverse()]) {
  test('release routes and navigation work with ' + order.join(' then '), () => {
    const routes = new Map(),
      details = new Map(),
      patches = [];
    const location = new URL('http://localhost/');
    const PluginApi = {
      // Server rendering has no DOM to measure. Effects run only in the browser.
      React: { ...React, useLayoutEffect: React.useEffect },
      register: { route: (path, component) => routes.set(path, component) },
      patch: {
        before(name, patch) {
          if (name === 'MainNavBar.MenuItems') patches.push(patch);
          else details.set(name, patch);
        },
        after(name) {
          assert.ok(!['SceneList', 'PerformerList'].includes(name), 'Unexpected Stash list patch: ' + name);
        },
      },
      libraries: {
        ReactRouterDOM: { useHistory: () => ({ location }), useLocation: () => location },
        Bootstrap: { Nav: { Link: 'div' }, Button: 'button' },
        ReactFontAwesome: { FontAwesomeIcon: 'svg' },
        FontAwesomeSolid: {},
      },
    };
    const context = createContext({
      window: { PluginApi, location, innerWidth: 1280 },
      URLSearchParams,
      console,
    });
    for (const slug of order) bundles.get(slug).runInContext(context);
    assert.deepEqual(
      [...routes.keys()],
      order.map((slug) => '/plugins/stash-' + slug),
    );
    assert.equal(patches.length, order.length);
    assert.deepEqual(
      [...details.keys()],
      order.includes('tier-maker') ? ['ScenePage.TabContent', 'PerformerDetailsPanel.DetailGroup'] : [],
    );
    if (details.size) {
      const pane = React.createElement('section', { eventKey: 'scene-details-panel' }, 'Details');
      const other = React.createElement('section', { eventKey: 'scene-history-panel' }, 'History');
      const [scene] = details.get('ScenePage.TabContent')({ scene: { id: '3' }, children: [pane, other] });
      assert.equal(scene.children[1], other);
      assert.equal(scene.children[0].props.children[0].props.item, '3');
      assert.equal(scene.children[0].props.children[1], 'Details');
      const [performer] = details.get('PerformerDetailsPanel.DetailGroup')({
        performer: { id: '42' },
        children: 'Bio',
      });
      assert.equal(performer.children[0].props.item, '42');
      assert.equal(performer.children[1], 'Bio');
    }
    assert.equal(context.pluginTests, undefined);
    let menu = { children: [] };
    for (let pass = 0; pass < 2; pass++) {
      for (const patch of patches) [menu] = patch(menu);
    }
    assert.equal(menu.children.length, order.length);
    for (const [path, App] of routes) {
      location.pathname = path;
      const html = renderToStaticMarkup(React.createElement(App));
      assert.match(html, /<aside\b/);
      assert.match(html, /<\/aside>.*<main\b/);
      assert.match(html, path.endsWith('tier-maker') ? /Loading library/ : /Loading collection/);
    }
  });
}
