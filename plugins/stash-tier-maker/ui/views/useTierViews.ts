import { filterIdentity, ruleSummary, type FilterRule, useViewGuard } from '@shared/filters';
import { libraryQuery, readLibraryPath, type LibraryPath, useLibraryBrowser } from '@shared/browser';
import { PATH, useEffect, useMemo, useState } from '@shared/stash';
import { rpc } from '../api';
import { isKind, kinds, label, type Kind } from '../model';
import { orderedRequest, type SessionOptions, type useBoardSession } from '../board/useBoardSession';
import { boardFields, boardFilters, boardRules } from './boardFilters';
import { boardSource } from './boardSource';
import { describe, tierEntries } from './entries';
import { filterKey } from './filterKey';
import { type SettingsRoute, viewPath } from './navigation';
import { useNativeLabels } from './useNativeLabels';
import { useUnloadWarning } from '@shared/hooks';

export function useTierViews(
  { selection, history, library, setLibrary, home, settings }: SessionOptions & { settings?: SettingsRoute },
  session: ReturnType<typeof useBoardSession>,
) {
  const { kind, view, filters } = selection;
  const {
    saved,
    editing,
    activeFilters,
    signature,
    dialog,
    setDialog,
    setError,
    report,
    setBusy,
    close,
    locked,
    saving,
  } = session;
  const names = useNativeLabels(activeFilters.base);
  const rules = useMemo(() => boardRules(kind, activeFilters, names), [kind, activeFilters, names]);
  const [proposedTitle, setProposedTitle] = useState(history.location.state?.proposedTitle || '');
  const filtersChanged =
    !!editing && !saved && filterIdentity(rules) !== filterIdentity(boardRules(kind, editing.filters));
  const nameChanged = !!editing && !!proposedTitle && proposedTitle !== editing.name;
  const dirty = filtersChanged || nameChanged;
  const [leaving, setLeaving] = useState(null);
  const proceed = useViewGuard(history, dirty, (resume) => setLeaving(() => resume));
  useUnloadWarning(saving || dirty);
  async function manage(op: string, args: any, stay = false, fresh = false) {
    if (locked) return;
    if (op === 'deleteView') {
      const item = library.views.find((v: any) => v.id === args.id);
      if (
        !item ||
        !confirm('Delete “' + item.name + '” and its candidate progress? All placements will remain.')
      )
        return;
    }

    setError('');
    setBusy(true);
    const source = history.location;
    const targetKind = args.kind || kind;
    try {
      const data = await orderedRequest(() =>
        rpc({
          ...args,
          op,
          kind: targetKind,
          fromView: fresh || home || targetKind !== kind ? undefined : view,
          signature: op === 'saveView' ? filterKey(args.filters) : signature,
        }),
      );
      if (source !== history.location) return;
      setLibrary(data);
      close();
      if (op === 'renameView' || op === 'saveView') resetTitle();
      if (op === 'saveView' && !stay) {
        proceed(() => {
          if (!fresh && view === 'draft') {
            history.replace(viewPath(targetKind, data.id), {
              libraryPath: { ...path, [targetKind]: args.folder || '' },
            });
          } else {
            browser.open({ id: data.id, group: targetKind, name: args.name, parent: args.folder });
          }
        });
      }
      if (op === 'deleteView' && args.id === editing?.id)
        proceed(() => history.replace(viewPath(kind), { libraryPath: path }));
      return true;
    } catch (e) {
      if (op !== 'saveView') close();
      report(e);
    } finally {
      setBusy(false);
    }
  }
  const inLibrary = home && !settings;
  const path: LibraryPath = inLibrary
    ? readLibraryPath(history.location.search, kinds)
    : history.location.state?.libraryPath || (editing?.folder ? { [kind]: editing.folder } : {});
  const [sidebarGroup, setSidebarGroup] = useState(kind);
  const groupTab = inLibrary
    ? isKind(path.tab)
      ? path.tab
      : (kinds.find((k) => path[k]) ?? kind)
    : sidebarGroup;
  const entries = useMemo(
    () => tierEntries(library, kind, editing?.id || view),
    [library, kind, view, editing?.id],
  );
  const newKind = kinds.find((k) => dialog === 'new-' + k) ?? kind;
  const creating = dialog.startsWith('new-');
  const title =
    (editing && proposedTitle) ||
    editing?.name ||
    (filters.base && rules.length ? ruleSummary(boardFields(kind), rules) : describe(kind, filters));
  const [focused, setFocused] = useState('');
  const source = boardSource(kind);
  function resetTitle() {
    setProposedTitle('');
    if (history.location.state?.proposedTitle) {
      const { proposedTitle: _, ...state } = history.location.state;
      history.replace({ ...history.location, state });
    }
  }
  function showFilters(key = '') {
    setError('');
    setFocused(key);
    setDialog('view');
  }
  function createView(group: Kind) {
    const start = () => {
      setError('');
      setFocused('');
      setDialog('new-' + group);
    };
    if (!dirty) return start();
    setLeaving(() => () => {
      if (saved) {
        resetTitle();
        start();
      } else {
        proceed(() => history.replace(viewPath(kind, editing.id), { libraryPath: path, newList: group }));
      }
    });
  }
  useEffect(() => {
    const group = history.location.state?.newList;
    if (isKind(group)) {
      history.replace({ ...history.location, state: { libraryPath: path } });
      setDialog('new-' + group);
    }
  }, []);
  const browser = useLibraryBrowser({
    title: 'Tier Maker',
    pageTitle: title,
    home,
    path,
    entries,
    ready: !!library,
    locked,
    groupTab,
    switchTab(tab) {
      if (!isKind(tab) || tab === groupTab) return;
      if (inLibrary) browser.navigate({ ...path, tab });
      else setSidebarGroup(tab);
    },
    deleteEntry: (item) => manage('deleteView', { kind: item.group, id: item.id }),
    groups: kinds.map((k) => ({
      id: k,
      label: label(k) + 's',
      glyph: label(k).toLowerCase(),
      fixed: { id: 'all', group: k, name: 'All ' + k, active: kind === k && view === 'all' },
      createView: () => createView(k),
    })),
    navigate(next, replace) {
      if (replace && !inLibrary) {
        history.replace({ ...history.location, state: { ...history.location.state, libraryPath: next } });
        return;
      }
      const query = libraryQuery({ ...next, tab: (inLibrary && next.tab) || groupTab });
      const target = PATH + (query ? '?' + query : '');
      if (target !== history.location.pathname + history.location.search)
        history[replace ? 'replace' : 'push'](target);
    },
    open(x) {
      const libraryPath: LibraryPath = { ...path, tab: x.group };
      if (x.id !== 'all') libraryPath[x.group] = x.parent || '';
      history.push(viewPath(x.group as Kind, x.id), { libraryPath });
    },
    async change(action, args) {
      const op =
        action === 'move'
          ? 'moveItems'
          : action === 'remove'
            ? 'deleteFolder'
            : action === 'rename' && !entries.find((x) => x.id === args.id)?.directory
              ? 'renameView'
              : 'saveFolder';
      const lib = await orderedRequest(() => rpc({ ...args, op }));
      setLibrary(lib);
      if (op === 'renameView' && args.id === editing?.id) resetTitle();
    },
  });
  function applyRules(next: FilterRule[], suggested?: string) {
    if (filterIdentity(next) === filterIdentity(rules)) {
      if (suggested) setProposedTitle(suggested);
      close();
      return;
    }
    const f = boardFilters(next);
    if (filterKey(f).length > 200000) {
      setError('This filter is too large. Remove some selections.');
      return;
    }
    const same = editing && filterIdentity(next) === filterIdentity(boardRules(kind, editing.filters));
    const target = same
      ? viewPath(kind, editing.id)
      : !editing && !next.length
        ? viewPath(kind)
        : viewPath(kind, 'draft', f, editing?.id);
    close();
    if (target !== history.location.pathname + history.location.hash)
      proceed(() =>
        history[view === 'draft' ? 'replace' : 'push'](target, {
          libraryPath: path,
          ...(suggested && { proposedTitle: suggested }),
          ...(view !== 'draft' && !same && { orderFrom: view }),
        }),
      );
  }
  async function update(stay = false) {
    if (saved) return !!(await manage('renameView', { id: editing.id, name: proposedTitle }));
    return !!(await manage(
      'saveView',
      {
        id: editing.id,
        name: proposedTitle || editing.name,
        folder: editing.folder || '',
        filters: activeFilters,
      },
      stay,
    ));
  }
  const saveAs = () => {
    setError('');
    setDialog('save');
  };
  function filterAction() {
    if (dirty) {
      const label = filtersChanged ? (nameChanged ? 'Save changes' : 'Save filters') : 'Save name';
      return { label, run: () => update() };
    }
    if (!editing && view === 'draft' && rules.length) return { label: 'Save as tier list…', run: saveAs };
  }
  const items = editing
    ? [
        { label: 'Save as…', run: saveAs, disabled: locked },
        ...(dirty
          ? [
              {
                label: 'Revert changes',
                run: saved
                  ? resetTitle
                  : () => proceed(() => history.replace(viewPath(kind, editing.id), { libraryPath: path })),
                disabled: locked,
              },
            ]
          : []),
        {
          label: 'Move…',
          run: () => browser.promptFor('move', kind, browser.index.byId.get(editing.id)),
          disabled: locked,
        },
        {
          label: 'Delete tier list…',
          run: () => manage('deleteView', { id: editing.id }),
          danger: true,
          disabled: locked,
        },
      ]
    : [];

  return {
    browser,
    groupTab,
    path,
    title,
    source,
    rules,
    applyRules,
    showFilters,
    focused,
    creating,
    newKind,
    createView,
    dirty,
    items,
    manage,
    update,
    filterAction: filterAction(),
    leaving,
    cancelLeave: () => setLeaving(null),
  };
}
