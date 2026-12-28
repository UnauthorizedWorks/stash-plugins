import { artCache, artKey, type ArtSubject } from './artwork';
import { isFolded } from './settings';

// Shared library browser. An adapter supplies the entries and owns navigation
// and mutations. Folder IDs and saved IDs are stable across renames and moves.
export type LibraryEntry = {
  id: string;
  group: string;
  name: string;
  parent?: string | null;
  directory?: boolean;
  subjects?: ArtSubject[];
  search?: string;
  // Special entries are read-only. Their children reference the original
  // entries without changing the index of real parents or search results.
  special?: {
    icon: React.ReactNode;
    links?: LibraryEntry[];
    empty?: string;
    order?: number;
    reopen?: boolean;
  };
  detail?: string;
  detailContent?: React.ReactNode;
  meter?: React.ReactNode;
  completion?: number;
  complete?: boolean;
  partial?: boolean;
  active?: boolean;
};
export type LibraryGroup = {
  id: string;
  label: string;
  glyph: string;
  fixed?: LibraryEntry;
  trackers?: 'performer' | 'studio';
  standaloneTab?: boolean;
  createView?: () => void;
};
export type LibraryPath = Record<string, string>;
export type LibraryConfig = {
  title: string;
  pageTitle?: string;
  home: boolean;
  ready: boolean;
  locked: boolean;
  completionSort?: boolean;
  entries: LibraryEntry[];
  groups: LibraryGroup[];
  path: LibraryPath;
  navigate: (path: LibraryPath, replace?: boolean) => void;
  open: (entry: LibraryEntry, via?: string) => void;
  groupTab?: string;
  deleteEntry?: (entry: LibraryEntry) => void;
  switchTab?: (tab: string, trackerKind?: string) => void;
  change: (op: string, args: any) => Promise<void>;
};
export function readLibraryPath(search: string | URLSearchParams, tabs: readonly string[] = ['trackers']) {
  const path: LibraryPath = {};
  if (!search) return path;
  const query = typeof search === 'string' ? new URLSearchParams(search) : search;
  for (const key of ['saved', 'scenes', 'performers', 'studios']) {
    const id = query.get(key);
    if (id && /^[\w-]+$/.test(id)) path[key] = id;
  }
  const tab = query.get('tab');
  if (tab && tabs.includes(tab)) path.tab = tab;
  return path;
}

export function libraryQuery(path: LibraryPath) {
  return Object.entries(path)
    .filter(([, id]) => id)
    .map(([key, id]) => key + '=' + encodeURIComponent(id))
    .join('&');
}

export const libraryCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export function libraryIndex(entries: LibraryEntry[], reverse = false, byCompletion = false) {
  const byId = new Map(entries.map((x) => [x.id, x]));
  const children = new Map<string, LibraryEntry[]>();
  // Keep pinned files above expandable virtual folders in either sort direction.
  const rank = (x: LibraryEntry) => (x.special ? (x.directory ? 1 : 0) : x.directory ? 2 : 3);
  const direction = reverse ? -1 : 1;
  function sort(a: LibraryEntry, b: LibraryEntry) {
    const category = rank(a) - rank(b);
    if (category) return category;
    if (a.special?.order != null || b.special?.order != null)
      return (a.special?.order ?? Infinity) - (b.special?.order ?? Infinity);
    if (byCompletion) {
      // Folders and ties stay A–Z. Deferred counters follow known values in either direction.
      if (a.completion == null || b.completion == null) {
        if (a.completion != null) return -1;
        if (b.completion != null) return 1;
      } else if (a.completion !== b.completion) return direction * (a.completion - b.completion);
    }
    return (byCompletion ? 1 : direction) * libraryCollator.compare(a.name, b.name);
  }
  for (const x of entries) {
    if (x.special?.links) children.set(x.id, [...x.special.links]);
    const key = x.parent && byId.get(x.parent)?.directory ? x.parent : x.group;
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(x);
  }
  children.forEach((list) => list.sort(sort));
  function trail(id?: string | null) {
    const result: LibraryEntry[] = [],
      seen = new Set();
    let next = id && byId.get(id);
    while (next && next.directory && !seen.has(next.id)) {
      result.push(next);
      seen.add(next.id);
      next = next.parent && byId.get(next.parent);
    }
    return result.reverse();
  }
  return { byId, children, trail, sort };
}

type BrowserIndex = ReturnType<typeof libraryIndex>;
export type Folder = Pick<LibraryEntry, 'id' | 'name' | 'parent'> & { kind?: string };
export function folderChoices(folders: Folder[], kind?: string) {
  const index = libraryIndex(
    folders.filter((f) => !kind || f.kind === kind).map((f) => ({ ...f, directory: true, group: 'root' })),
  );
  return folderPaths(index, 'root');
}

export function folderPaths(index: BrowserIndex, group: string) {
  return [...index.byId.values()]
    .filter((entry) => entry.directory && !entry.special && entry.group === group)
    .map(({ id }) => [
      id,
      index
        .trail(id)
        .map((f) => f.name)
        .join(' / '),
    ])
    .sort((a, b) => libraryCollator.compare(a[1], b[1]));
}

export function moveRoots(index: BrowserIndex, ids: string[]) {
  // Moving a folder already takes all selected descendants along with it.
  const selected = new Set(ids);
  return ids
    .map((id) => index.byId.get(id))
    .filter(
      (x): x is LibraryEntry =>
        !!x && !x.special && !index.trail(x.parent).some((parent) => selected.has(parent.id)),
    );
}

export function canFile(index: BrowserIndex, items: LibraryEntry[], group: string, target: string) {
  if (!items.length || items.some((x) => x.special || x.group !== group)) return false;
  const folder = target && index.byId.get(target);
  if (target && (!folder || !folder.directory || folder.special || folder.group !== group)) return false;
  const ancestors = new Set(index.trail(target).map((f) => f.id));
  return !items.some((x) => ancestors.has(x.id)) && items.some((x) => (x.parent || '') !== target);
}

export function selectLibraryRange(
  order: string[],
  selected: string[],
  anchor: string,
  id: string,
  shift: boolean,
  add: boolean,
) {
  const start = order.indexOf(anchor),
    end = order.indexOf(id);
  if (shift && start >= 0 && end >= 0) {
    const range = order.slice(Math.min(start, end), Math.max(start, end) + 1);
    return add ? [...new Set([...selected, ...range])] : range;
  }
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

export function visibleEntries(
  index: BrowserIndex,
  group: string,
  folder: string,
  tree: boolean,
  folded: Set<string>,
  search: string,
) {
  const links = index.byId.get(folder)?.special?.links;
  if (search) {
    return (links ? [...links] : [...index.byId.values()])
      .filter(
        (x) =>
          x.group === group &&
          [
            x.name,
            x.search,
            ...(x.subjects || []).flatMap((s) => [s.name, artCache.get(artKey(s))?.record?.name]),
          ]
            .filter(Boolean)
            .join(' ')
            .toLocaleLowerCase()
            .includes(search),
      )
      .sort(index.sort)
      .map((x) => ({ x, depth: 0, via: links ? folder : undefined }));
  }
  type Row = { x: LibraryEntry; depth: number; via?: string };
  const rows: Row[] = [];
  const root = tree ? group : folder || group;
  const stack: Row[] = (index.children.get(root) || [])
    .map((x) => ({ x, depth: 0, via: index.byId.get(root)?.special ? root : undefined }))
    .reverse();
  while (stack.length) {
    const row = stack.pop()!;
    rows.push(row);
    if (tree && row.x.directory && !isFolded(row.x, folded)) {
      const children = index.children.get(row.x.id) || [];
      const via = row.x.special ? row.x.id : undefined;
      for (let i = children.length - 1; i >= 0; i--)
        stack.push({ x: children[i], depth: row.depth + 1, via });
    }
  }
  return rows;
}
