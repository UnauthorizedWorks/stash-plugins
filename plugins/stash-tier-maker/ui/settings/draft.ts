import { kinds, type Kind, type Tier } from '../model';
import type { Settings } from '../appearance/settings';

type ByType<T> = Record<Kind, T>;
export type BoardSettings = Settings & {
  boards: ByType<Tier[]>;
  revisions: ByType<number>;
  counts: ByType<Record<string, number>>;
};
export type Draft = {
  settings: Settings;
  boards: ByType<Tier[]>;
  destinations: Partial<ByType<Record<string, string>>>;
};

export function draftFrom({ boards, version, defaults, overrides, labels }: BoardSettings): Draft {
  return { settings: { version, defaults, overrides, labels }, boards, destinations: {} };
}

export function removedTiers(saved: BoardSettings, draft: Draft, kind: Kind) {
  const kept = new Set(draft.boards[kind].map((t) => t.id));
  return saved.boards[kind].filter((t) => !kept.has(t.id) && saved.counts[kind][t.id]);
}

export function changes(saved: BoardSettings, draft: Draft) {
  const updated = kinds.filter((k) => JSON.stringify(saved.boards[k]) !== JSON.stringify(draft.boards[k]));
  const invalid = updated.find((kind) => {
    const tiers = draft.boards[kind];
    return (
      tiers.at(-1)?.low !== 1 ||
      tiers.some(
        (t, i) =>
          !t.name.trim() ||
          t.name.trim().length > 120 ||
          !Number.isInteger(t.low) ||
          t.low < 1 ||
          t.low >= (i ? tiers[i - 1].low : 101),
      ) ||
      removedTiers(saved, draft, kind).some(
        (t) => !tiers.some((to) => to.id === draft.destinations[kind]?.[t.id]),
      )
    );
  });
  const dirty =
    updated.length > 0 || JSON.stringify(draft.settings) !== JSON.stringify(draftFrom(saved).settings);
  const payload = {
    ...draft.settings,
    changes: Object.fromEntries(
      updated.map((kind) => [
        kind,
        {
          rev: saved.revisions[kind],
          tiers: draft.boards[kind],
          destinations: draft.destinations[kind] ?? {},
        },
      ]),
    ),
  };
  return { invalid, dirty, updated, payload };
}
