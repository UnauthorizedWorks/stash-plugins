import { useEffect, useState } from '@shared/stash';
import { rpc } from '../api';
import type { Kind } from '../model';
import { savedRanks, type Context, type Rank } from '../rankings/ranks';
import type { Search } from './search';

export type ListRank = Rank & { filters: object; accepts?: (value?: number) => boolean };

export function listName(row: Rank) {
  return row.folder ? row.name + ' (' + row.folder + ')' : row.name;
}

// Stash can verify away deleted records. Preserve the original board indices
// for comparisons and previews, even when the verified columns are shorter.
function boardPositions(search: Search, ids: string[]) {
  if (search.rows.reduce((n, row) => n + row.ids.length, 0) === ids.length - 1) return;
  const positions: number[] = [];
  let offset = 0;
  for (const row of search.rows) {
    for (const id of row.ids) {
      if (id === ids[positions.length]) positions.push(offset);
      offset++;
    }
  }
  if (positions.length !== ids.length - 1) throw Error('Board changed.');
  return positions;
}

// Direct placements also change the item's rating. Evaluate that part of a
// filter locally so moving the marker between scores never repeats a search.
function ratingTest(rule: any) {
  const { op, value, value2 } = rule;
  switch (op) {
    case 'IS_NULL':
      return (n: number) => n == null;
    case 'NOT_NULL':
      return (n: number) => n != null;
    case 'GREATER_THAN':
      return (n: number) => n != null && n > value;
    case 'LESS_THAN':
      return (n: number) => n != null && n < value;
    case 'EQUALS':
      return (n: number) => n === value;
    case 'NOT_EQUALS':
      return (n: number) => n != null && n !== value;
    case 'BETWEEN':
      return (n: number) => n != null && n >= value && n <= value2;
  }
}

export async function listRanks(kind: Kind, search: Search, active: string, signal: AbortSignal) {
  const subject = { kind, item: search.item };
  const context: Context = await rpc(
    { op: 'rankContext', ...subject, includeLists: true, verify: true, preview: true },
    signal,
  );
  if (context.rev !== search.rev || context.ids.at(-1) !== search.item) throw Error('Board changed.');
  context.preview = true;
  const verified = boardPositions(search, context.ids);
  const filters = new Map(context.views.map((view) => [view.id, view.filters]));
  const ratings = context.facts?.rating100 as number[];
  const tests = new Map<string, (n: number) => boolean>();
  context.views = context.views
    .filter((view) => view.id !== active)
    .map((view) => {
      const { rating, rules, ...rest } = view.filters as any;
      const rule =
        rules?.find((r: any) => r.field === 'rating100') ??
        (rating && { op: rating === 'yes' ? 'NOT_NULL' : 'IS_NULL' });
      const test = rule && ratingTest(rule);
      if (!test) return view;
      tests.set(view.id, test);
      // Without a rating column Stash matches the current rating directly.
      // Keep the predicate to hide that rank if confirmation would remove it.
      if (!ratings) return view;
      const keep = rules?.filter((r: any) => r.field !== 'rating100');
      return { ...view, filters: keep?.length ? { ...rest, rules: keep } : rest };
    });
  const { rows, failed } = await savedRanks(subject, context, signal, () => {});
  const lists: ListRank[] = rows.map((row) => {
    const test = tests.get(row.id);
    const matches = test && ratings ? row.positions.filter((i) => test(ratings[i])) : row.positions;
    return {
      ...row,
      filters: filters.get(row.id),
      positions: verified ? matches.map((i) => verified[i]) : matches,
      population: matches.length + 1,
      accepts: test && ((value = ratings?.at(-1)) => value === undefined || test(value)),
    };
  });
  return { lists, verified, failed: !!failed.length };
}

export function useListRanks(kind: Kind, search: Search, active?: string) {
  const [state, setState] = useState<{ lists: ListRank[]; verified?: number[]; failed: boolean }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!search?.rows.some((row) => row.positions.length)) return;
    const controller = new AbortController();
    const { signal } = controller;
    listRanks(kind, search, active, signal)
      .then((result) => {
        if (!signal.aborted) setState(result);
      })
      .catch(() => {
        if (!signal.aborted) setState({ lists: [], failed: true });
      });
    return () => controller.abort();
  }, [kind, search, active, attempt]);
  return {
    ...state,
    retry: () => {
      setState(undefined);
      setAttempt((n) => n + 1);
    },
  };
}
