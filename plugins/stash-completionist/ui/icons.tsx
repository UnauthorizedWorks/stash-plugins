import { api, createElement } from '@shared/stash';

export function SettingsIcon() {
  const { ReactFontAwesome, FontAwesomeSolid } = api.libraries;
  return <ReactFontAwesome.FontAwesomeIcon icon={FontAwesomeSolid.faCog} aria-hidden />;
}

const paths: Record<string, string[]> = {
  top: ['M4 3h16', 'm5 14 7-8 7 8', 'M12 9v13'],
  compass: ['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0', 'm16.5 7.5-3 6-6 3 3-6z'],
  trending: ['M2 18l7-7 4 4 9-10', 'M15 5h7v7'],
  clock: ['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0', 'M12 5v7l5 3'],
  history: ['M3 4v6h6', 'M3 10a9 9 0 1 1 1.8 7.4', 'M12 7v5l3 2'],
  sync: ['M4 4v6h6', 'M20 20v-6h-6', 'M4 10a8 8 0 0 1 14.8-2M20 14a8 8 0 0 1-14.8 2'],
  close: ['M6 6l12 12', 'M18 6 6 18'],
  circle: ['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],
  heart: [
    'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
  ],
  ban: ['M5 5l14 14', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],
  check: ['m5 12 4 4L19 6'],
  info: ['M12 11v6', 'M12 7v1', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],
  collection: ['M4 3h16v18H4Z', 'm8 12 3 3 5-6'],
};

export const icon = (name: string) => (
  <svg
    viewBox="0 0 24 24"
    width={18}
    height={18}
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden
  >
    {(paths[name] || []).map((d: string) => (
      <path key={d} d={d} />
    ))}
  </svg>
);
export const iconButton = (name: string, label: string, click: () => void, active = false) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    aria-pressed={name === 'info' ? undefined : active}
    className={`sc-icon-button ${active ? 'is-active sc-' + name : ''}`}
    onClick={click}
  >
    {icon(name)}
  </button>
);
