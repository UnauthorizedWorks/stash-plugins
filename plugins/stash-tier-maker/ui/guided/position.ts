import { rating, tierHigh } from '../board/moves';
import { opponent, type Pick, type Search } from './search';

export function gaps(search: Search, tier: number, picks: Pick[]) {
  const size = search.rows[tier].positions.length;
  let first = 0,
    last = size,
    wins = 0,
    losses = 0;
  for (const pick of picks) {
    if (pick.row !== tier || pick.won === null) continue;
    if (pick.won) {
      last = Math.min(last, pick.at);
      wins++;
    } else {
      first = Math.max(first, pick.at + 1);
      losses++;
    }
  }
  const estimate = Math.round(size * (wins + losses ? losses / (wins + losses) : 0.5));
  const conflict = first > last;
  return {
    conflict,
    start: Math.min(first, last),
    end: Math.max(first, last),
    slot: conflict ? estimate : Math.max(first, Math.min(last, estimate)),
  };
}

export function refine(search: Search, tier: number, picks: Pick[]) {
  const range = gaps(search, tier, picks);
  if (range.conflict) return { range };
  const seen = new Set(picks.map((p) => p.id));
  const middle = Math.floor((range.start + range.end) / 2);
  for (let step = 0; step < range.end - range.start; step++) {
    const at = middle + (step % 2 ? -(step + 1) / 2 : step / 2);
    const next = opponent(search, tier, at);
    if (!seen.has(next.id)) return { range, next };
  }
  return { range };
}

export function destination(search: Search, tier: number, slot: number) {
  const { ids, positions } = search.rows[tier];
  // Each visible gap covers all insertion points between the two matches.
  const left = slot === 0 ? 0 : positions[slot - 1] + 1;
  const right = positions[slot] ?? ids.length;
  const index = Math.round((left + right) / 2);
  const count = ids.length + 1;
  const target = search.tiers[tier];
  const value = rating(tierHigh(search.tiers, tier), target.low, index, count);
  return {
    index,
    count,
    value,
    unchanged: tier === search.current && index === search.original,
    move: { item: search.item, tier: target.id, anchor: ids[index] ?? null },
  };
}
export type Destination = ReturnType<typeof destination>;
