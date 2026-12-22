import { searchStudios, type FilterSource } from '@shared/filters';
import { records } from '../api';
import { label, type Kind } from '../model';
import { boardFields, boardFilters } from './boardFilters';
import { matchFilters } from './matching';
import { loadStudios, pickerGenders, pickerPage, pickerPageSize } from './pickers';
import { suggestedTitle } from './suggestedTitle';
import { gql } from '@shared/requests';

export async function boardCount(kind: Kind, f: any, signal: AbortSignal) {
  const type = label(kind);
  const query =
    'query($f:FindFilterType!,$where:' +
    type +
    'FilterType!){find' +
    type +
    's(filter:$f,' +
    type.toLowerCase() +
    '_filter:$where){count}}';
  const counts = await Promise.all(
    matchFilters(kind, f).map(
      async (where) =>
        (await gql(query, { f: { q: f.q || '', per_page: 1 }, where }, signal))['find' + type + 's'].count,
    ),
  );
  return counts.reduce((sum, n) => sum + n, 0);
}

export function boardSource(kind: Kind): FilterSource {
  return {
    fields: boardFields(kind),
    noun: kind.slice(0, -1),
    genders: pickerGenders,
    suggest: (rules) => suggestedTitle(kind, boardFilters(rules)),
    preview: (rules, signal) => boardCount(kind, boardFilters(rules), signal),
    async lookup(key, q, hidden, page, signal, cache) {
      if (key !== 'studio') {
        const data = await pickerPage(key, kind, q, hidden, page, signal);
        return { items: data.items, more: page * pickerPageSize < data.count };
      }
      const cacheKey = kind === 'studios' ? 'parents' : 'studios';
      const result = cache.get(cacheKey) || (await loadStudios([], signal, kind === 'studios'));
      cache.set(cacheKey, result);
      const { tree, totals } = result;
      const matches = searchStudios(tree.rows, q),
        end = page * pickerPageSize;
      const items = matches.slice(end - pickerPageSize, end);
      const ids = items.map((x) => x.id).filter((id) => !totals.has(id));
      if (ids.length)
        try {
          const rows = await records(
            'studios',
            ids,
            'id total:' + (kind === 'scenes' ? 'scene_count' : 'performer_count'),
            signal,
          );
          for (const row of rows) totals.set(row.id, row.total);
        } catch (e) {
          if (signal.aborted) throw e;
        }
      return {
        tree,
        items: items.map((x) => ({ ...x, total: totals.get(x.id) })),
        more: end < matches.length,
      };
    },
  };
}
