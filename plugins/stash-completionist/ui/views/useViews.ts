import { filterEntityKeys, type FilterRule } from '@shared/filters';
import { useLibraryBrowser } from '@shared/browser';
import { useEffect, useMemo, useState } from '@shared/stash';
import { gql } from '@shared/requests';
import { rpc } from '../api';
import type { Collection } from '../useCollection';
import { catalogFilters, catalogRules, catalogSource, filterSignature } from './catalogFilters';
import { feeds, recentTitle } from './navigation';
import { collectionGroups, completedFolder, completionEntries } from './entries';

export type Views = ReturnType<typeof useViews>;

export function useViews(collection: Collection, reviewRevision: number, addTracker: () => void) {
  const {
    state,
    setState,
    trackerId,
    tracker,
    activeView,
    viewId,
    setViewId,
    filters,
    setFilters,
    workingNames,
    setWorkingNames,
    proposedTitle,
    setProposedTitle,
    setCreating,
    setEditor,
    busy,
    setBusy,
    setError,
    dirty,
    selectTracker,
    setLeaveTarget,
    historyInitialized,
    path,
    setPath,
    revision,
    refresh,
    wishlist,
    settings,
    setSettings,
    setSelected,
  } = collection;
  const [naming, setNaming] = useState(null as { mode: 'save' | 'rename'; name: string } | null);
  const [toast, setToast] = useState('');
  const [feedVisit, setFeedVisit] = useState(0);
  const [genders, setGenders] = useState([
    'FEMALE',
    'MALE',
    'TRANSGENDER_MALE',
    'TRANSGENDER_FEMALE',
    'INTERSEX',
    'NON_BINARY',
    'UNKNOWN',
  ]);
  useEffect(() => {
    gql('{__type(name:"GenderEnum"){enumValues{name}}}')
      .then((r: any) => {
        if (r.__type?.enumValues?.length)
          setGenders(
            [...r.__type.enumValues.map((v: any) => v.name), 'UNKNOWN'].filter(
              (v, i, a) => a.indexOf(v) === i,
            ),
          );
      })
      .catch(() => {});
  }, []);
  const facetCache = useMemo(() => new Map<string, Promise<any[]>>(), [revision, reviewRevision]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  const filterNames = useMemo(() => {
    const names = new Map<string, string>(workingNames);
    for (const [source, kind, id, name] of state?.filter_names || [])
      if (source === tracker?.source) names.set(kind + ':' + id, name);
    return names;
  }, [state?.filter_names, tracker?.source, workingNames]);
  const rules = useMemo(() => catalogRules(filters, filterNames), [filters, filterNames]);
  const fieldsFor = (t: any) => state?.sources.find((s: any) => s.id === t?.source)?.fields || [];
  const version = revision + '-' + reviewRevision;
  const filterSource = catalogSource(
    tracker,
    fieldsFor(tracker),
    facetCache,
    genders,
    filters,
    rules,
    version,
  );
  const suggestedName = () => filterSource.suggest(rules);
  function saveFolder() {
    if (activeView) return activeView.folder || '';
    return path.saved === completedFolder ? '' : browser.here('saved');
  }
  async function saveView(
    name = proposedTitle || activeView?.name,
    asNew = false,
    folder = saveFolder(),
    target = trackerId,
    query = filters,
    labels = rules,
    grouping = collection.grouping,
  ) {
    if (!name) return false;
    setBusy(true);
    setError('');
    try {
      const saved = await rpc('save_view', {
        ...(!asNew && activeView ? { id: activeView.id } : {}),
        tracker: target,
        filters: query,
        grouping,
        name,
        ...(asNew ? { folder } : {}),
      });
      // The write has committed. Open immediately and refresh counters separately.
      // A failed follow-up read must never invite a duplicate Create.
      const entry = { id: saved.id, name, folder, tracker: target, filters: query, grouping };
      setState((s: any) => {
        const source = s.trackers.find((t: any) => t.id === target)?.source;
        const names = [...(s.filter_names || [])];
        for (const row of labels)
          if (filterEntityKeys.includes(row.field))
            for (const item of [...row.value, ...(row.exclude || [])])
              names.push([source, row.field, item.id, item.name]);
        return {
          ...s,
          views: [...s.views.filter((v: any) => v.id !== saved.id), entry],
          filter_names: names,
          counts_pending: true,
        };
      });
      if (asNew) selectTracker(target, entry, true, { saved: folder });
      else {
        setViewId(saved.id);
        setProposedTitle('');
      }
      setNaming(null);
      setToast(asNew ? 'View created' : 'View updated');
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function renameView(id: string, name: string) {
    // Only the name is persisted. Keep the current filters and any edits in memory.
    await rpc('rename_view', { id, name });
    if (id === viewId) setProposedTitle('');
    setState((s: any) => ({ ...s, views: s.views.map((v: any) => (v.id === id ? { ...v, name } : v)) }));
  }
  async function rename(name: string) {
    setBusy(true);
    setError('');
    setNaming(null);
    try {
      if (activeView) await renameView(activeView.id, name);
      else {
        await rpc('rename_tracker', { id: trackerId, name });
        await refresh();
        setToast('Renamed tracker!');
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function applyFilters(next: FilterRule[], suggested?: string) {
    setEditor(null);
    const updated = catalogFilters(next, filters, rules);
    if (filterSignature(updated) !== filterSignature(filters)) {
      const names = new Map<string, string>();
      for (const row of next)
        if (filterEntityKeys.includes(row.field))
          for (const item of [...row.value, ...(row.exclude || [])])
            names.set(row.field + ':' + item.id, item.name);
      setWorkingNames(names);
      setProposedTitle(suggested || '');
      setFilters(updated);
      setSelected([]);
    } else if (suggested) setProposedTitle(suggested);
  }
  function addView() {
    if (!state.trackers.length) {
      addTracker();
      return;
    }
    if (dirty) {
      setLeaveTarget({ create: true });
      return;
    }
    beginView();
  }
  function beginView() {
    setError('');
    setCreating(tracker?.id || (state.trackers.length === 1 ? state.trackers[0].id : ''));
  }
  const entries = useMemo(
    () => completionEntries(state, settings ? '' : trackerId, settings ? '' : viewId),
    [state, trackerId, viewId, settings],
  );
  const atHome = !tracker && !wishlist && !collection.recent && !collection.exploring;
  const title = collection.recent
    ? recentTitle
    : collection.exploring
      ? feeds[trackerId]
      : wishlist
        ? 'Wishlisted'
        : proposedTitle || activeView?.name || tracker?.name;
  const defaultKind = useMemo(
    () =>
      state?.trackers.length && state.trackers.every((t: any) => t.kind === 'studio')
        ? 'studio'
        : 'performer',
    [state?.trackers],
  );
  const trackerKind = path.trackerKind || tracker?.kind || defaultKind;
  function deleteEntry(item: { id: string; name: string; group: string }) {
    const view = item.group === 'saved';
    const message = view
      ? 'Delete view “' + item.name + '”?'
      : 'Remove tracker “' + item.name + '” and its views? Cached metadata and review choices are retained.';
    if (busy || !confirm(message)) return;
    return collection.act(async () => {
      await rpc(view ? 'delete_view' : 'remove_tracker', { id: item.id, confirmed: true });
      if (item.id === (view ? viewId : trackerId)) selectTracker('', undefined, true);
    });
  }
  const browser = useLibraryBrowser({
    deleteEntry,
    title: 'Completionist',
    pageTitle: settings ? 'Settings' : title,
    home: atHome && !settings,
    ready: !!state,
    locked: busy,
    completionSort: true,
    entries,
    groups: [
      { ...collectionGroups[0], createView: state?.trackers.length ? addView : undefined },
      ...collectionGroups.slice(1),
    ],
    path: path.tab === 'trackers' ? { ...path, trackerKind } : path,
    switchTab(tab, kind) {
      if (tab === 'explore') {
        if (!collection.exploring) selectTracker('@latest', undefined, false, { tab });
        else if (settings) setSettings('');
      } else if (collection.exploring) selectTracker('', undefined, false, { tab });
      else setPath({ ...path, tab, trackerKind: kind || trackerKind });
    },

    navigate(next, replace) {
      if (replace) historyInitialized.current = false;
      if (atHome && !replace) setSettings('');
      if (atHome || replace) setPath(next);
      else selectTracker('', undefined, false, next);
    },
    open(item, via) {
      if (settings && item.id === (viewId || trackerId) && !via) return setSettings('');
      if (item.group === 'explore') {
        if (item.id === trackerId) return setFeedVisit((n) => n + 1);
        return selectTracker(item.id, undefined, false, { tab: 'explore' });
      }
      if (item.id === '@wishlist' || item.id === '@recent')
        return selectTracker(item.id, undefined, false, {});
      const view = item.group === 'saved' && state.views.find((v: any) => v.id === item.id);
      if (view && view.id === viewId) {
        setSettings('');
        return setPath({ saved: via || view.folder || '' });
      }
      if (view) selectTracker(view.tracker, view, false, { saved: via || view.folder || '' });
      else selectTracker(item.id);
    },
    async change(action, args) {
      if (action === 'rename' && collectionGroups.some((group) => group.id === args.kind && group.trackers)) {
        await rpc('rename_tracker', { id: args.id, name: args.name });
        await refresh();
        return;
      }
      if (action === 'rename' && !entries.find((x) => x.id === args.id)?.directory)
        return renameView(args.id, args.name);
      const op = (
        {
          move: 'move_items',
          create: 'create_folder',
          rename: 'rename_folder',
          remove: 'delete_folder',
        } as any
      )[action];
      const data = await rpc(op, args);
      setState((s: any) => ({
        ...s,
        folders: data.folders,
        views: s.views.map((v: any) => ({ ...v, folder: data.locations[v.id] || null })),
      }));
    },
  });

  return {
    title,
    browser,
    atHome,
    feedVisit,
    filterSource,
    rules,
    applyFilters,
    fieldsFor,
    facetCache,
    genders,
    version,
    suggestedName,
    saveFolder,
    saveView,
    rename,
    naming,
    setNaming,
    toast,
    addView,
    beginView,
  };
}
