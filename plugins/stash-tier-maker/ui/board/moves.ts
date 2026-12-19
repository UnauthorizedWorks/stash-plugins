import { type Move, type Rows, type Tier } from '../model';

export function rating(high: number, low: number, index: number, count: number) {
  return count === 1
    ? Math.round((high + low) / 2)
    : Math.round((high * (count - 1) - index * (high - low)) / (count - 1));
}

export const tierHigh = (tiers: Tier[], i: number) => (i ? tiers[i - 1].low - 1 : 100);
export function moveRows(source: Rows, m: Move) {
  const rows = { ...source };
  for (const tier in rows) {
    const index = rows[tier].indexOf(m.item);
    if (index < 0) continue;
    rows[tier] = rows[tier].slice();
    rows[tier].splice(index, 1);
    break;
  }
  if (m.tier) {
    const ids = rows[m.tier] === source[m.tier] ? rows[m.tier].slice() : rows[m.tier];
    const i = m.anchor ? ids.indexOf(m.anchor) : -1;
    ids.splice(i < 0 ? ids.length : i + Number(!!m.after), 0, m.item);
    rows[m.tier] = ids;
  }
  return rows;
}
