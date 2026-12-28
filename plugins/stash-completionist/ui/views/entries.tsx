import { ruleSummary } from '@shared/filters';
import {
  artEndpoint,
  libraryIcon,
  type ArtSubject,
  type LibraryEntry,
  type LibraryGroup,
  uniqueSubjects,
} from '@shared/browser';
import { feeds, recentTitle } from './navigation';
import { icon } from '../icons';
import { percentage } from '../Ratio';
import { compactCompletion, completionCount, count } from '../scenes/CompletionBar';
import { catalogFields } from './catalogFilters';
import { createElement } from '@shared/stash';

export const completedFolder = 'completed';
export const collectionGroups: LibraryGroup[] = [
  { id: 'saved', label: 'Views', glyph: 'scene' },
  { id: 'people', label: 'Performers', glyph: 'performer', trackers: 'performer' },
  { id: 'companies', label: 'Studios', glyph: 'studio', trackers: 'studio' },
  { id: 'explore', label: 'Explore', glyph: 'scene', standaloneTab: true },
];
export function completionEntries(state: any, trackerId: string, viewId: string): LibraryEntry[] {
  if (!state) return [];
  const endpoints = new Map<string, string>(state.sources.map((s: any) => [s.id, artEndpoint(s.endpoint)]));
  const names = new Map<string, string>(
    (state.filter_names || []).map(([source, kind, id, name]: string[]) => [
      [source, kind, id].join('|'),
      name,
    ]),
  );
  const trackers = new Map<string, any>(state.trackers.map((t: any) => [t.id, t]));
  const entries: LibraryEntry[] = (state.folders || []).map((f: any) => ({
    ...f,
    directory: true,
    group: 'saved',
  }));
  function add(item: any, t: any, view: boolean) {
    const subjects: ArtSubject[] = [];
    if (t?.local_id && !item.filters?.[t.kind + '_exclude']?.includes(t.remote_id))
      subjects.push({ id: String(t.local_id), kind: t.kind, name: t.name });
    const endpoint = endpoints.get(t?.source);
    const search = [t?.name, item.filters?.search, ruleSummary(catalogFields, item.filters?.rules || [])];
    for (const kind of ['performer', 'studio', 'tag'] as const) {
      for (const id of item.filters?.[kind + '_exclude'] || [])
        search.push(names.get([t?.source, kind, id].join('|')));
      for (const id of item.filters?.[kind] || []) {
        if (t?.kind === kind && id === t.remote_id) continue;
        const name = names.get([t?.source, kind, id].join('|'));
        if (name) search.push(name);
        if (endpoint) subjects.push({ id, kind, endpoint, name });
      }
    }
    const c = item.counters;
    const suffix = t?.complete ? '' : ', partial';
    entries.push({
      id: item.id,
      name: item.name,
      group: view ? 'saved' : t.kind === 'studio' ? 'companies' : 'people',
      parent: view ? item.folder : null,
      subjects: uniqueSubjects(subjects),
      search: search.filter(Boolean).join(' '),
      active: view ? viewId === item.id : !viewId && trackerId === item.id,
      meter: c && compactCompletion(c),
      completion: c && percentage(c.k, c.n),
      detail: count(c) + suffix,
      detailContent: c && (
        <span>
          {completionCount(c)}
          {suffix}
        </span>
      ),
      complete: !!t?.complete && c?.n > 0 && c.k === c.n,
      partial: c?.k > 0,
    });
  }
  for (const t of state.trackers) add(t, t, false);
  for (const v of state.views) add(v, trackers.get(v.tracker), true);
  const links = entries.filter((x) => x.group === 'saved' && x.complete);
  for (const [order, [id, name]] of Object.entries(feeds).entries())
    entries.push({
      id,
      name,
      group: 'explore',
      active: trackerId === id,
      special: {
        order,
        icon: (
          <span className="sc-feed-icon">
            {id === '@people' ? libraryIcon('performer') : icon(id === '@latest' ? 'clock' : 'trending')}
          </span>
        ),
      },
    });
  entries.push(
    {
      id: '@recent',
      name: recentTitle,
      group: 'saved',
      active: trackerId === '@recent',
      special: { icon: <span className="sc-feed-icon">{icon('clock')}</span> },
    },
    {
      id: completedFolder,
      name: 'Completed',
      group: 'saved',
      directory: true,
      special: {
        links,
        icon: (
          <span className="sc-completed-folder">
            {libraryIcon('folder')}
            {icon('check')}
          </span>
        ),
        empty: state.counts_pending
          ? 'Loading counts…'
          : 'Views appear here when you have every non-ignored scene.',
      },
    },
    {
      id: '@wishlist',
      name: 'Wishlisted',
      group: 'saved',
      active: trackerId === '@wishlist',
      special: { icon: <span className="sc-wish-file">{icon('heart')}</span> },
    },
  );
  return entries;
}
