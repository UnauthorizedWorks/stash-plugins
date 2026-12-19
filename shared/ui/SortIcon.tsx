import { createElement } from './stash';

export function SortIcon({ descending }: { descending: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden
    >
      <path
        d={
          descending
            ? 'M5 3v18m-3-3 3 3 3-3M12 5h10M12 10h7M12 15h4'
            : 'M5 21V3M2 6l3-3 3 3M12 5h4M12 10h7M12 15h10'
        }
      />
    </svg>
  );
}
