import { createElement } from '@shared/stash';

export function percentage(value: number, total: number) {
  return total ? (100 * value) / total : 0;
}

export function ratio(value: number, total: number, label = value + '/' + total) {
  return (
    <span className="sc-ratio">
      <span>{label}</span>
      <span aria-hidden>{Math.round(percentage(value, total)) + '%'}</span>
    </span>
  );
}
