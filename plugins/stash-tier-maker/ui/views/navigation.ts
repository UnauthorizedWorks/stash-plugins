import { isKind, type Kind } from '../model';
import { validBoardRules } from './boardFilters';
import { filterKey } from './filterKey';
import { genderLabels } from './genders';
import { PATH } from '@shared/stash';

export type Selection = {
  kind: Kind;
  view: string;
  filters: any;
  edited?: string;
  target?: string;
  tier?: string;
};
const savedId = /^[a-f0-9]{32}$/;

export function viewPath(kind: Kind, view = 'all', filters: any = {}, edited?: string) {
  const root = PATH + '/' + kind;
  if (view === 'all') return root;
  if (view !== 'draft') return root + '/' + view;
  // Keep the search out of server requests and make each history entry self-contained.
  const params = new URLSearchParams({ filters: filterKey(filters) });
  if (edited) params.set('edit', edited);
  return root + '/draft#' + params;
}

export function rankPath(kind: Kind, view: string, item: string) {
  return viewPath(kind, view) + '#item=' + item;
}

function validFilters(f: any, kind: Kind) {
  const object = (v: any) => v && typeof v === 'object' && !Array.isArray(v);
  return (
    object(f) &&
    (f.q === undefined || typeof f.q === 'string') &&
    (!f.base || object(f.base)) &&
    ['rating', 'played', 'o'].every((k) => ['', 'yes', 'no', undefined].includes(f[k])) &&
    ['performer_mode', 'tag_mode'].every((k) => ['any', 'all', undefined].includes(f[k])) &&
    (f.genders === undefined ||
      (Array.isArray(f.genders) &&
        f.genders.every((g: any) => typeof g === 'string' && Object.hasOwn(genderLabels, g)))) &&
    ['tags', 'performers', 'studios'].every(
      (k) =>
        f[k] === undefined ||
        (Array.isArray(f[k]) &&
          f[k].every((v: any) => object(v) && typeof v.name === 'string' && /^\d+$/.test(v.id))),
    ) &&
    validBoardRules(kind, f)
  );
}

export function readView({
  pathname,
  hash,
  search,
}: {
  pathname: string;
  hash: string;
  search?: string;
}): Selection | null {
  const [kind, view = 'all', ...rest] = pathname
    .slice(PATH.length + 1)
    .replace(/\/$/, '')
    .split('/');
  if (!isKind(kind) || rest.length) return null;
  const tier = new URLSearchParams(search).get('tier');
  const focus = tier ? { tier } : {};
  if (view === 'all' || savedId.test(view)) {
    const target = /^#item=([1-9]\d{0,18})$/.exec(hash)?.[1];
    return { kind, view, filters: {}, target, ...focus };
  }
  if (view !== 'draft') return null;
  try {
    const params = new URLSearchParams(hash.slice(1));
    const filters = JSON.parse(params.get('filters') || 'null');
    const edited = params.get('edit') || undefined;
    if (
      validFilters(filters, kind) &&
      filterKey(filters).length <= 200000 &&
      (!edited || savedId.test(edited))
    )
      return { kind, view, filters, edited, ...focus };
  } catch {}
  return null;
}

// Legacy links from native Stash carry their selection in session storage.
export function importedPath() {
  try {
    const key = 'stash-tier-maker.selection';
    const last = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (
      last &&
      isKind(last.kind) &&
      (last.view === 'all' ||
        savedId.test(last.view) ||
        (last.view === 'draft' && validFilters(last.filters, last.kind)))
    )
      return viewPath(last.kind, last.view, last.filters, last.edited);
  } catch {}
  return viewPath('scenes');
}

export type SettingsRoute = { section: 'appearance' | 'tiers'; kind: Kind };

export function settingsPath(section: SettingsRoute['section'], kind: Kind) {
  return PATH + '/settings?section=' + section + '&kind=' + kind;
}

export function readSettings({
  pathname,
  search,
}: {
  pathname: string;
  search?: string;
}): SettingsRoute | null {
  if (pathname.replace(/\/$/, '') !== PATH + '/settings') return null;
  const params = new URLSearchParams(search);
  const kind = params.get('kind');
  return {
    section: params.get('section') === 'tiers' ? 'tiers' : 'appearance',
    kind: isKind(kind) ? kind : 'scenes',
  };
}
