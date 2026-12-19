import { pluginId, useState } from '../stash';
import { type LibraryEntry } from './model';

export const browserPrefix = pluginId + '.browser.';
function getBrowserSetting(key: string) {
  try {
    return localStorage.getItem(browserPrefix + key);
  } catch {
    return null;
  }
}

export function useBrowserSetting(key: string, fallback: string, options?: string[]) {
  const [value, set] = useState(() => {
    const saved = getBrowserSetting(key);
    return saved && (!options || options.includes(saved)) ? saved : fallback;
  });
  return [
    value,
    (next: string) => {
      set(next);
      try {
        localStorage.setItem(browserPrefix + key, next);
      } catch {}
    },
  ] as const;
}

export function sidebarCollapsed() {
  try {
    const saved =
      getBrowserSetting('collapsed') ??
      (pluginId === 'stash-tier-maker' ? localStorage.getItem('tm-sidebar-collapsed') : null);
    if (saved === 'true' || saved === 'false') return saved === 'true';
  } catch {}
  return window.innerWidth < 900;
}

// Store exceptions to the default. Virtual folders start closed so links
// don't duplicate the whole collection when a tree first opens.
export function isFolded(item: LibraryEntry, toggles: Set<string>) {
  return item.special ? !toggles.has('open:' + item.id) : toggles.has(item.id);
}

export function foldedFolders(): Set<string> {
  try {
    const legacy =
      pluginId === 'stash-tier-maker' ? 'tm-sidebar-folders' : 'stash-completionist.closedFolders';
    const ids = JSON.parse(getBrowserSetting('folded') ?? localStorage.getItem(legacy) ?? '[]');
    if (Array.isArray(ids))
      return new Set(
        ids.filter((id) => typeof id === 'string' && /^(?:[a-f0-9-]{32,36}|open:[\w-]+)$/.test(id)),
      );
  } catch {}
  return new Set();
}
