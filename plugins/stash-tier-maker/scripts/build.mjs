import { build } from '../../../runtime/build.mjs';
await build(import.meta.url, 'tier-maker', ['api', 'navigation', 'board', 'dialogs', 'app']);
