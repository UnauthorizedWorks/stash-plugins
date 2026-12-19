import { useViewGuard } from '@shared/filters';
import { type LibraryPath } from '@shared/browser';
import { PATH, api, useEffect, useRef, useState } from '@shared/stash';
import { useUnloadWarning } from '@shared/hooks';
import { loadCollection, rpc } from './api';
import { resultsRevision } from './activity/jobs';
import { emptyFilters } from './views/filters';
import { filterSignature } from './views/catalogFilters';
import { collectionPath, pageSizeKey, preferredPageSize, restoreNavigation } from './views/navigation';

export type Collection = ReturnType<typeof useCollection>;

export function useCollection() {
  const [state, setState] = useState(null as any);
  const [trackerId, setTrackerId] = useState(''),
    [viewId, setViewId] = useState('');
  const [filters, setFilters] = useState(emptyFilters()),
    [workingNames, setWorkingNames] = useState(new Map<string, string>());
  const [creating, setCreating] = useState(null as null | string);
  const [proposedTitle, setProposedTitle] = useState('');
  const [pageSize, setPageSize] = useState(preferredPageSize),
    [editor, setEditor] = useState(null as null | string);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('date');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [path, setPath] = useState<LibraryPath>({});
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadingScenes, setLoadingScenes] = useState(false);
  const [leaveTarget, setLeaveTarget] = useState(null as any);
  const revision = resultsRevision(state?.jobs || []);
  const [countAttempt, setCountAttempt] = useState(0),
    [countError, setCountError] = useState('');
  const historyInitialized = useRef(false),
    lastNavigationUrl = useRef('');
  const wishlist = trackerId === '@wishlist';
  const tracker = state?.trackers.find((t: any) => t.id === trackerId);
  const activeView = state?.views.find((v: any) => v.id === viewId);
  const dirty =
    !!activeView &&
    (filterSignature(filters) !== filterSignature(activeView.filters) ||
      (!!proposedTitle && proposedTitle !== activeView.name));
  useUnloadWarning(dirty);
  const refresh = async () => {
    const s = await rpc('dashboard');
    setState(s);
    return s;
  };
  useEffect(
    function loadDashboard() {
      const cancel = loadCollection(
        'dashboard',
        { include_counts: false },
        (s) => {
          const nav = restoreNavigation(
            window.location?.href || 'http://localhost' + PATH,
            s,
            preferredPageSize(),
          );
          setPath(collectionPath(nav));
          setTrackerId(nav.tracker);
          setViewId(nav.view?.id || '');
          setFilters(nav.view?.filters || emptyFilters());
          setPage(nav.page);
          setPageSize(nav.pageSize);
          setLoadingScenes(!!nav.tracker);
          setState(s);
        },
        setError,
      );
      return cancel;
    },
    [loadAttempt],
  );
  useEffect(() => {
    if (!state || !window.location || !window.history) return;
    const url = new URL(window.location.href);
    if (url.pathname !== PATH) return;
    for (const key of ['tracker', 'view', 'page', 'pageSize', 'saved', 'tab']) url.searchParams.delete(key);
    if (path.saved) url.searchParams.set('saved', path.saved);
    if (path.tab === 'trackers' && !trackerId) url.searchParams.set('tab', 'trackers');
    if (trackerId) {
      url.searchParams.set('tracker', trackerId);
      if (viewId) url.searchParams.set('view', viewId);
      url.searchParams.set('page', String(page));
    }
    url.searchParams.set('pageSize', String(pageSize));
    const target = url.pathname + url.search + url.hash;
    if (url.href !== window.location.href) {
      const method = historyInitialized.current ? 'pushState' : 'replaceState';
      window.history[method](window.history.state, '', target);
    }
    historyInitialized.current = true;
    lastNavigationUrl.current = target;
  }, [trackerId, viewId, page, pageSize, state, path]);
  useEffect(() => {
    try {
      window.localStorage?.setItem(pageSizeKey, String(pageSize));
    } catch {}
  }, [pageSize]);
  useEffect(() => {
    if (!state || !window.addEventListener) return;
    const navigate = () => {
      if (window.location.pathname !== PATH) return;
      const nav = restoreNavigation(window.location.href, state, preferredPageSize());
      if (dirty && nav.view?.id !== viewId) {
        window.history.pushState(window.history.state, '', lastNavigationUrl.current);
        setLeaveTarget({
          id: nav.tracker,
          view: nav.view,
          destination: collectionPath(nav),
          page: nav.page,
          pageSize: nav.pageSize,
        });
        return;
      }
      if (nav.tracker !== trackerId || nav.view?.id !== (viewId || undefined)) {
        setFilters(nav.view?.filters || emptyFilters());
        setSelected([]);
        setEditor(null);
        setProposedTitle('');
        setWorkingNames(new Map());
      }
      setPath(collectionPath(nav));
      if (nav.tracker === '@wishlist' && ['popularity', 'trending'].includes(sort)) setSort('date');
      setTrackerId(nav.tracker);
      setViewId(nav.view?.id || '');
      setPage(nav.page);
      setPageSize(nav.pageSize);
      historyInitialized.current = false;
      lastNavigationUrl.current = window.location.pathname + window.location.search + window.location.hash;
    };
    window.addEventListener('popstate', navigate);
    return () => window.removeEventListener('popstate', navigate);
  }, [state, trackerId, viewId, dirty]);
  useEffect(
    function loadCounts() {
      if (!state?.counts_pending) return;
      setCountError('');
      return loadCollection(
        'dashboard',
        {},
        (full) => {
          // Never overwrite a newer dashboard returned after an edit.
          setState((current: any) => (current === state ? full : current));
        },
        setCountError,
      );
    },
    [state, countAttempt],
  );
  async function act(fn: () => Promise<any>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      await refresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function selectTracker(id: string, view?: any, force = false, destination?: LibraryPath) {
    if (dirty && !force) {
      setLeaveTarget({ id, view, destination });
      return;
    }
    if (id === '@wishlist' && ['popularity', 'trending'].includes(sort)) setSort('date');
    setPath(destination ?? { ...path, tab: id && !view && id !== '@wishlist' ? 'trackers' : '' });
    setProposedTitle('');
    setWorkingNames(new Map());
    setCreating(null);
    setTrackerId(id);
    setViewId(view?.id || '');
    setFilters(view?.filters || emptyFilters());
    setPage(1);
    setSelected([]);
    setEditor(null);
  }
  const router = api.libraries?.ReactRouterDOM?.useHistory?.();
  useViewGuard(router, dirty, (resume) => setLeaveTarget({ resume }));
  useEffect(
    () =>
      router?.listen((location: any, action: string) => {
        // The top-level plugin link can be clicked while this route is mounted.
        if (action === 'PUSH' && location.pathname === PATH && !location.search) {
          historyInitialized.current = false;
          selectTracker('', undefined, true, {});
        }
      }),
    [router],
  );
  const startJob = (kind: string) => act(() => rpc('start_job', { kind, tracker: trackerId }));

  function resetPage() {
    setPage(1);
    setSelected([]);
  }

  function revertView() {
    setFilters(activeView.filters);
    setProposedTitle('');
    setWorkingNames(new Map());
    resetPage();
  }

  return {
    state,
    setState,
    revision,
    refresh,
    act,
    startJob,
    busy,
    setBusy,
    error,
    setError,
    countError,
    retryCounts: () => setCountAttempt((n) => n + 1),
    retryLoad: () => {
      setError('');
      setLoadAttempt((n) => n + 1);
    },
    tracker,
    trackerId,
    selectTracker,
    wishlist,
    activeView,
    viewId,
    setViewId,
    historyInitialized,
    path,
    setPath,
    dirty,
    revertView,
    leaveTarget,
    setLeaveTarget,
    filters,
    setFilters,
    workingNames,
    setWorkingNames,
    proposedTitle,
    setProposedTitle,
    editor,
    setEditor,
    creating,
    setCreating,
    sort,
    setSort,
    page,
    setPage,
    pageSize,
    setPageSize,
    resetPage,
    selected,
    setSelected,
    loadingScenes,
    setLoadingScenes,
  };
}
