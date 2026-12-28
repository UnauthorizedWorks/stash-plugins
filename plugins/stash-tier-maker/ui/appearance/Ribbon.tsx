import { createElement, useLayoutEffect, useRef, useState } from '@shared/stash';
import { contrast } from '../board/layout';
import type { CardTier } from './settings';

// Only preview records opt into the card hooks inside Tier Maker.
export const previewTier = Symbol('Tier Maker preview');

export function ratingText(banner: HTMLElement | null, rating100?: number) {
  // Stash rounds stars according to its rating settings. Keep its exact
  // displayed score, including localized decimals, without the field label.
  const text = banner?.textContent?.match(/[\p{N}]+(?:[.,٫][\p{N}]+)?/gu)?.at(-1);
  if (text) return text;
  return rating100 > 0 ? String(rating100 / 10) : '';
}

export function Ribbon({ tier, rating100 }: { tier: CardTier; rating100?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [rating, setRating] = useState(() => ratingText(null, rating100));
  useLayoutEffect(() => {
    const card = ref.current?.closest('.card');
    // Studios put the banner in the details, scenes and performers in the thumbnail.
    const banner = card?.querySelector<HTMLElement>('.rating-banner[data-rating100]');
    setRating(ratingText(banner, rating100));
    if (!banner) return;
    banner.setAttribute('data-tm-replaced', '');
    return () => banner.removeAttribute('data-tm-replaced');
  }, [rating100]);

  const { appearance: a } = tier;
  const name = a.tier && (tier.short || tier.name);
  const rank = a.rank && tier.rank ? '#' + tier.rank.toLocaleString() : '';
  const value = a.rating && rating;
  const stats = !!(rank || value);
  const flag = a.style === 'flag';
  const stacked = a.style === 'stacked' && name && stats;
  const right = a.position.endsWith('r'),
    bottom = a.position.startsWith('b');
  const angle = (flag ? a.tilt : a.angle) * (right === bottom ? 1 : -1);
  const size = a.size / 100,
    text = a.text / 100;
  const description = [name && tier.name, rank && 'Overall rank ' + rank, value && 'Rating ' + value]
    .filter(Boolean)
    .join(', ');
  return (
    <span
      ref={ref}
      className="tm-ribbon-layer"
      data-corner={a.position}
      aria-hidden={!description || undefined}
    >
      {description && (
        <span
          className={'tm-ribbon tm-ribbon-' + a.style + (stacked ? ' tm-two-bands' : '')}
          style={
            {
              '--tm-angle': angle + 'deg',
              '--tm-size': size,
              '--tm-text': text,
              '--tm-inset': a.spacing / 100,
              '--tm-color': tier.color,
              '--tm-ink': contrast(tier.color),
              '--tm-label-max': flag ? 40 : a.style === 'split' && stats ? (rank && value ? 18 : 25) : 33,
              opacity: a.opacity / 100,
            } as React.CSSProperties
          }
          role="img"
          aria-label={description}
        >
          {name && (
            <span className="tm-band-name">
              <span>{name}</span>
            </span>
          )}
          {stats && (
            <span className="tm-band-numbers">
              {rank && <span>{rank}</span>}
              {value && (
                <span className="tm-band-score">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 1.4 15.3 8l7.4 1.1-5.3 5.2 1.2 7.3L12 18.2l-6.6 3.4 1.2-7.3-5.3-5.2L8.7 8Z" />
                  </svg>
                  {value}
                </span>
              )}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
