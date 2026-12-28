import { createElement } from '../stash';

const paths: Record<string, string> = {
  trash: 'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  tag: 'M3 3h8l10 10-8 8L3 11zM8 8h.1',
  calendar: 'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l4 2',
  text: 'M4 5h16M4 12h16M4 19h10',
  star: 'm12 3 3 6 6 1-4.5 4.5 1 6-5.5-3-5.5 3 1-6L3 10l6-1z',
  count: 'M10 3 6 21M18 3l-4 18M4 9h17M3 15h17',
  filter: 'M3 4h18l-7 8v7l-4 2v-9z',
  pen: 'M16 4l4 4M3 21l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16z',
  tree: 'M4 3v15h5M4 7h5M10 4h10v6H10zM10 15h10v6H10z',
  covers: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  check: 'm4 12 5 5L20 6',
  home: 'M3 10 12 3l9 7v11h-6v-8H9v8H3z',
  panel: 'M3 3h18v18H3zM9 3v18',
  close: 'M6 6l12 12M6 18 18 6',
  plus: 'M12 5v14M5 12h14',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  newFolder: 'M3 6V4h7l3 3h8v13H3V6ZM9 13h6m-3-3v6',
  asc: 'M5 3v17m-3-3 3 3 3-3M11 5h10M11 11h7M11 17h4',
  desc: 'M5 3v17m-3-3 3 3 3-3M11 5h4M11 11h7M11 17h10',
  scene: 'M3 3h18v18H3zM7 3v18M17 3v18M3 9h4M3 15h4M17 9h4M17 15h4',
  performer: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0',
  studio: 'M3 6h12v12H3zM15 10l6-3v10l-6-3',
  more: 'M5 12h.2M12 12h.2M19 12h.2',
  move: 'M2 5h7l3 3h9v12H2ZM7 14h9m-3-3 3 3-3 3',
};

export function libraryIcon(key: string, size = 17) {
  if (key === 'folder' || key === 'open')
    return (
      <svg viewBox="0 0 42 35" className="lb-folder" aria-hidden>
        <path
          fill="var(--uw-primary)"
          d="M1 6a4 4 0 014-4h10l6 5h15a4 4 0 014 4v17a4 4 0 01-4 4H5a4 4 0 01-4-4Z"
        />
        <rect x={4} y={9} width={33} height={13} rx={2} fill="var(--uw-text)" />
        <path
          fill="var(--uw-accent)"
          d={
            key === 'open'
              ? 'M1.5 29 6 14q.7-2 3-2h30q3 0 2.5 3l-4 14q-.7 3-4 3H5q-4 0-3.5-3'
              : 'M1 15a4 4 0 014-4h31a4 4 0 014 4v13a4 4 0 01-4 4H5a4 4 0 01-4-4Z'
          }
        />
      </svg>
    );
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={key === 'more' ? 4 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[key]} />
    </svg>
  );
}

export function LibraryButton({
  title,
  onClick,
  glyph,
  ...extra
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { title: string; glyph: string }) {
  return (
    <button type="button" title={title} aria-label={title} className="lb-btn" onClick={onClick} {...extra}>
      {libraryIcon(glyph)}
    </button>
  );
}
