import { filterEntityKeys, titleConditions } from '@shared/filters';
import { type Kind } from '../model';
import { boardFields } from './boardFilters';
import { editableGenderFilters, genderLabels } from './genders';

const titleEntities = ['performers', 'studios', 'tags'] as const;
export function suggestedTitle(kind: Kind, filters: any, imported: any = {}) {
  const f = kind === 'performers' ? editableGenderFilters(filters) : filters;
  const alternatives = (names: string[]) => new Intl.ListFormat('en', { type: 'disjunction' }).format(names);
  const adjectives = [];
  if (f.rating) adjectives.push(f.rating === 'yes' ? 'rated' : 'unrated');
  if (kind === 'scenes' && f.played) adjectives.push(f.played === 'yes' ? 'played' : 'unplayed');
  const genders = kind === 'performers' ? f.genders || [] : [];
  const listed = alternatives(
    genders.filter((g: string) => g !== 'UNSET').map((g: string) => genderLabels[g].toLowerCase()),
  );
  const missing = genders.includes('UNSET');
  const parts = ['All', adjectives.join(', '), !missing && listed, kind];
  if (missing) parts.push((listed ? 'listed as ' + listed + ' or ' : '') + 'with no recorded gender');
  const base = { ...f.base };
  const phrases = {
    performers: kind === 'scenes' ? 'with' : 'appearing with',
    studios: kind === 'studios' ? 'under' : 'from',
    tags: 'tagged',
  };
  for (const key of titleEntities) {
    const names = [];
    if (f[key]?.length) {
      const selected = f[key].map((r: any) => r.name);
      names.push(
        f[key.slice(0, -1) + '_mode'] === 'all'
          ? new Intl.ListFormat('en').format(selected)
          : alternatives(selected),
      );
    }
    if (base[key] && imported[key]?.length) {
      const all = base[key].modifier === 'INCLUDES_ALL';
      names.push(all ? new Intl.ListFormat('en').format(imported[key]) : alternatives(imported[key]));
      if (!base[key].excludes?.length) delete base[key];
    }
    if (names.length) parts.push(phrases[key] + ' ' + names.join(' and '));
  }
  if (kind === 'performers' && f.played)
    parts.push(f.played === 'yes' ? 'with recorded plays' : 'without recorded plays');
  if (f.o) parts.push(f.o === 'yes' ? 'with an O-count of at least 1' : 'with an O-count of 0');
  if (Object.keys(base).length) parts.push('in the Stash search');
  if (f.q?.trim()) parts.push('matching “' + f.q.trim() + '”');
  if (f.rules?.length) parts.push('where ' + titleConditions(boardFields(kind), f.rules));
  for (const field of filterEntityKeys) {
    const exclude = f[field + '_exclude'];
    if (exclude?.length) parts.push('except', alternatives(exclude.map((x: any) => x.name)));
  }
  const title = parts.filter(Boolean).join(' ').replace(/\s+/g, ' ');
  const chars = Array.from(title);
  return chars.length <= 120 ? title : chars.slice(0, 119).join('').trimEnd() + '…';
}
