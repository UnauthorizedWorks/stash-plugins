import { createElement } from '../stash';
import { LibraryButton, libraryIcon } from './controls';
import { Breadcrumbs } from './Breadcrumbs';
import { trackerPanelId } from './TrackerTabs';
import { panelId } from './GroupTabs';
import { LibraryArt } from './LibraryArt';
import { listNoun } from './labels';
import { isFolded } from './settings';
import type { LibraryEntry, LibraryGroup, LibraryPath, visibleEntries } from './model';
import type { LibraryBrowser } from './useLibraryBrowser';

type Rows = ReturnType<typeof visibleEntries>;
type SectionProps = {
  browser: LibraryBrowser;
  list: { g: LibraryGroup; folder: string; rows: Rows; order: LibraryEntry[] };
  side: boolean;
  tree: boolean;
  search: string;
  selected: Set<string>;
  peek: LibraryPath;
  setPeek: React.Dispatch<React.SetStateAction<LibraryPath>>;
  setQuery: (value: string) => void;
};

function entryArt(x: LibraryEntry, tree: boolean, open: boolean, glyph: string) {
  if (!x.directory && !x.special) return <LibraryArt subjects={x.subjects} small={tree} glyph={glyph} />;
  const symbol = x.special?.icon || libraryIcon(tree && open ? 'open' : 'folder');
  if (tree) return symbol;
  return (
    <span className="lb-art lb-symbol" data-count="0" aria-hidden>
      {symbol}
    </span>
  );
}

export function LibrarySection({
  browser: b,
  list: { g, folder, rows, order },
  side,
  tree,
  search,
  selected,
  peek,
  setPeek,
  setQuery,
}: SectionProps) {
  const { index, config: c } = b;
  const addFolder = (g: LibraryGroup, parent: string) => (
    <LibraryButton
      title={'New folder in ' + (index.byId.get(parent)?.name || g.label)}
      glyph="newFolder"
      disabled={b.locked}
      onClick={() => b.promptFor('create', g.id, undefined, parent)}
    />
  );
  const current = index.byId.get(folder);
  const writable = !g.trackers && !g.standaloneTab && !current?.special;
  const activeLink = current?.special && rows.find(({ x, via }) => via === folder && x.active)?.x;
  const currentFolder = side && tree && !c.home ? null : b.here(g.id);
  const fixed = g.fixed && (
    <button
      type="button"
      className="lb-all"
      aria-current={g.fixed.active ? 'page' : undefined}
      onClick={() => b.open(g.fixed)}
      {...b.drop(g.id)}
    >
      {side && libraryIcon(g.glyph)}
      {g.fixed.name}
      {!side && libraryIcon('right', 13)}
    </button>
  );
  const row = ({ x, depth, via }: Rows[number]) => {
    const canMove = !g.trackers && !x.special && !via;
    const canEdit = canMove || (g.trackers && c.deleteEntry && !x.special && !via);
    const dir = !!x.directory,
      open = dir && !isFolded(x, b.folded);
    const n = dir ? index.children.get(x.id)?.length || 0 : 0;
    const active = dir ? currentFolder === x.id : x.active && (via ? via === folder : x !== activeLink);
    const currentPath =
      search && !g.trackers ? [g.label, ...index.trail(x.parent).map((p: any) => p.name)].join(' / ') : '';
    const subtitle =
      currentPath || (dir ? (tree ? String(n) : n + (n === 1 ? ' item' : ' items')) : x.detail);
    const edit = (e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>, pointer = false) => {
      if (b.locked) return;
      const anchor = e.currentTarget.closest('.lb-entry').querySelector(pointer ? '.lb-open' : '.lb-more');
      const point =
        pointer && 'clientX' in e && (e.clientX || e.clientY) ? { x: e.clientX, y: e.clientY } : undefined;
      b.setFailure('');
      b.show({ action: 'menu', item: x, group: g.id, anchor, point });
    };
    const over =
      dir && canMove
        ? b.drop(g.id, x.id, () => {
            if (search) return;
            if (tree) b.fold([x.id], false);
            else setPeek((prev: LibraryPath) => ({ ...prev, [g.id]: x.id }));
          })
        : {};
    const selectedHere = canMove && selected.has(x.id);
    return (
      <div
        key={via ? via + ':' + x.id : x.id}
        className={
          'lb-entry' +
          (dir ? ' lb-directory' : '') +
          (selectedHere ? ' lb-selected' : '') +
          (active ? ' lb-current' : '')
        }
        style={tree ? { paddingInlineStart: Math.min(depth * 16, side ? 72 : 200) + 'px' } : undefined}
        onContextMenu={
          canEdit
            ? (e: any) => {
                e.preventDefault();
                edit(e, true);
              }
            : undefined
        }
        {...over}
      >
        {tree && dir && !search && (
          <LibraryButton
            title={(open ? 'Collapse ' : 'Expand ') + x.name}
            glyph={open ? 'down' : 'right'}
            className="lb-btn lb-twist"
            aria-expanded={open}
            onClick={() => b.fold([x.id], open)}
          />
        )}
        <button
          type="button"
          className="lb-open"
          title={[x.name, subtitle].filter(Boolean).join(', ')}
          aria-current={active ? 'page' : undefined}
          aria-pressed={canMove ? selectedHere : undefined}
          draggable={canMove && !b.locked}
          onKeyDown={
            canEdit
              ? (e) => {
                  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                    e.preventDefault();
                    edit(e, true);
                  }
                }
              : undefined
          }
          onClick={(e) => b.choose(e, x, order, canMove, via)}
          onDragStart={canMove ? (e: any) => b.startDrag(e, x) : undefined}
          onDragEnd={b.finishDrag}
        >
          {entryArt(x, tree, open, g.glyph)}
          <span className={'lb-caption' + (x.meter ? ' lb-metered' : '')}>
            <span className="lb-name">{x.name}</span>
            {subtitle && (
              <small
                className={currentPath ? 'lb-path' : x.complete ? 'lb-done' : x.partial ? 'lb-partial' : ''}
              >
                {currentPath || x.detailContent || subtitle}
              </small>
            )}
            {x.meter}
          </span>
        </button>
        {canEdit ? (
          <LibraryButton
            title={'Actions for ' + x.name}
            glyph="more"
            className="lb-btn lb-more"
            disabled={b.locked}
            aria-haspopup="menu"
            onClick={(e) => edit(e)}
          />
        ) : (
          tree && (dir || via) && <span className="lb-action-space" aria-hidden />
        )}
      </div>
    );
  };

  // After spring-loading a cover folder, the space between its children
  // remains a drop target even if the original folder tile is gone.
  const preview = peek[g.id] && b.drop(g.id, folder);
  const background = (action: 'onDragOver' | 'onDrop') => (e: any) => {
    if (!e.target.closest('.lb-directory,.lb-heading,.lb-crumbs,.lb-all')) preview[action](e);
  };
  return (
    <section
      className={g.standaloneTab ? 'lb-group lb-standalone' : 'lb-group'}
      aria-label={g.label}
      {...(g.trackers
        ? { role: 'tabpanel', id: trackerPanelId(side) }
        : c.groupTab
          ? { role: 'tabpanel', id: panelId(side) }
          : {})}
      {...(preview
        ? {
            onDragOver: background('onDragOver'),
            onDragLeave: preview.onDragLeave,
            onDrop: background('onDrop'),
          }
        : {})}
    >
      {!g.trackers && !g.standaloneTab && (
        <div className="lb-heading" {...b.drop(g.id)}>
          {!c.groupTab && !side && libraryIcon(g.glyph)}
          {!c.groupTab && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                b.visit(g.id, '');
              }}
            >
              {g.label}
            </button>
          )}
          {!c.groupTab && <span className="lb-rule" />}
          {(!side || c.groupTab) && fixed}
          {g.createView && (
            <LibraryButton
              title={listNoun === 'view' ? 'Add view' : 'New ' + g.glyph + ' tier list'}
              glyph="plus"
              disabled={b.locked}
              onClick={() => b.createView(g.id)}
            />
          )}
          {writable && addFolder(g, folder)}
        </div>
      )}
      {side && !c.groupTab && fixed}
      {folder && (!tree || !side) && !search ? <Breadcrumbs browser={b} group={g} id={folder} /> : null}
      {rows.length ? (
        <div className={tree ? 'lb-tree' : 'lb-grid lb-covers'}>{rows.map(row)}</div>
      ) : (
        <div className="lb-empty" {...(writable && !search ? b.drop(g.id, folder) : {})}>
          {search
            ? 'No matches'
            : index.byId.get(folder)?.special?.empty ||
              (folder ? 'Empty folder' : g.trackers ? 'No trackers yet' : 'No ' + listNoun + 's yet')}
        </div>
      )}
    </section>
  );
}
