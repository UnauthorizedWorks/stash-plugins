import { build } from '../../../runtime/build.mjs';
await build(import.meta.url, 'tier-maker', ['api', 'board-filters', 'navigation', 'board', 'dialogs', 'app']);
