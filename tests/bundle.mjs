import { build } from 'esbuild-wasm';
import { uiOptions } from '../scripts/build-ui.mjs';

// Only test entry points expose internals. Compile once per suite and reuse the
// script across isolated VM contexts, each with its own Stash API and hooks.
export async function testBundle(slug) {
  const { outputFiles } = await build({
    ...uiOptions(slug),
    entryPoints: [`plugins/stash-${slug}/tests/exports.ts`],
    globalName: 'pluginTests',
    write: false,
  });
  return outputFiles.find((file) => file.path.endsWith('.js')).text;
}
