import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { app } from './harness.mjs';

test('tier choices keep their color separate from the name and mark just the current tier', () => {
  const tiers = [
    { id: 'a', name: 'Top tier', color: '#ffaabb' },
    { id: 'b', name: 'Next tier', color: '#12beef' },
  ];
  const ui = app(undefined, { ...React, useState: () => [true, () => {}] }, { document: {} });
  const api = ui.window.PluginApi;
  api.ReactDOM = { createPortal: (element) => element };
  api.libraries.Bootstrap = {
    Dropdown: Object.assign(({ children }) => children, {
      Toggle: () => null,
      Menu: ({ children }) => children,
      Header: 'header',
      Item: ({ eventKey, ...props }) => React.createElement('button', { ...props, value: eventKey }),
    }),
  };
  const render = (current) => renderToStaticMarkup(React.createElement(ui.TierMenu, { tiers, current }));
  const html = render(tiers[1]);
  assert.equal(html.match(/aria-checked="true"/g).length, 1);
  assert.match(html, /aria-checked="true"[^>]*value="b"/);
  for (const tier of tiers) {
    assert.ok(html.includes('class="tm-tier-swatch" style="background-color:' + tier.color + '"'));
    assert.ok(html.includes('<span class="tm-tier-name">' + tier.name + '</span>'));
  }
  assert.equal(html.replace(/<[^>]+>/g, ''), 'Top tierNext tierHelp me rankRemove from tier');
  assert.match(render(undefined), /value="help:rank"[^>]*><svg.*?<span class="tm-tier-name">Help me rank/);
  assert.doesNotMatch(render(undefined), /Remove from tier|aria-checked="true"/);
});
