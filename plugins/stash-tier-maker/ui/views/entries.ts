import { filterEntityKeys, ruleSummary } from '@shared/filters';
import { type ArtSubject, type LibraryEntry, uniqueSubjects } from '@shared/browser';
import { type Kind } from '../model';
import { boardFields, boardRules } from './boardFilters';
import { genderLabels } from './genders';

export function describe(kind: Kind, filters: any) {
  const tags = [
    filters.q,
    ruleSummary(boardFields(kind), filters.rules || []),
    ...filterEntityKeys.flatMap((k) => (filters[k + '_exclude'] || []).map((x: any) => 'except ' + x.name)),
    kind === 'performers' && filters.genders?.map((g: string) => genderLabels[g]).join(' or '),
    filters.rating === 'yes' ? 'Rated' : filters.rating === 'no' ? 'Unrated' : '',
    filters.played === 'yes' ? 'Played' : filters.played === 'no' ? 'Unplayed' : '',
    filters.o === 'yes' ? 'O-count ≥ 1' : filters.o === 'no' ? 'O-count 0' : '',
    ...['studios', 'performers', 'tags'].flatMap((k) => (filters[k] || []).map((x: any) => x.name)),
    Object.keys(filters.base || {}).length ? 'Stash search' : '',
  ].filter(Boolean);
  return tags.join(', ') || 'All ' + kind;
}

export function tierEntries(library: any, kind: Kind, view: string): LibraryEntry[] {
  if (!library) return [];
  const folders = (library.folders || []).map((f: any) => ({ ...f, group: f.kind, directory: true }));
  return folders.concat(
    library.views.map((v: any) => {
      const subjects: ArtSubject[] = [];
      for (const entity of ['performer', 'studio', 'tag'] as const) {
        const field = entity + 's',
          criterion = v.filters.base?.[field];
        const excluded = new Set([
          ...(v.filters[entity + '_exclude'] || []).map((x: any) => x.id),
          ...(Array.isArray(criterion?.excludes) ? criterion.excludes.map(String) : []),
          ...(criterion?.modifier === 'EXCLUDES' && Array.isArray(criterion.value)
            ? criterion.value.map(String)
            : []),
        ]);
        for (const item of v.filters[field] || [])
          if (!excluded.has(String(item.id)))
            subjects.push({ kind: entity, id: String(item.id), name: item.name });
        // Only explicit positive criteria from imported Stash searches can feature in the cover.
        if (['INCLUDES', 'INCLUDES_ALL'].includes(criterion?.modifier) && Array.isArray(criterion.value)) {
          for (const id of criterion.value.map(String)) {
            if (!excluded.has(id)) subjects.push({ kind: entity, id });
          }
        }
      }
      const search = ruleSummary(boardFields(v.kind), boardRules(v.kind, v.filters));
      return {
        id: v.id,
        name: v.name,
        group: v.kind,
        parent: v.folder,
        active: v.kind === kind && v.id === view,
        subjects: uniqueSubjects(subjects),
        search,
      };
    }),
  );
}
