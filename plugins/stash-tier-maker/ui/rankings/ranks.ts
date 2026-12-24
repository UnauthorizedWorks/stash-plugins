import { folderChoices, libraryCollator, type Folder } from '@shared/browser/model';
import { records, rpc } from '../api';
import type { Kind, Tier } from '../model';
import { filterKey } from '../views/filterKey';
import { matching } from '../views/matching';
import { snapshotRank, type Facts } from './snapshot';

type View = { id: string; name: string; filters: object; folder?: string };
export type Placement = { rev: number; tiers: Tier[]; tier: string | null };
export type Context = Placement & {
  preview?: boolean;
  ids: string[];
  views?: View[];
  folders?: Folder[];
  facts?: Facts;
};
export type Subject = { kind: Kind; item: string };
export type Rank = {
  id: string;
  name: string;
  rank: number;
  population: number;
  folder?: string;
  positions?: number[];
};
export type Rankings = { rows: Rank[]; failed: View[]; context: Context; searched: boolean };

// The server verifies ranked IDs in bulk when it can access the local library.
// Otherwise verify the prefix through Stash's API with the same handling as cards.
export async function readRank(subject: Subject, signal: AbortSignal) {
  const context: Context = await rpc(
    { op: 'rankContext', ...subject, includeLists: true, verify: true },
    signal,
  );
  const index = context.ids.indexOf(subject.item);
  if (index < 0 || context.facts) return { overall: index + 1, context };
  let overall = 1;
  const batch = 500;
  for (let start = 0; start < index; start += batch) {
    signal.throwIfAborted();
    const chunk = context.ids.slice(start, Math.min(index, start + batch));
    overall += (await records(subject.kind, chunk, 'id', signal)).length;
  }
  return { overall, context };
}

function project(ids: Set<string>, positions: Map<string, number>, item: string, indexes?: number[]) {
  if (!ids.has(item)) return null;
  const target = positions.get(item);
  let rank = 1,
    population = 0;
  for (const id of ids) {
    const position = positions.get(id);
    if (position === undefined) continue;
    population++;
    if (position < target) rank++;
    if (position !== target) indexes?.push(position);
  }
  indexes?.sort((a, b) => a - b);
  return { rank, population };
}

function add(
  rows: Rank[],
  group: View[],
  result: { rank: number; population: number } | null,
  positions?: number[],
) {
  if (result)
    for (const { id, name } of group) rows.push({ id, name, ...result, ...(positions && { positions }) });
}

// Resolve simple filters together. Only inconclusive groups need a Stash search.
function collect({ kind, item }: Subject, context: Context, previous?: Rankings) {
  const { ids, views, facts } = context;
  const target = ids.indexOf(item);
  const groups = new Map<string, View[]>();
  const work = previous?.failed ?? views;
  for (const view of work) {
    const key = filterKey(view.filters);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(view);
  }
  const rows = previous?.rows.map((row) => ({ ...row })) ?? [];
  const pending: View[][] = [];
  let done = 0;
  for (const group of groups.values()) {
    const indexes: number[] = context.preview ? [] : undefined;
    let result;
    try {
      result = facts && snapshotRank(kind, group[0].filters, facts, target, ids.length, indexes);
    } catch {
      // Let the regular matcher handle a filter the compact reader can't interpret.
    }
    if (result === undefined) pending.push(group);
    else {
      add(rows, group, result, indexes);
      done += group.length;
    }
  }
  return { rows, pending, done, total: work.length };
}

export async function savedRanks(
  subject: Subject,
  context: Context,
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
  previous?: Rankings,
): Promise<Rankings> {
  signal.throwIfAborted();
  const { kind, item } = subject;
  const { rows, pending, total, done } = collect(subject, context, previous);
  const failed: View[] = [];
  if (!pending.length) return sorted(kind, context, rows, failed, !context.facts);
  const positions = new Map(context.ids.map((id, i) => [id, i]));
  const queue = pending.values();
  let checked = done;
  async function worker() {
    for (const group of queue) {
      signal.throwIfAborted();
      try {
        const matches = await matching(kind, group[0].filters, signal);
        signal.throwIfAborted();
        const indexes: number[] = context.preview ? [] : undefined;
        add(rows, group, project(matches.ids, positions, item, indexes), indexes);
      } catch {
        signal.throwIfAborted();
        failed.push(...group);
      }
      checked += group.length;
      progress(checked, total);
    }
  }
  progress(checked, total);
  await Promise.all(Array.from({ length: Math.min(3, pending.length) }, worker));
  return sorted(kind, context, rows, failed, true);
}

function sorted(kind: Kind, context: Context, rows: Rank[], failed: View[], searched: boolean): Rankings {
  const { views, folders } = context;
  // Only disambiguate names that appear together, including the global row.
  const names = new Set(['All ' + kind]),
    duplicates = new Set<string>();
  for (const { name } of rows) {
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  if (duplicates.size) {
    const parents = new Map(views.map(({ id, folder }) => [id, folder]));
    const paths = new Map(folderChoices(folders).map(([id, path]) => [id, path]));
    for (const row of rows)
      if (duplicates.has(row.name)) row.folder = paths.get(parents.get(row.id)) || 'Top level';
  }
  rows.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.population - a.population ||
      libraryCollator.compare(a.name, b.name) ||
      libraryCollator.compare(a.folder || '', b.folder || '') ||
      a.id.localeCompare(b.id),
  );
  return { rows, failed, context, searched };
}
