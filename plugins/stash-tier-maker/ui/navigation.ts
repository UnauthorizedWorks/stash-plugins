type Selection = { kind: Kind; view: string; filters: any; edited?: string };
const savedId = /^[a-f0-9]{32}$/;

function sidebarCollapsed() {
  try {
    const saved = localStorage.getItem('tm-sidebar-collapsed');
    if (saved === 'true' || saved === 'false') return saved === 'true';
  } catch {}
  return window.innerWidth < 900;
}

function foldedFolders(): Set<string> {
  try {
    const ids = JSON.parse(localStorage.getItem('tm-sidebar-folders') || '[]');
    if (Array.isArray(ids)) return new Set(ids.filter(id => typeof id === 'string' && savedId.test(id)));
  } catch {}
  return new Set();
}

// The workspace remounts on every view change. Wait for the links to exist
// before restoring the scroll position, or the browser will clamp it to zero.
function Sidebar({ ready, children }: any) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!ready) return;
    const el = ref.current;
    try { el.scrollTop = Number(sessionStorage.getItem('tm-sidebar-top')) || 0; } catch {}
    const remember = () => {
      try { sessionStorage.setItem('tm-sidebar-top', String(el.scrollTop)); } catch {}
    };
    window.addEventListener('pagehide', remember);
    return () => {
      remember();
      window.removeEventListener('pagehide', remember);
    };
  }, [ready]);
  return h('aside', { ref }, children);
}

function viewPath(kind: Kind, view = 'all', filters: any = {}, edited?: string) {
  const root = PATH + '/' + kind;
  if (view === 'all') return root;
  if (view !== 'draft') return root + '/' + view;
  // Keep the search out of server requests and make each history entry self-contained.
  const params = new URLSearchParams({ filters: filterKey(filters) });
  if (edited) params.set('edit', edited);
  return root + '/draft#' + params;
}

function validFilters(f: any) {
  const object = (v: any) => v && typeof v === 'object' && !Array.isArray(v);
  return object(f) && (f.q === undefined || typeof f.q === 'string') &&
    (!f.base || object(f.base)) &&
    ['rating', 'played', 'o'].every(k => ['', 'yes', 'no', undefined].includes(f[k])) &&
    (f.genders === undefined || (Array.isArray(f.genders) &&
      f.genders.every((g: any) => typeof g === 'string' && Object.hasOwn(genderLabels, g)))) &&
    ['tags', 'performers', 'studios'].every(k => f[k] === undefined || (Array.isArray(f[k]) &&
      f[k].every((v: any) => object(v) && typeof v.name === 'string' && /^\d+$/.test(v.id))));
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
    if (validFilters(filters) && filterKey(filters).length <= 200000 && (!edited || savedId.test(edited)))
      return { kind, view, filters, edited };
  } catch {}
  return null;
}

// Only the bare plugin link resumes the last selection. Explicit links always win.
function landingPath(search: string) {
  try {
    const key = new URLSearchParams(search).has('selection') ? 'stash-tier-maker.selection' : 'tm-active';
    const last = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (last && ['scenes', 'performers'].includes(last.kind) &&
        (last.view === 'all' || savedId.test(last.view) || (last.view === 'draft' && validFilters(last.filters))))
      return viewPath(last.kind, last.view, last.filters, last.edited);
  } catch {}
  return viewPath('scenes');
}
