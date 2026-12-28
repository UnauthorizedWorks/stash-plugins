import { useViewGuard } from '@shared/filters';
import { type LibraryPath } from '@shared/browser';
import { useBrowserSetting } from '@shared/browser/settings';
import { PATH, api, useEffect, useRef, useState } from '@shared/stash';
import { useUnloadWarning } from '@shared/hooks';
import { loadCollection, rpc } from './api';
import { resultsRevision } from './activity/jobs';
import { emptyFilters } from './views/filters';
import { filterSignature } from './views/catalogFilters';
import {
  isExplore,
  groupingSignature,
  restoreNavigation,
  type SettingsSection,
  type SceneGrouping,
  writeSceneGrouping,
} from './views/navigation';

export type Collection = ReturnType<typeof useCollection>;

export function useCollection() {
  const [state, setState] = useState(null as any);
  const [trackerId, setTrackerId] = useState(''),
    [viewId, setViewId] = useState('');
  const [filters, setFilters] = useState(emptyFilters()),
    [workingNames, setWorkingNames] = useState(new Map<string, string>());
  const [creating, setCreating] = useState(null as null | string);
  const [proposedTitle, setProposedTitle] = useState('');
  const [editor, setEditor] = useState(null as null | string);
  const [sort, setSort] = useState('date');
  const [grouping, setGrouping] = useState<SceneGrouping>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [path, setPath] = useState<LibraryPath>({});
  const [settings, setSettings] = useState<SettingsSection | ''>('');
  const [counterFormat, setCounterFormat] = useBrowserSetting('counterFormat', 'counts', [
    'counts',
    'percent',
  ]);
  const [trendingGenders, setTrendingGenders] = useBrowserSetting('trendingGenders', '');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadingScenes, setLoadingScenes] = useState(false);
  const [leaveTarget, setLeaveTarget] = useState(null as any);
  const revision = resultsRevision(state?.jobs || []);
  const [countAttempt, setCountAttempt] = useState(0),
    [countError, setCountError] = useState('');
  const historyInitialized = useRef(false),
    lastNavigationUrl = useRef('');
  const recent = trackerId === '@recent';
  const exploring = isExplore(trackerId);
  const wishlist = trackerId === '@wishlist';
  const tracker = state?.trackers.find((t: any) => t.id === trackerId);
  const activeView = state?.views.find((v: any) => v.id === viewId);
  const dirty =
    !!activeView &&
    (filterSignature(filters) !== filterSignature(activeView.filters) ||
      groupingSignature(grouping) !== groupingSignature(activeView.grouping) ||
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
          const nav = restoreNavigation(window.location?.href || 'http://localhost' + PATH, s);
          setSettings(nav.settings);
          setPath(nav.path);
          setTrackerId(nav.tracker);
          setViewId(nav.view?.id || '');
          setFilters(nav.view?.filters || emptyFilters(nav.tracker));
          setGrouping(nav.grouping);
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
    if (settings) url.searchParams.set('settings', settings);
    else url.searchParams.delete('settings');
    for (const key of ['tracker', 'view', 'page', 'pageSize', 'saved', 'tab', 'trackerKind'])
      url.searchParams.delete(key);
    if (path.saved) url.searchParams.set('saved', path.saved);
    const viewingTracker = !!trackerId && !viewId && !trackerId.startsWith('@');
    if (path.tab === 'trackers') {
      if (!viewingTracker) url.searchParams.set('tab', 'trackers');
      if (path.trackerKind) url.searchParams.set('trackerKind', path.trackerKind);
    } else if (viewingTracker) url.searchParams.set('tab', 'views');
    if (trackerId) {
      url.searchParams.set('tracker', trackerId);
      if (viewId) url.searchParams.set('view', viewId);
    }
    writeSceneGrouping(url.searchParams, trackerId ? grouping : null, activeView?.grouping);
    const target = url.pathname + url.search + url.hash;
    if (url.href !== window.location.href) {
      const method = historyInitialized.current ? 'pushState' : 'replaceState';
      const entry = { ...window.history.state };
      if (entry.completionist?.feed !== trackerId) delete entry.completionist;
      window.history[method](entry, '', target);
    }
    historyInitialized.current = true;
    lastNavigationUrl.current = target;
  }, [trackerId, viewId, state, path, grouping, settings]);
  useEffect(() => {
    if (!state || !window.addEventListener) return;
    const navigate = () => {
      if (window.location.pathname !== PATH) return;
      const nav = restoreNavigation(window.location.href, state);
      if (dirty && nav.view?.id !== viewId) {
        window.history.pushState(window.history.state, '', lastNavigationUrl.current);
        setLeaveTarget({
          id: nav.tracker,
          view: nav.view,
          destination: nav.path,
          grouping: nav.grouping,
        });
        return;
      }
      if (nav.tracker !== trackerId || nav.view?.id !== (viewId || undefined)) {
        setFilters(nav.view?.filters || emptyFilters(nav.tracker));
        setSelected([]);
        setEditor(null);
        setProposedTitle('');
        setWorkingNames(new Map());
      }
      setSettings(nav.settings);
      setPath(nav.path);
      if (nav.tracker === '@recent' && trackerId !== nav.tracker) setSort('date');
      if (nav.tracker === '@wishlist' && ['popularity', 'trending'].includes(sort)) setSort('date');
      setTrackerId(nav.tracker);
      setViewId(nav.view?.id || '');
      if (groupingSignature(grouping) !== groupingSignature(nav.grouping)) {
        setGrouping(nav.grouping);
        setSelected([]);
      }
      historyInitialized.current = false;
      lastNavigationUrl.current = window.location.pathname + window.location.search + window.location.hash;
    };
    window.addEventListener('popstate', navigate);
    return () => window.removeEventListener('popstate', navigate);
  }, [state, trackerId, viewId, dirty, grouping, sort]);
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
  function selectTracker(
    id: string,
    view?: any,
    force = false,
    destination?: LibraryPath,
    layout: SceneGrouping = view?.grouping ?? null,
  ) {
    if (dirty && !force) {
      setLeaveTarget({ id, view, destination });
      return;
    }
    if (id === '@recent') setSort('date');
    if (id === '@wishlist' && ['popularity', 'trending'].includes(sort)) setSort('date');
    setSettings('');
    // A newly added tracker may not be in the dashboard until refresh.
    // Let its actual kind select the subtab once the tracker is available.
    setPath(destination ?? { saved: path.saved, tab: id && !view && !id.startsWith('@') ? 'trackers' : '' });
    setProposedTitle('');
    setWorkingNames(new Map());
    setCreating(null);
    setTrackerId(id);
    setViewId(view?.id || '');
    setFilters(view?.filters || emptyFilters(id));
    setGrouping(layout);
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
  useEffect(() => {
    if (!tracker?.complete || !['popularity', 'trending'].includes(sort) || state.quiesced) return;
    const age = Date.now() / 1000 - (tracker.ranking_times?.[sort] || 0);
    if (age > (sort === 'trending' ? 3600 : 86400))
      rpc('start_job', { kind: 'rankings', mode: sort, tracker: trackerId })
        .then(refresh)
        .catch((e) => setError(e.message));
  }, [trackerId, tracker?.complete, sort]);
  useEffect(() => {
    if (
      !state?.trackers.length ||
      !state.refresh_hours ||
      state.refresh_mode === 'background' ||
      state.quiesced
    )
      return;
    let cancelled = false;
    rpc('wake')
      .then(({ mode }) => {
        if (!cancelled) setState((s: any) => ({ ...s, refresh_mode: mode }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [!!state?.trackers.length, state?.refresh_hours]);
  const startJob = (kind: string) => act(() => rpc('start_job', { kind, tracker: trackerId }));

  function changeGrouping(next: SceneGrouping) {
    // Keep the gender selection when editing or clearing a name search.
    if (grouping?.kind === 'coappearance' && next?.kind === 'coappearance') {
      const { genders = grouping.genders, ...rest } = next;
      next = genders?.length ? { ...rest, genders } : rest;
    }
    // Replace the current search as the user types. Layout and drill-down changes
    // get their own history entries.
    if (grouping && grouping.kind === next?.kind && !grouping.only && !next.only)
      historyInitialized.current = false;
    setGrouping(next);
    setSelected([]);
  }

  function revertView() {
    setFilters(activeView.filters);
    setGrouping(activeView.grouping ?? null);
    setProposedTitle('');
    setWorkingNames(new Map());
    setSelected([]);
  }

  return {
    state,
    setState,
    settings,
    setSettings,
    counterFormat,
    setCounterFormat,
    trendingGenders,
    setTrendingGenders,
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
    recent,
    exploring,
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
    grouping,
    changeGrouping,
    selected,
    setSelected,
    loadingScenes,
    setLoadingScenes,
  };
}
