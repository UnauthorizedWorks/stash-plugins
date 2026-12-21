import { useMemo } from './stash';

const transparent = 'rgba(0, 0, 0, 0)';

// Stash 0.32 doesn't export its body or card colors. Some themes also
// restyle .btn-primary without changing Bootstrap's --primary.
function applyTheme(root: HTMLElement) {
  const sample = document.createElement('div');
  sample.hidden = true;
  sample.style.backgroundColor = 'var(--bs-body-bg, transparent)';
  sample.style.color = 'var(--bs-body-color, inherit)';
  const card = document.createElement('div');
  card.className = 'card';
  const button = document.createElement('button');
  button.className = 'btn btn-primary';
  sample.append(card, button);
  document.body.append(sample);

  try {
    const { color, backgroundColor } = getComputedStyle(sample);
    const page = [
      backgroundColor,
      getComputedStyle(document.body).backgroundColor,
      getComputedStyle(document.documentElement).backgroundColor,
    ].find((bg) => bg !== transparent);
    const panel = getComputedStyle(card).backgroundColor;
    const control = getComputedStyle(button);
    const host = getComputedStyle(root);
    const primary = host.getPropertyValue('--primary').trim();
    const secondary = host.getPropertyValue('--secondary').trim();
    const outlined = control.backgroundColor === transparent;
    // Bootstrap 4 leaves its original values in place on selector-only themes.
    const native = !host.getPropertyValue('--bs-primary') && (!primary || primary === '#137cbd');
    const fill = outlined ? control.borderTopColor : control.backgroundColor;
    const ink = control.color;

    const { style } = root;
    style.setProperty('--uw-page', page || '');
    style.setProperty('--uw-ink', color);
    style.setProperty('--uw-card', cardSurface(panel, color));
    style.setProperty('--uw-button', native ? fill : '');
    style.setProperty('--uw-button-text', native && !outlined ? ink : '');
    style.setProperty('--uw-secondary', secondary === '#394b59' ? '' : secondary);
    style.colorScheme = brightness(page) > 145 ? 'light' : 'dark';
    root.toggleAttribute('data-uw-low-contrast', Math.abs(brightness(page) - brightness(color)) < 100);
  } finally {
    sample.remove();
  }
}

function brightness(color: string) {
  const [r, g, b] =
    color
      ?.match(/^rgba?\((\d+), (\d+), (\d+)/)
      ?.slice(1)
      .map(Number) || [];
  return r * 0.299 + g * 0.587 + b * 0.114;
}

// Flatten translucent cards so menus stay opaque. If a light theme only
// changed the body, skip the stock dark card behind its dark text.
function cardSurface(color: string, text: string) {
  const rgba = color.match(/^rgba\((.+), ([\d.]+)\)$/);
  if (rgba) return `color-mix(in srgb, rgb(${rgba[1]}) ${Math.round(Number(rgba[2]) * 100)}%, var(--uw-bg))`;
  return Math.abs(brightness(color) - brightness(text)) < 80 ? '' : color;
}

export function watchTheme(root: HTMLElement) {
  applyTheme(root);
  let frame = 0;
  const refresh = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => applyTheme(root));
  };
  const observer = new MutationObserver(refresh);
  const attributeFilter = ['class', 'style', 'data-theme', 'data-bs-theme'];
  for (const host of [document.documentElement, document.body]) observer.observe(host, { attributeFilter });
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  scheme.addEventListener('change', refresh);
  document.head.addEventListener('load', refresh, true);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    scheme.removeEventListener('change', refresh);
    document.head.removeEventListener('load', refresh, true);
  };
}

// A ranking nav can appear after the initial render or never mount at all.
export function useThemeRef() {
  return useMemo(() => {
    let dispose: () => void;
    return (node: HTMLElement | null) => {
      dispose?.();
      dispose = node && watchTheme(node);
    };
  }, []);
}
