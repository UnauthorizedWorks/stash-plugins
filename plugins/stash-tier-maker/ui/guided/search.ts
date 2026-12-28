import type { Rows, Tier } from '../model';

export type Ranking = { rev: number; tiers: Tier[]; rows: Rows };
export type Opponent = { row: number; at: number; id: string };
export type Pick = Opponent & { won: boolean | null };
export type Suggestion = { tier: number; choices: number[] };
export type Search = ReturnType<typeof startSearch>;

export function startSearch(board: Ranking, item: string, eligible?: Set<string>) {
  let current = -1,
    original = -1;
  const rows = board.tiers.map((tier, i) => {
    const all = board.rows[tier.id];
    const index = all.indexOf(item);
    if (index >= 0) {
      current = i;
      original = index;
    }
    // Keep full positions for saving, even when only a few opponents match.
    const ids = index < 0 ? all : all.filter((id) => id !== item);
    const positions: number[] = [];
    ids.forEach((id, at) => {
      if (!eligible || eligible.has(id)) positions.push(at);
    });
    return { ids, positions };
  });
  return { rows, item, current, original, tiers: board.tiers, rev: board.rev };
}

// List previews index the whole ranking with the subject lifted out. Only
// narrow the opponents. Saving still needs each tier's complete order.
export function searchAmong(search: Search, positions: number[]): Search {
  let offset = 0,
    next = 0;
  const rows = search.rows.map(({ ids }) => {
    const matches: number[] = [];
    while (next < positions.length && positions[next] < offset + ids.length) {
      matches.push(positions[next++] - offset);
    }
    offset += ids.length;
    return { ids, positions: matches };
  });
  return { ...search, rows };
}

export function opponent(search: Search, row: number, at: number): Opponent {
  const { ids, positions } = search.rows[row];
  return { row, at, id: ids[positions[at]] };
}

function recommend(choices: number[], current: number): Suggestion {
  return { choices, tier: choices.includes(current) ? current : choices[Math.floor(choices.length / 2)] };
}

// A vote locates a tier boundary, not a position within a disordered row.
// A win keeps the opponent's tier and those above it in play, a loss does the reverse.
export function narrow(search: Search, picks: Pick[], random = Math.random): Opponent | Suggestion | null {
  const { rows, current } = search;
  const seen = new Set(picks.map((p) => p.id));
  const populated = rows.map((_, i) => i).filter((i) => rows[i].positions.length);
  const votes = picks.filter((p) => p.won !== null);
  const counts = rows.map(() => 0);
  let loss = -1,
    win = rows.length;
  for (const p of votes) {
    counts[p.row]++;
    if (p.won) win = Math.min(win, p.row);
    else loss = Math.max(loss, p.row);
  }
  const lower = loss < 0 ? 0 : loss;
  const upper = win === rows.length ? rows.length - 1 : win;
  const between = populated.filter((i) => i >= Math.min(lower, upper) && i <= Math.max(lower, upper));
  const fresh = between.filter((i) => counts[i] === 0);
  const limit = between.length === 1 && votes.length < 3 ? 3 : 2;

  // Bisect by populated tiers, independent of their sizes. Check a second
  // distinct opponent at each boundary before deciding a close call.
  const order = [
    ...fresh.slice(Math.floor(fresh.length / 2)),
    ...fresh.slice(0, Math.floor(fresh.length / 2)),
  ];
  order.push(
    ...between.filter((i) => counts[i] > 0 && counts[i] < limit).sort((a, b) => counts[a] - counts[b]),
  );
  if (loss !== win || votes.length < 3) {
    for (const row of order) {
      const count = rows[row].positions.length;
      const start = Math.floor(random() * count);
      for (let offset = 0; offset < count; offset++) {
        const candidate = opponent(search, row, (start + offset) % count);
        if (!seen.has(candidate.id)) return candidate;
      }
    }
  }
  if (!votes.length) return null;
  if (loss < 0 || win === rows.length || loss === win) return recommend([loss < 0 ? win : loss], current);
  if (loss < win) {
    const gap = Array.from({ length: win - loss - 1 }, (_, i) => loss + i + 1);
    return recommend(gap.length ? gap : [loss, win], current);
  }

  // Across-tier reversals can happen even when each tier is sensible.
  // Prefer the tiers that contradict the fewest answers, allowing mixed
  // answers within the tier itself.
  const conflicts = between.map((i) => votes.filter((p) => (p.won ? p.row < i : p.row > i)).length);
  const min = Math.min(...conflicts);
  return recommend(
    between.filter((_, i) => conflicts[i] === min),
    current,
  );
}
