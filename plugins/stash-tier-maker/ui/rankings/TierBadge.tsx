import { api, createElement, Fragment, PATH, React, useEffect, useState } from '@shared/stash';
import { contrast } from '../board/layout';
import type { Kind, TierLabel } from '../model';
import { cardTiers } from './cardTiers';
import { Ribbon, previewTier } from '../appearance/Ribbon';
import type { CardTier as Placement } from '../appearance/settings';

// Only comparison copies carry this marker. A detail page can render a
// normal card for the same ID while its comparison is open.
export const blindCard = Symbol('blind comparison');

export function TierBadge({ tier, title }: { tier: TierLabel; title?: string }) {
  return (
    <span
      className="tm-tier-badge"
      title={title ?? 'Tier: ' + tier.name}
      style={{ backgroundColor: tier.color, color: contrast(tier.color) }}
    >
      {tier.name}
    </span>
  );
}

const subscribe = {
  scenes: cardTiers('scenes'),
  performers: cardTiers('performers'),
  studios: cardTiers('studios'),
};

function CardTier({ kind, id, rating100 }: { kind: Kind; id: string; rating100?: number }) {
  const [tier, show] = useState<Placement>();
  useEffect(() => subscribe[kind]({ id, show }), [kind, id]);
  // An older worker can still return the original tier-only payload.
  if (tier?.appearance) return <Ribbon tier={tier} rating100={rating100} />;
  return tier ? <TierBadge tier={tier} /> : null;
}

export function registerCardTiers() {
  function overlay(kind: Kind, record: any, original: React.ReactNode) {
    const id = record?.id;
    const sample = record?.[previewTier];
    // Tier Maker's candidates are unplaced. Avoid a lookup on each draw.
    if (
      record?.[blindCard] ||
      !/^[1-9]\d{0,18}$/.test(id) ||
      (!sample && window.location.pathname.startsWith(PATH))
    )
      return original;
    return (
      <>
        {original}
        {sample ? (
          <Ribbon tier={sample} rating100={record.rating100} />
        ) : (
          <CardTier key={id} kind={kind} id={String(id)} rating100={record.rating100} />
        )}
      </>
    );
  }
  api.patch.after?.('SceneCard.Image', (...args: any[]) => overlay('scenes', args[0]?.scene, args.at(-1)));
  api.patch.after?.('PerformerCard.Overlays', (...args: any[]) =>
    overlay('performers', args[0]?.performer, args.at(-1)),
  );
  // StudioCard returns a GridCard without a separately patchable overlay.
  api.patch.after?.('StudioCard', (...args: any[]) => {
    const card = args.at(-1);
    if (!React.isValidElement<{ overlays?: React.ReactNode }>(card)) return card;
    const overlays = overlay('studios', args[0]?.studio, card.props.overlays);
    return overlays === card.props.overlays ? card : React.cloneElement(card, { overlays });
  });
}
