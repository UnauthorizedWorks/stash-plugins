import { build } from 'esbuild-wasm';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export function uiOptions(slug, output = 'dist') {
  const plugin = 'stash-' + slug;
  return {
    absWorkingDir: root,
    entryPoints: { [slug]: `./plugins/${plugin}/ui/index` },
    outdir: join(output, plugin, 'ui'),
    bundle: true,
    format: 'iife',
    target: 'es2022',
    define: { __PLUGIN_ID__: JSON.stringify(plugin) },
    // Guard module initialization too. Stash owns React, including its hooks and memo.
    banner: { js: 'if (window.PluginApi?.React && window.PluginApi?.register) {' },
    footer: { js: '}' },
  };
}

if (import.meta.main) {
  for (const slug of ['completionist', 'tier-maker']) {
    await build({ ...uiOptions(slug, process.argv[2]), minify: true });
  }
}
