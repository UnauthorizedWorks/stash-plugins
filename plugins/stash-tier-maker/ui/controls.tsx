import { SortIcon } from '@shared/SortIcon';
import { createElement, api } from '@shared/stash';

export const icon = (name: string, className?: string) => {
  const fa = api.libraries.FontAwesomeSolid?.['fa' + name];
  return fa ? (
    <api.libraries.ReactFontAwesome.FontAwesomeIcon icon={fa} className={className} aria-hidden />
  ) : null;
};
type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  title: string;
  glyph?: string;
  compact?: boolean | 'adaptive';
};

export function ActionButton({
  title,
  onClick,
  glyph,
  className = '',
  disabled = false,
  compact = false,
  ...extra
}: ButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={'tm-btn ' + className + (compact === true ? ' tm-icon' : '')}
      {...extra}
    >
      {glyph && icon(glyph)}
      {compact === 'adaptive' ? <span className="tm-btn-label">{title}</span> : !compact && title}
    </button>
  );
}

export function SortDirection({
  descending,
  reverse,
  disabled,
}: {
  descending: boolean;
  reverse: () => void;
  disabled: boolean;
}) {
  const title = descending ? 'Sort ascending' : 'Sort descending';
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className="tm-btn tm-direction"
      disabled={disabled}
      onClick={reverse}
    >
      <SortIcon descending={descending} />
    </button>
  );
}
