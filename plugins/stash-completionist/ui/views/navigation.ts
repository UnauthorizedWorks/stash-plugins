import { readLibraryPath } from '@shared/browser';

export function collectionPath(nav: any) {
  const path = readLibraryPath(window.location?.search || '');
  if (nav.tracker === '@wishlist') return {};
  if (nav.view?.folder && !path.saved) path.saved = nav.view.folder;
  if (nav.tracker && !nav.view && nav.tracker !== '@wishlist') path.tab = 'trackers';
  return path;
}

export const pageSizeKey = 'stash-completionist.pageSize';
export const validPageSize = (value: any) =>
  Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 1000 ? Number(value) : null;
export function preferredPageSize() {
  try {
    return validPageSize(window.localStorage?.getItem(pageSizeKey)) || 20;
  } catch {
    return 20;
  }
}

export function restoreNavigation(href: string, state: any, preferred = 20) {
  const params = new URL(href).searchParams;
  const view = state.views.find((v: any) => v.id === params.get('view'));
  const requested = view?.tracker || params.get('tracker');
  const tracker =
    requested === '@wishlist' || state.trackers.some((t: any) => t.id === requested) ? requested : '';
  const raw = Number(params.get('page') || 1);
  return {
    tracker,
    view: tracker ? view : undefined,
    pageSize: validPageSize(params.get('pageSize')) || preferred,
    page: tracker && Number.isSafeInteger(raw) && raw > 0 ? raw : 1,
  };
}
