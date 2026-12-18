type Selection = { kind: Kind; view: string; filters: any; edited?: string };
const savedId = /^[a-f0-9]{32}$/;

function viewPath(kind: Kind, view = 'all', filters: any = {}, edited?: string) {
  const root = PATH + '/' + kind;
  if (view === 'all') return root;
  if (view !== 'draft') return root + '/' + view;
  // Keep the search out of server requests and make each history entry self-contained.
  const params = new URLSearchParams({ filters: filterKey(filters) });
  if (edited) params.set('edit', edited);
  return root + '/draft#' + params;
}

function validFilters(f: any,kind:Kind) {
  const object = (v: any) => v && typeof v === 'object' && !Array.isArray(v);
  return object(f) && (f.q === undefined || typeof f.q === 'string') &&
    (!f.base || object(f.base)) &&
    ['rating', 'played', 'o'].every(k => ['', 'yes', 'no', undefined].includes(f[k])) &&
    ['performer_mode', 'tag_mode'].every(k => ['any', 'all', undefined].includes(f[k])) &&
    (f.genders === undefined || (Array.isArray(f.genders) &&
      f.genders.every((g: any) => typeof g === 'string' && Object.hasOwn(genderLabels, g)))) &&
    ['tags', 'performers', 'studios'].every(k => f[k] === undefined || (Array.isArray(f[k]) &&
      f[k].every((v: any) => object(v) && typeof v.name === 'string' && /^\d+$/.test(v.id)))) && validBoardRules(kind,f);
}

function readView({ pathname, hash }: { pathname: string; hash: string }): Selection | null {
  const [kind, view = 'all', ...rest] = pathname.slice(PATH.length + 1).replace(/\/$/, '').split('/');
  if ((kind !== 'scenes' && kind !== 'performers') || rest.length) return null;
  if (view === 'all' || savedId.test(view)) return { kind, view, filters: {} };
  if (view !== 'draft') return null;
  try {
    const params = new URLSearchParams(hash.slice(1));
    const filters = JSON.parse(params.get('filters') || 'null');
    const edited = params.get('edit') || undefined;
    if (validFilters(filters,kind) && filterKey(filters).length <= 200000 && (!edited || savedId.test(edited)))
      return { kind, view, filters, edited };
  } catch {}
  return null;
}

// Legacy links from native Stash carry their selection in session storage.
function importedPath() {
  try {
    const key = 'stash-tier-maker.selection';
    const last = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (last && ['scenes', 'performers'].includes(last.kind) &&
        (last.view === 'all' || savedId.test(last.view) || (last.view === 'draft' && validFilters(last.filters,last.kind))))
      return viewPath(last.kind, last.view, last.filters, last.edited);
  } catch {}
  return viewPath('scenes');
}
