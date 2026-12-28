import { usePluginTitle } from '../hooks';
import { createElement, pluginId, useEffect, useMemo, useRef, useState } from '../stash';
import { LibraryButton } from './controls';
import {
  canFile,
  libraryIndex,
  libraryQuery,
  moveRoots,
  selectLibraryRange,
  type LibraryConfig,
  type LibraryEntry,
  type LibraryGroup,
  type LibraryPath,
} from './model';
import { browserPrefix, foldedFolders, sidebarCollapsed, useBrowserSetting } from './settings';

export function useLibraryBrowser(config: LibraryConfig) {
  const [sidebar, setSidebar] = useBrowserSetting('sidebar', 'tree', ['tree', 'covers']);
  const [home, setHome] = useBrowserSetting('home', 'covers', ['tree', 'covers']);
  const [width, setWidth] = useBrowserSetting('width', '268');
  const [order, setOrder] = useBrowserSetting(
    'sort',
    'asc',
    config.completionSort ? ['asc', 'desc', 'completion-desc', 'completion-asc'] : ['asc', 'desc'],
  );
  const [collapsed, setCollapsed] = useBrowserSetting('collapsed', String(sidebarCollapsed()), [
    'true',
    'false',
  ]);
  const [folded, setFolded] = useState(foldedFolders);
  const [selected, select] = useState([] as string[]);
  const [dialog, show] = useState(null as any);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState('');
  const drag = useRef(null),
    anchor = useRef(''),
    hover = useRef(null),
    scroll = useRef(null);
  const index = useMemo(() => {
    const reverse = order === 'desc' || order === 'completion-desc';
    const byCompletion = order === 'completion-desc' || order === 'completion-asc';
    return libraryIndex(config.entries, reverse, byCompletion);
  }, [config.entries, order]);
  // Row markup can stay mounted while a scene filter or board changes. Route
  // events through the latest adapter so unsaved edits still guard navigation.
  const adapter = useRef(config);
  useEffect(
    function updateLibraryAdapter() {
      adapter.current = config;
    },
    [config],
  );
  const locked = working || config.locked || !config.ready;
  const path = config.path;
  const here = (group: string) =>
    index.byId.get(path[group])?.group === group && index.byId.get(path[group])?.directory ? path[group] : '';
  const page = config.home
    ? path.tab === 'trackers'
      ? 'Trackers'
      : config.groups
          .map((g) => index.byId.get(here(g.id))?.name)
          .filter(Boolean)
          .join(', ')
    : config.pageTitle;
  usePluginTitle(config.title, page);
  function fold(ids: string[], close: boolean) {
    setFolded((prev: Set<string>) => {
      const next = new Set(prev);
      for (const id of ids) {
        const special = index.byId.get(id)?.special;
        const key = special ? 'open:' + id : id;
        if (special ? !close : close) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }
  useEffect(() => {
    try {
      localStorage.setItem(browserPrefix + 'folded', JSON.stringify([...folded]));
    } catch {}
  }, [folded]);
  function clearSelection() {
    select((ids: string[]) => (ids.length ? [] : ids));
    anchor.current = '';
  }
  function stopHover() {
    if (hover.current) {
      clearTimeout(hover.current.timer);
      hover.current.node.classList.remove('lb-target');
      hover.current = null;
    }
  }
  function stopScroll() {
    if (scroll.current) cancelAnimationFrame(scroll.current.frame);
    scroll.current = null;
  }
  function finishDrag() {
    stopScroll();
    stopHover();
    drag.current = null;
  }
  useEffect(() => {
    // Spring-loading a folder can unmount the original drag handle.
    if (typeof document === 'undefined' || !document.addEventListener) return;
    document.addEventListener('drop', finishDrag);
    document.addEventListener('dragend', finishDrag);
    return () => {
      document.removeEventListener('drop', finishDrag);
      document.removeEventListener('dragend', finishDrag);
      finishDrag();
    };
  }, []);
  useEffect(() => {
    clearSelection();
    setFailure('');
  }, [libraryQuery(path), config.home, order]);
  function createView(group: string) {
    adapter.current.groups.find((g: LibraryGroup) => g.id === group)?.createView?.();
  }
  function navigate(next: LibraryPath, replace = false) {
    clearSelection();
    adapter.current.navigate(next, replace);
  }
  function visit(group: string, id: string) {
    const next = config.groups.find((g) => g.id === group)?.trackers ? { ...path } : { ...path, [group]: id };
    if (group === 'saved') delete next.tab;
    fold(
      index.trail(id).map((x: LibraryEntry) => x.id),
      false,
    );
    navigate(next);
    if (window.innerWidth <= 720) setCollapsed('true');
  }
  function choose(e: any, x: LibraryEntry, rows: LibraryEntry[], canMove: boolean, via?: string) {
    if (canMove && (e?.metaKey || e?.ctrlKey || e?.shiftKey)) {
      e.preventDefault();
      const previous = selected.filter((id: string) => index.byId.get(id)?.group === x.group);
      select(
        selectLibraryRange(
          rows.map((y) => y.id),
          previous,
          anchor.current,
          x.id,
          e.shiftKey,
          e.ctrlKey || e.metaKey,
        ),
      );
      if (!e.shiftKey || !anchor.current) anchor.current = x.id;
      return;
    }
    clearSelection();
    if (x.directory) visit(x.group, x.id);
    else open(x, via);
  }
  function open(x: LibraryEntry, via?: string) {
    if (window.innerWidth <= 720) setCollapsed('true');
    // A standalone section may have its own navigation below the active entry.
    const standalone = adapter.current.groups.some((g) => g.id === x.group && g.standaloneTab);
    if (!x.active || x.special?.reopen || standalone || via || index.byId.get(here(x.group))?.special)
      adapter.current.open(x, via);
  }
  function promptFor(action: string, group: string, item?: LibraryEntry, parent = '') {
    setFailure('');
    show({ action, group, item, parent, ids: item ? [item.id] : selected });
  }
  async function mutate(action: string, group: string, args: any) {
    if (locked || index.byId.get(args.folder)?.special || index.byId.get(args.id)?.special) return;
    setWorking(true);
    setFailure('');
    try {
      await adapter.current.change(action, { ...args, kind: group });
      if (action === 'move' || action === 'create')
        fold(
          index.trail(args.folder).map((x: LibraryEntry) => x.id),
          false,
        );
      if (action === 'remove' && here(group) === args.id) {
        navigate({ ...path, [group]: index.byId.get(args.id)?.parent || '' }, true);
      }
      clearSelection();
      show(null);
    } catch (e: any) {
      setFailure(e.message || 'Could not save your changes.');
    } finally {
      setWorking(false);
    }
  }
  function move(items: LibraryEntry[], group: string, target: string) {
    if (!canFile(index, items, group, target)) return;
    return mutate('move', group, {
      folder: target,
      folders: items.filter((x) => x.directory).map((x) => x.id),
      views: items.filter((x) => !x.directory).map((x) => x.id),
    });
  }
  function startDrag(e: any, x: LibraryEntry) {
    if (locked || x.special) {
      e.preventDefault();
      return;
    }
    const ids = selected.includes(x.id) ? selected : [x.id];
    const items = moveRoots(index, ids);
    if (!items.length) return;
    // Do not insert the selection bar on dragstart. It would move every
    // target down under the pointer in both panes.
    drag.current = items;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-' + pluginId + '-library', x.id);
  }
  function autoScroll(e: any) {
    if (!drag.current) return;
    const node = e.currentTarget;
    const bounds = node.getBoundingClientRect();
    const speed = e.clientY < bounds.top + 36 ? -9 : e.clientY > bounds.bottom - 36 ? 9 : 0;
    if (!speed) {
      stopScroll();
      return;
    }
    if (scroll.current?.node === node && scroll.current.speed === speed) return;
    stopScroll();
    const tick = () => {
      if (!scroll.current || !drag.current) return;
      node.scrollTop += speed;
      scroll.current.frame = requestAnimationFrame(tick);
    };
    scroll.current = { node, speed, frame: requestAnimationFrame(tick) };
  }
  function drop(group: string, target = '', expand?: () => void) {
    if (index.byId.get(target)?.special) return {};
    const over = (e: any) => {
      if (locked || !drag.current || !canFile(index, drag.current, group, target)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (hover.current?.node === e.currentTarget) return;
      stopHover();
      const node = e.currentTarget;
      node.classList.add('lb-target');
      hover.current = { node, timer: expand ? setTimeout(expand, 560) : null };
    };
    return {
      onDragEnter: over,
      onDragOver: over,
      onDragLeave: (e: any) => {
        if (hover.current?.node === e.currentTarget && !e.currentTarget.contains(e.relatedTarget))
          stopHover();
      },
      onDrop: (e: any) => {
        if (!drag.current || locked) return;
        e.preventDefault();
        const items = drag.current;
        finishDrag();
        move(items, group, target);
      },
    };
  }
  const expand = collapsed === 'true' && (
    <LibraryButton
      title="Show sidebar"
      glyph="panel"
      aria-expanded={false}
      onClick={() => setCollapsed('false')}
    />
  );
  return {
    config,
    index,
    locked,
    here,
    sidebar,
    setSidebar,
    home,
    setHome,
    width,
    setWidth,
    order,
    setOrder,
    hidden: collapsed === 'true',
    setCollapsed,
    folded,
    fold,
    selected,
    clearSelection,
    visit,
    choose,
    navigate,
    open,
    createView,
    promptFor,
    dialog,
    show,
    working,
    failure,
    setFailure,
    move,
    mutate,
    startDrag,
    finishDrag,
    autoScroll,
    stopScroll,
    drop,
    expand,
  };
}

export type LibraryBrowser = ReturnType<typeof useLibraryBrowser>;
