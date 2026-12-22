import { api, createElement, Fragment, PATH, React, useEffect, useState } from '@shared/stash';
import { contrast } from '../board/layout';
import type { Kind, TierLabel } from '../model';
import { cardTiers } from './cardTiers';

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

function CardTier({ kind, id }: { kind: Kind; id: string }) {
  const [tier, show] = useState<TierLabel>();
  useEffect(() => subscribe[kind]({ id, show }), [kind, id]);
  return tier ? <TierBadge tier={tier} /> : null;
}

export function registerCardTiers() {
  function overlay(kind: Kind, id: string, original: React.ReactNode) {
    // Tier Maker's candidates are unplaced. Avoid a lookup on each draw.
    if (!/^[1-9]\d{0,18}$/.test(id) || window.location.pathname.startsWith(PATH)) return original;
    return (
      <>
        {original}
        <CardTier key={id} kind={kind} id={String(id)} />
      </>
    );
  }
  api.patch.after?.('SceneCard.Image', (...args: any[]) =>
    overlay('scenes', args[0]?.scene?.id, args.at(-1)),
  );
  api.patch.after?.('PerformerCard.Overlays', (...args: any[]) =>
    overlay('performers', args[0]?.performer?.id, args.at(-1)),
  );
  // StudioCard returns a GridCard without a separately patchable overlay.
  api.patch.after?.('StudioCard', (...args: any[]) => {
    const card = args.at(-1);
    if (!React.isValidElement<{ overlays?: React.ReactNode }>(card)) return card;
    const overlays = overlay('studios', args[0]?.studio?.id, card.props.overlays);
    return overlays === card.props.overlays ? card : React.cloneElement(card, { overlays });
  });
}
