import { readLibraryPath } from '@shared/browser';

export const recentTitle = 'New from Trackers';
export const feeds: Record<string, string> = {
  '@latest': 'Latest Releases',
  '@trending': 'Trending Scenes',
  '@people': 'Trending Performers',
};
export const isExplore = (id: string) => Object.hasOwn(feeds, id);
// View grouping is independent of the catalog rules edited by FilterBar.
export type SceneGrouping = {
  kind: 'studio' | 'coappearance';
  search: string;
  only?: { source: string; id: string };
  genders?: string[];
} | null;

export function groupingSignature(grouping?: SceneGrouping) {
  if (!grouping) return '';
  const { kind, search, only, genders } = grouping;
  return JSON.stringify([kind, search, only?.source, only?.id, [...(genders || [])].sort()]);
}

function readSceneGrouping(params: URLSearchParams): SceneGrouping {
  const kind = params.get('group');
  if (kind !== 'studio' && kind !== 'coappearance') return null;
  const search = (params.get(kind + 'Search') || '').trim().slice(0, 300);
  const source = params.get(kind + 'Source');
  const id = params.get(kind + 'Id');
  const grouping: SceneGrouping = { kind, search };
  if (search && source && id) grouping.only = { source, id };
  if (kind === 'coappearance') {
    const values = (params.get('coappearanceGenders') || '').split(',').slice(0, 32);
    const genders = [...new Set(values.filter((v) => /^[A-Z][A-Z_0-9]{0,47}$/.test(v)))].sort();
    if (genders.length) grouping.genders = genders;
  }
  return grouping;
}

export function writeSceneGrouping(params: URLSearchParams, grouping: SceneGrouping, saved?: SceneGrouping) {
  params.delete('group');
  params.delete('coappearanceGenders');
  for (const kind of ['studio', 'coappearance'])
    for (const field of ['Search', 'Source', 'Id']) params.delete(kind + field);
  if (!grouping) {
    // Distinguish an unsaved flat layout from a link to the view's default.
    if (saved) params.set('group', 'none');
    return;
  }
  const { kind, search, only } = grouping;
  params.set('group', kind);
  if (search) params.set(kind + 'Search', search);
  if (only) {
    params.set(kind + 'Source', only.source);
    params.set(kind + 'Id', only.id);
  }
  if (kind === 'coappearance' && grouping.genders?.length)
    params.set('coappearanceGenders', grouping.genders.join(','));
}

function collectionPath(params: URLSearchParams, tracker: string, view: any) {
  const path = readLibraryPath(params);
  if (isExplore(tracker)) return {};
  if (view?.folder && !path.saved) path.saved = view.folder;
  if (tracker && !view && !tracker.startsWith('@') && params.get('tab') !== 'views') path.tab = 'trackers';
  const kind = params.get('trackerKind');
  if (kind === 'studio' || kind === 'performer') path.trackerKind = kind;
  return path;
}

export const settingsSections = [
  { id: 'catalog', label: 'Catalog' },
  { id: 'whisparr', label: 'Whisparr' },
  { id: 'display', label: 'Display' },
  { id: 'activity', label: 'Library activity' },
  { id: 'data', label: 'Data' },
] as const;
export type SettingsSection = (typeof settingsSections)[number]['id'];

export function restoreNavigation(href: string, state: any) {
  const params = new URL(href).searchParams;
  const view = state.views.find((v: any) => v.id === params.get('view'));
  const requested = view?.tracker || params.get('tracker');
  const tracker =
    requested === '@wishlist' ||
    requested === '@recent' ||
    isExplore(requested) ||
    state.trackers.some((t: any) => t.id === requested)
      ? requested
      : '';
  const section = params.get('settings');
  const settings: SettingsSection | '' = settingsSections.find((s) => s.id === section)?.id || '';
  return {
    settings,
    path: collectionPath(params, tracker, view),
    tracker,
    view: tracker ? view : undefined,
    grouping: tracker ? (params.has('group') ? readSceneGrouping(params) : (view?.grouping ?? null)) : null,
  };
}
