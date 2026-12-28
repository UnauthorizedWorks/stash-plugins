import { records, rpc } from '../api';
import { defaults, type CardTier, type Layout } from '../appearance/settings';
import type { Kind } from '../model';

type Card = { id: string; show: (tier?: CardTier) => void };
type Batch = {
  tiers: (CardTier & { ids: string[] })[];
  appearance?: Partial<Layout>;
  ranks?: Record<string, number>;
  prefix?: string[];
};

// Remote Stash installations cannot always verify IDs in the local database.
// Check the shared prefix once, excluding deleted entries as on detail pages.
async function rankPrefix(kind: Kind, ids: string[], signal: AbortSignal) {
  const ranks = new Map<string, number>();
  for (let start = 0; start < ids.length; start += 500) {
    signal.throwIfAborted();
    const chunk = ids.slice(start, start + 500);
    const live = new Set((await records(kind, chunk, 'id', signal)).map((item) => item.id));
    for (const id of chunk) if (live.has(id)) ranks.set(id, ranks.size + 1);
  }
  return ranks;
}

// Coalesce cards from the same render. Keep subscriptions only while the
// cards are mounted, with no board snapshot or cross-page cache.
export function cardTiers(kind: Kind) {
  const active = new Set<Card>();
  const pending = new Set<Card>();
  let request: AbortController | undefined;

  async function flush() {
    if (request || !pending.size) return;
    const batch = new Map<string, Card[]>();
    for (const card of pending) {
      if (!batch.has(card.id)) batch.set(card.id, []);
      batch.get(card.id).push(card);
      pending.delete(card);
      if (batch.size === 500) break;
    }

    const controller = new AbortController();
    request = controller;
    try {
      const { tiers, appearance, ranks, prefix }: Batch = await rpc(
        { op: 'cardTiers', kind, ids: [...batch.keys()], appearance: true },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const labels = new Map<string, CardTier>();
      const settings = appearance && { ...defaults, ...appearance };
      for (const { ids, ...tier } of tiers)
        for (const id of ids) labels.set(id, { ...tier, appearance: settings, rank: ranks?.[id] });
      function publish() {
        for (const [id, cards] of batch)
          for (const card of cards) if (active.has(card)) card.show(labels.get(id));
      }
      publish();
      if (prefix && settings?.rank) {
        try {
          const positions = await rankPrefix(kind, prefix, controller.signal);
          if (controller.signal.aborted) return;
          for (const [id, tier] of labels) labels.set(id, { ...tier, rank: positions.get(id) });
          publish();
        } catch {
          // A failed rank lookup leaves the confirmed tier and rating in place.
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        for (const cards of batch.values()) for (const card of cards) if (active.has(card)) card.show();
        console.warn('[Tier Maker] Card tiers unavailable', error);
      }
    } finally {
      if (request === controller) {
        request = undefined;
        if (pending.size) void flush();
      }
    }
  }

  function refresh() {
    if (document.hidden) return;
    request?.abort();
    request = undefined;
    for (const card of active) pending.add(card);
    void flush();
  }

  return (card: Card) => {
    if (!active.size) {
      document.addEventListener('visibilitychange', refresh);
      document.addEventListener('tm-appearance-saved', refresh);
    }
    active.add(card);
    pending.add(card);
    if (pending.size === 1) queueMicrotask(flush);
    return () => {
      active.delete(card);
      pending.delete(card);
      if (!active.size) {
        document.removeEventListener('visibilitychange', refresh);
        document.removeEventListener('tm-appearance-saved', refresh);
        request?.abort();
        request = undefined;
      }
    };
  };
}
