import { createElement, useEffect, useMemo, useState } from '../stash';
import { GroupTabs } from './GroupTabs';
import { requestArt } from './artwork';
import { LibraryButton, libraryIcon } from './controls';
import { listNoun } from './labels';
import { LibraryPicker } from './LibraryPicker';
import { LibrarySection } from './LibrarySection';
import { TrackerTabs } from './TrackerTabs';
import { libraryQuery, type LibraryPath, visibleEntries } from './model';
import { ScrollRegion } from './ScrollRegion';
import { type LibraryBrowser } from './useLibraryBrowser';

function libraryTab(b: LibraryBrowser, tab: string, label: string) {
  const active = (b.config.path.tab || '') === tab;
  return (
    <button
      type="button"
      key={tab}
      aria-pressed={active}
      onClick={() => b.config.switchTab?.(tab)}
      {...(!tab ? b.drop('saved') : {})}
    >
      {label}
    </button>
  );
}

export function LibraryPane({
  browser: b,
  side = false,
  empty,
}: {
  browser: LibraryBrowser;
  side?: boolean;
  empty?: React.ReactNode;
}) {
  const { config: c, index } = b,
    path = c.path;
  const [query, setQuery] = useState('');
  const [peek, setPeek] = useState({} as LibraryPath);
  const [revision, update] = useState(0);
  const search = query.trim().toLocaleLowerCase();
  const mode = side ? b.sidebar : b.home,
    tree = mode === 'tree';
  const tabs = c.groups.some((g) => g.id === 'saved');
  const scope = c.groupTab || path.tab || 'saved';
  const trackers = tabs && scope === 'trackers';
  const groups = c.groups.filter((g) =>
    c.groupTab
      ? g.id === c.groupTab
      : !tabs ||
        (trackers
          ? g.trackers === path.trackerKind
          : g.standaloneTab
            ? g.id === scope
            : !g.trackers && scope === 'saved'),
  );
  const searchNoun = trackers ? groups[0]?.label.toLowerCase() || 'trackers' : listNoun + 's';
  const locationKey = libraryQuery(c.groupTab ? { ...path, tab: c.groupTab } : path);
  const visibleGroupIds = groups.map((g) => g.id).join('-');
  useEffect(() => {
    setQuery('');
    setPeek({});
  }, [locationKey]);
  useEffect(() => {
    // Imported searches may only have IDs. Resolve their names lazily on search.
    if (!search) return;
    const subjects = c.entries.flatMap((x) => x.subjects || []).filter((s) => !s.name);
    return requestArt(subjects, () => update((n: number) => n + 1));
  }, [!!search, c.entries]);
  useEffect(() => {
    const reset = () => setPeek({});
    document.addEventListener('dragend', reset);
    document.addEventListener('drop', reset);
    return () => {
      document.removeEventListener('dragend', reset);
      document.removeEventListener('drop', reset);
    };
  }, []);
  const lists = useMemo(
    () =>
      groups.map((g) => {
        const folder = peek[g.id] ?? b.here(g.id);
        // The sidebar tree is always the full hierarchy, even inside a folder.
        const start = tree && !side && !search && folder ? folder : g.id;
        const rows = visibleEntries(index, start, folder, tree, b.folded, search);
        return { g, folder, rows, order: rows.filter((r) => !r.via && !r.x.special).map((r) => r.x) };
      }),
    [index, visibleGroupIds, tree, locationKey, peek, b.folded, search, revision],
  );

  // Keep the entire section subtree mounted across unrelated board and scene updates.
  const sections = useMemo(() => {
    if (!c.ready) return null;
    const selected = new Set(b.selected);
    return lists.map((list) => (
      <LibrarySection
        key={list.g.id}
        browser={b}
        list={list}
        side={side}
        tree={tree}
        search={search}
        selected={selected}
        peek={peek}
        setPeek={setPeek}
        setQuery={setQuery}
      />
    ));
  }, [c.ready, c.home, lists, b.selected, b.locked]);
  const navigation = c.groupTab ? (
    <GroupTabs browser={b} side={side} />
  ) : (
    tabs && (
      <div className="lb-navigation">
        <div className="lb-tabs">
          {libraryTab(b, '', 'Views')}
          {libraryTab(b, 'trackers', 'Trackers')}
          {c.groups.filter((g) => g.standaloneTab).map((g) => libraryTab(b, g.id, g.label))}
        </div>
      </div>
    )
  );
  const header = (
    <div className="lb-bar">
      {!side && b.expand}
      <LibraryPicker
        kind="layout"
        side={side}
        mode={mode}
        change={(v: string) => {
          b.clearSelection();
          (side ? b.setSidebar : b.setHome)(v);
        }}
      />
      <button
        type="button"
        className="lb-home"
        title="Library home"
        aria-label={c.title + ' home'}
        onClick={() => {
          setQuery('');
          b.navigate({});
          if (side && window.innerWidth <= 720) b.setCollapsed('true');
        }}
      >
        {!side && libraryIcon('home')}
        {side ? c.title : 'Library'}
      </button>
      {side && (
        <LibraryButton
          title="Hide sidebar"
          glyph="panel"
          aria-expanded
          onClick={() => b.setCollapsed('true')}
        />
      )}
      {!side && navigation}
    </div>
  );
  const filters = (
    <div className="lb-filter">
      <label>
        {libraryIcon('search', 15)}
        <input
          type="search"
          placeholder={tabs && side && Number(b.width) < 260 ? 'Search' : 'Search ' + searchNoun}
          aria-label={'Search ' + (side ? 'sidebar' : 'library')}
          value={query}
          onChange={(e) => {
            b.clearSelection();
            setQuery(e.target.value);
          }}
        />
      </label>
      {c.completionSort ? (
        <LibraryPicker kind="sort" side={side} mode={b.order} change={b.setOrder} />
      ) : (
        <LibraryButton
          title={b.order === 'desc' ? 'Sort A–Z' : 'Sort Z–A'}
          glyph={b.order}
          onClick={() => b.setOrder(b.order === 'desc' ? 'asc' : 'desc')}
        />
      )}
    </div>
  );
  const first = index.byId.get(b.selected[0]);
  return (
    <div
      className={'lb-pane ' + (side ? 'lb-narrow' : 'lb-wide') + ' lb-' + mode + '-mode'}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          b.clearSelection();
          setQuery('');
        }
      }}
    >
      <div className="lb-toolbar">
        {header}
        {side && navigation}
        {!groups.some((g) => g.standaloneTab) && filters}
        {trackers && <TrackerTabs browser={b} side={side} />}
      </div>
      {first && (
        <div className="lb-selection">
          {b.selected.length + ' selected'}
          <button
            type="button"
            className="lb-btn"
            disabled={b.locked}
            onClick={() => b.promptFor('move', first.group)}
          >
            Move…
          </button>
          <LibraryButton title="Clear selection" glyph="close" onClick={b.clearSelection} />
        </div>
      )}
      <ScrollRegion
        ready={c.ready}
        scope={
          (side ? 'sidebar.' : 'home.') +
          (trackers ? path.trackerKind : scope) +
          '.' +
          mode +
          (side && tree ? '' : '.' + locationKey)
        }
        className="lb-content"
        onDragOver={b.autoScroll}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) b.stopScroll();
        }}
      >
        {!c.ready ? (
          <div className="lb-empty" role="status">
            Loading library…
          </div>
        ) : (
          empty || sections
        )}
      </ScrollRegion>
    </div>
  );
}
