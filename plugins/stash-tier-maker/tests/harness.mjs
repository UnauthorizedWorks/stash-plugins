import { testBundle } from '../../../tests/bundle.mjs';
import { runInNewContext } from 'node:vm';

export const source = await testBundle('tier-maker');
export function app(fetch, react = {}, globals = {}) {
  const api = {
    React: { Component: class {}, memo: (fn) => fn, ...react },
    libraries: {},
    components: {},
    register: { route() {} },
    patch: { before() {}, after() {} },
  };
  const ctx = { window: { PluginApi: api, innerHeight: 950 }, fetch, crypto, URLSearchParams, ...globals };
  runInNewContext(source, ctx);
  return { ...ctx.pluginTests, window: ctx.window };
}
