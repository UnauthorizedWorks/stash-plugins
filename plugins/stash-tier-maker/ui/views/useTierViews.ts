import { filterIdentity, ruleSummary, type FilterRule, useViewGuard } from '@shared/filters';
import { libraryQuery, readLibraryPath, type LibraryPath, useLibraryBrowser } from '@shared/browser';
import { PATH, useEffect, useMemo, useState } from '@shared/stash';
import { rpc } from '../api';
import { label, type Kind } from '../model';
import { orderedRequest, type SessionOptions, type useBoardSession } from '../board/useBoardSession';
import { boardFields, boardFilters, boardRules } from './boardFilters';
import { boardSource } from './boardSource';
import { describe, tierEntries } from './entries';
import { filterKey } from './filterKey';
import { viewPath } from './navigation';
import { useNativeLabels } from './useNativeLabels';
import { useUnloadWarning } from '@shared/hooks';

export function useTierViews(
  { selection, history, library, setLibrary, home }: SessionOptions,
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
  const dirty =
    !!editing && !saved && filterIdentity(rules) !== filterIdentity(boardRules(kind, editing.filters));
  const [leaving, setLeaving] = useState(null);
  const proceed = useViewGuard(history, dirty, (resume) => setLeaving(() => resume));
  useUnloadWarning(saving || dirty);
  async function manage(op: string, args: any, stay = false, fresh = false) {
    if (locked) return;
    if (
      op === 'deleteView' &&
      !confirm('Delete this tier list and its candidate progress? All placements will remain.')
    )
      return;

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
        const libraryPath = { ...path, [targetKind]: args.folder || '' };
        proceed(() =>
          history[!fresh && view === 'draft' ? 'replace' : 'push'](viewPath(targetKind, data.id), {
            libraryPath,
          }),
        );
      }
      if (op === 'deleteView') proceed(() => history.replace(viewPath(kind)));
      return true;
    } catch (e) {
      if (op !== 'saveView') close();
      report(e);
    } finally {
      setBusy(false);
    }
  }
  const path: LibraryPath = home
    ? readLibraryPath(history.location.search)
    : history.location.state?.libraryPath || (editing?.folder ? { [kind]: editing.folder } : {});
  const entries = useMemo(
    () => tierEntries(library, kind, editing?.id || view),
    [library, kind, view, editing?.id],
  );
  const newKind = dialog === 'new-performers' ? 'performers' : dialog === 'new-scenes' ? 'scenes' : kind;
  const creating = dialog.startsWith('new');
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
    if (dirty)
      setLeaving(
        () => () =>
          proceed(() => history.replace(viewPath(kind, editing.id), { libraryPath: path, newList: group })),
      );
    else start();
  }
  useEffect(() => {
    const group = history.location.state?.newList;
    if (group === 'scenes' || group === 'performers') {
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
    groups: (['scenes', 'performers'] as Kind[]).map((k) => ({
      id: k,
      label: label(k) + 's',
      glyph: k === 'scenes' ? 'scene' : 'performer',
      fixed: { id: 'all', group: k, name: 'All ' + k, active: kind === k && view === 'all' },
      createView: () => createView(k),
    })),
    navigate(next, replace) {
      if (replace && !home) {
        history.replace({ ...history.location, state: { ...history.location.state, libraryPath: next } });
        return;
      }
      const query = libraryQuery(next);
      const target = PATH + (query ? '?' + query : '');
      if (target !== history.location.pathname + history.location.search)
        history[replace ? 'replace' : 'push'](target);
    },
    open(x) {
      const libraryPath = x.id === 'all' ? path : { ...path, [x.group]: x.parent || '' };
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
          ...(suggested && !same && { proposedTitle: suggested }),
          ...(view !== 'draft' && !same && { orderFrom: view }),
        }),
      );
  }
  const update = async (stay = false) =>
    !!(await manage(
      'saveView',
      {
        id: editing.id,
        name: proposedTitle || editing.name,
        folder: editing.folder || '',
        filters: activeFilters,
      },
      stay,
    ));
  const saveAs = () => {
    setError('');
    setDialog('save');
  };
  const items = editing
    ? [
        { label: 'Save as…', run: saveAs, disabled: locked },
        ...(dirty
          ? [
              {
                label: 'Revert changes',
                run: () => proceed(() => history.replace(viewPath(kind, editing.id), { libraryPath: path })),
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
    saveAs,
    leaving,
    cancelLeave: () => setLeaving(null),
  };
}
