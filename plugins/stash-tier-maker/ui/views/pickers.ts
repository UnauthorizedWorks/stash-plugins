import { studioTree } from '@shared/filters';
import { type Kind } from '../model';
import { genderLabels } from './genders';
import { matchFilters } from './matching';
import { gql } from '@shared/requests';

export const pickerGenders = Object.keys(genderLabels).map((g) => (g === 'UNSET' ? 'UNKNOWN' : g));
export const pickerPageSize = 25;

// A page of name matches can separate children from their parents. Fetch just the
// links and labels once per editor, then search the complete tree locally.
export async function loadStudios(saved: any[], signal: AbortSignal, parentsOnly = false) {
  const items = [...saved]; // Keep saved IDs that are missing from Stash removable.
  for (let page = 1; ; page++) {
    const { findStudios } = await gql(
      'query($filter:FindFilterType!){findStudios(filter:$filter){count studios{id name parent_studio{id}}}}',
      { filter: { sort: 'id', page, per_page: 2000 } },
      signal,
    );
    items.push(...findStudios.studios);
    if (!findStudios.studios.length || items.length - saved.length >= findStudios.count) break;
  }
  const totals = new Map<string, number>();
  if (parentsOnly) {
    for (const row of items) {
      const parent = row.parent_studio?.id;
      if (parent) totals.set(parent, (totals.get(parent) || 0) + 1);
    }
    // Each parent selects its direct children. Adding descendants to the
    // selection would also include their children in the result.
    const tree = studioTree(items.filter((row) => totals.has(row.id)));
    return { tree: { ...tree, branch: (id: string) => [id] }, totals, page: 1 };
  }
  return { tree: studioTree(items), totals, page: 1 };
}

// The gender buttons narrow the picker only. They never alter the board's gender filter.
export async function pickerPage(
  entity: string,
  kind: Kind,
  q: string,
  excluded: string[],
  page: number,
  signal: AbortSignal,
) {
  const plural = entity + 's',
    key = 'find' + plural[0].toUpperCase() + plural.slice(1);
  const vars: any = { filter: { q, sort: 'name', per_page: pickerPageSize, page } };
  if (entity === 'performer' && excluded.length) {
    const genders = pickerGenders
      .filter((g) => !excluded.includes(g))
      .map((g) => (g === 'UNKNOWN' ? 'UNSET' : g));
    if (!genders.length) return { count: 0, items: [] };
    const [where, unset] = matchFilters('performers', { genders });
    vars.where = unset ? { ...where, OR: unset } : where;
  }
  const fields = entity === 'performer' ? 'gender disambiguation' : '';
  const count = kind.slice(0, -1) + '_count';
  const query =
    'query($filter:FindFilterType!' +
    (vars.where ? ',$where:PerformerFilterType!' : '') +
    '){' +
    key +
    '(filter:$filter' +
    (vars.where ? ',performer_filter:$where' : '') +
    '){count items:' +
    plural +
    '{id name ' +
    fields +
    ' total:' +
    count +
    '}}}';
  return (await gql(query, vars, signal))[key];
}
