import { rpc } from '../api';
import { rating, tierHigh } from '../board/moves';
import { label } from '../model';
import { writeRatings } from '../ratings/changes';
import { filterKey } from '../views/filterKey';
import type { Placement, Subject } from './ranks';

export type DetailItem = Subject & { rating100: number | null };
export type ComparisonList = { id: string; filters: object };

export async function placeFromDetail(
  { kind, item, rating100 }: DetailItem,
  placement: Placement,
  tier: string | null,
  before?: string | null,
  list?: ComparisonList,
) {
  const operation = before === undefined ? { op: 'setTier' } : { op: 'placeAt', anchor: before };
  const scope = list && { view: list.id, signature: filterKey(list.filters) };
  const { rev, count, index } = await rpc({ ...operation, ...scope, kind, item, tier, rev: placement.rev });
  const next = { ...placement, rev, tier };
  if (!tier || rev === placement.rev) return { next };

  // Only the placed item gets its new score. Rebalancing the other
  // placements remains an explicit action in Review ratings.
  const { tiers } = placement;
  const i = tiers.findIndex((t) => t.id === tier);
  const position = before === undefined ? count - 1 : index;
  if (
    i < 0 ||
    !Number.isInteger(count) ||
    count < 1 ||
    !Number.isInteger(position) ||
    position < 0 ||
    position >= count ||
    rating100 === undefined
  )
    return { next, warning: 'Tier saved. Reload the page to check the Stash rating.' };

  const value = rating(tierHigh(tiers, i), tiers[i].low, position, count);
  const result = await writeRatings(kind, next, [{ id: item, old: rating100, value, title: label(kind) }]);
  if (result.saved || result.unchanged) return { next, value };
  const warning = result.conflicts
    ? 'Tier saved. The Stash rating changed elsewhere. Reload to see the latest rating.'
    : 'Tier saved. Could not confirm the Stash rating. Check it in Review ratings.';
  return { next, warning };
}
