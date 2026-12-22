import { records, rpc } from '../api';
import { rating, tierHigh } from '../board/moves';
import { errorText, label, titleOf, type Kind, type Tier } from '../model';
import { gql } from '@shared/requests';

export function proposals(board: any, eligible: Set<string>, scope: string, review?: Tier[]) {
  const out: any[] = [];
  board.tiers.forEach((tier: Tier, i: number) => {
    if (scope !== 'all' && review && !review.some((t) => t.id === tier.id)) return;
    const ids = board.rows[tier.id],
      high = tierHigh(board.tiers, i);
    ids.forEach((id: string, j: number) => {
      if (scope === 'all' || eligible.has(id))
        out.push({ id, tier: tier.name, value: rating(high, tier.low, j, ids.length) });
    });
  });
  return out;
}

export async function preview(kind: Kind, proposed: any[], signal: AbortSignal) {
  const changes = [];
  let missing = 0;
  for (let i = 0; i < proposed.length; i += 200) {
    const chunk = proposed.slice(i, i + 200);
    const data = await records(
      kind,
      chunk.map((p) => p.id),
      'id rating100 ' + (kind === 'scenes' ? 'title' : 'name'),
      signal,
    );
    const map = new Map(data.map((r) => [r.id, r]));
    for (const entry of chunk) {
      const r = map.get(entry.id);
      if (!r) {
        missing++;
        continue;
      }
      if (r.rating100 !== entry.value) changes.push({ ...entry, old: r.rating100, title: titleOf(r, r.id) });
    }
  }
  return { changes, missing };
}

type RatingChange = { id: string; old: number | null; value: number; title: string };
export const WRITE_BATCH = 20;

async function ratingSnapshot(kind: Kind, entries: RatingChange[]) {
  const rows = await records(
    kind,
    entries.map((entry) => entry.id),
    'id rating100',
  );
  return new Map<string, number | null>(rows.map((row) => [row.id, row.rating100]));
}

async function submitRatings(kind: Kind, entries: RatingChange[]) {
  if (kind === 'scenes') {
    const input = entries.map(({ id, value }) => ({ id, rating100: value }));
    await gql('mutation($input:[SceneUpdateInput!]!){scenesUpdate(input:$input){id}}', { input });
    return;
  }
  // Stash accepts one score per bulk performer or studio update. Group ties and send
  // distinct scores as separate fields in the same mutation.
  const type = label(kind);
  const groups = new Map<number, string[]>();
  for (const { id, value } of entries) {
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value)!.push(id);
  }
  const variables: Record<string, any> = {};
  const declarations: string[] = [],
    fields: string[] = [];
  for (const [rating100, ids] of groups) {
    const key = 'g' + fields.length;
    variables[key] = { ids, rating100 };
    declarations.push('$' + key + ':Bulk' + type + 'UpdateInput!');
    fields.push(key + ':bulk' + type + 'Update(input:$' + key + '){id}');
  }
  await gql('mutation(' + declarations.join(',') + '){' + fields.join(' ') + '}', variables);
}

export async function writeRatings(
  kind: Kind,
  board: any,
  changes: RatingChange[],
  progress?: (counts: Record<string, number>) => void,
  cancel = { current: false },
) {
  const counts = { saved: 0, conflicts: 0, failed: 0, unchanged: 0, stopped: 0 };
  const problems: string[] = [];
  for (let i = 0; i < changes.length; i += WRITE_BATCH) {
    if (cancel.current) break;
    const group = changes.slice(i, i + WRITE_BATCH);
    let before;
    try {
      if ((await rpc({ op: 'revision', kind })).rev !== board.rev) {
        problems.push('The board changed. Reload it before applying more ratings.');
        break;
      }
      if (cancel.current) break;
      before = await ratingSnapshot(kind, group);
    } catch (e) {
      problems.push('Stopped before writing the next batch. ' + errorText(e));
      break;
    }
    if (cancel.current) break;
    const pending: RatingChange[] = [];
    for (const entry of group) {
      const current = before.get(entry.id);
      if (current === entry.value) counts.unchanged++;
      else if (current === undefined || current !== entry.old) {
        counts.conflicts++;
        problems.push(entry.title + (current === undefined ? ' (missing)' : ' (changed)'));
      } else pending.push(entry);
    }
    if (pending.length) {
      // A transport failure can mean that some or all writes committed. Never
      // replay a mutation. Verify every ID from Stash, including on success.
      let error = '';
      try {
        await submitRatings(kind, pending);
      } catch (e) {
        error = errorText(e);
      }
      let after;
      try {
        after = await ratingSnapshot(kind, pending);
      } catch (e) {
        error = errorText(e);
      }
      for (const entry of pending) {
        if (after?.get(entry.id) === entry.value) counts.saved++;
        else {
          counts.failed++;
          problems.push(entry.title + ' (unconfirmed)');
        }
      }
      if (counts.failed) {
        if (error) problems.unshift(error);
        problems.unshift(
          'Stopped because some ratings could not be verified. Reopen the review to check them.',
        );
        break;
      }
    }
    progress?.({ ...counts });
  }
  counts.stopped = changes.length - counts.saved - counts.conflicts - counts.failed - counts.unchanged;
  return { ...counts, problems };
}
