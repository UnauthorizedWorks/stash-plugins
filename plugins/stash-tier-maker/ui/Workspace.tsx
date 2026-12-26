import { useThemeRef } from '@shared/theme';
import { FilterBar, FilterEditor, LeaveDialog, NameDialog } from '@shared/filters';
import { ActionsMenu } from '@shared/filters/ActionsMenu';
import {
  Breadcrumbs,
  EditableTitle,
  LibraryButton,
  LibraryDialogs,
  LibraryPane,
  LibrarySidebar,
} from '@shared/browser';
import { createElement, Fragment, useRef } from '@shared/stash';
import { Board } from './board/Board';
import { Editor } from './board/Editor';
import { useBoardSession, type SessionOptions } from './board/useBoardSession';
import { useTierFocus } from './board/useTierFocus';
import { ActionButton, icon } from './controls';
import { label } from './model';
import { Ratings } from './ratings/Ratings';
import { boardFilters } from './views/boardFilters';
import { boardSource } from './views/boardSource';
import { NewTierListButton } from './views/NewTierListButton';
import { suggestedTitle } from './views/suggestedTitle';
import { useTierViews } from './views/useTierViews';

export function Workspace(props: SessionOptions) {
  const theme = useThemeRef();
  const toolbar = useRef<HTMLDivElement>(null);
  const {
    history,
    home,
    selection: { kind, view },
    library,
  } = props;
  const session = useBoardSession(props);
  const {
    board,
    eligible,
    playTimes,
    reload,
    dialog,
    setDialog,
    close,
    error,
    busy,
    locked,
    readOnly,
    opening,
    saving,
    placementStatus,
    editing,
    activeFilters,
  } = session;
  const {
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
    filterAction,
    leaving,
    cancelLeave,
  } = useTierViews(props, session);
  const { focus, enter, leave, act, review, canUndo } = useTierFocus(props, session);
  const newList = (
    <div className="lb-footer">
      <NewTierListButton disabled={browser.locked} create={createView} />
    </div>
  );
  const sidebar = <LibrarySidebar browser={browser}>{!browser.hidden && newList}</LibrarySidebar>;
  const editor = (dialog === 'view' || creating) && library && (
    <FilterEditor
      source={creating ? boardSource(newKind) : source}
      rules={creating ? [] : rules}
      focus={focused}
      apply={applyRules}
      close={close}
      error={error}
      busy={locked}
      currentName={editing && title}
      create={
        creating
          ? {
              title: 'New ' + label(newKind).toLowerCase() + ' tier list',
              kind: newKind,
              folders: library.folders,
              folder: browser.here(newKind),
              submit: (name: string, folder: string, next) =>
                manage('saveView', { kind: newKind, name, folder, filters: boardFilters(next) }, false, true),
            }
          : undefined
      }
    />
  );
  if (home)
    return (
      <div ref={theme} className="tm-root">
        {sidebar}
        <main>
          {error && (
            <div className="tm-error" role="alert">
              {error}
              <ActionButton title="Retry" glyph="Sync" disabled={locked} onClick={reload} />
            </div>
          )}
          {(!error || library) && <LibraryPane browser={browser} />}
          {browser.hidden && newList}
        </main>
        <LibraryDialogs browser={browser} />
        {editor}
      </div>
    );
  const disabled = locked || readOnly;

  return (
    <div ref={theme} className="tm-root">
      {sidebar}
      <LibraryDialogs browser={browser} />
      <main>
        <div className="tm-board-toolbar" ref={toolbar}>
          <header className="tm-head">
            {browser.expand}
            {browser.hidden && (
              <LibraryButton title="Library home" glyph="home" onClick={() => browser.navigate(path)} />
            )}
            {focus ? (
              <>
                <ActionButton title={title} glyph="ChevronLeft" onClick={leave} compact />
                <div className="tm-title tm-focus-title">
                  <small>{title}</small>
                  <h1 title={focus.tier.name}>{focus.tier.name}</h1>
                </div>
              </>
            ) : (
              <div className="tm-title">
                {editing?.folder ? (
                  <Breadcrumbs
                    browser={browser}
                    group={browser.config.groups.find((g) => g.id === kind)!}
                    id={editing.folder}
                  />
                ) : (
                  <small>{kind}</small>
                )}
                <h1 title={title}>
                  {editing ? (
                    <EditableTitle
                      title={title}
                      locked={locked}
                      rename={(name: string) => manage('renameView', { id: editing.id, name })}
                    />
                  ) : (
                    title
                  )}
                </h1>
              </div>
            )}
            {!focus && dirty && <small className="vf-unsaved">Unsaved</small>}
            {!focus && !!items.length && <ActionsMenu items={items} id="tm-view-actions" />}
            <ActionButton title="Refresh board" glyph="Sync" disabled={locked} compact onClick={reload} />
            <ActionButton
              title="Undo"
              glyph="Undo"
              disabled={disabled || !canUndo}
              compact="adaptive"
              onClick={() => act('undo', {})}
            />
            {!focus && (
              <ActionButton
                title="Edit tiers"
                glyph="SlidersH"
                disabled={disabled}
                compact="adaptive"
                onClick={() => setDialog('tiers')}
              />
            )}
            <ActionButton
              title="Review ratings…"
              glyph="Eye"
              className="tm-review"
              disabled={disabled}
              compact="adaptive"
              aria-haspopup="dialog"
              onClick={() => setDialog('ratings')}
            />
          </header>
          {!focus && (
            <div className="tm-filters">
              <FilterBar
                source={source}
                rules={rules}
                open={showFilters}
                apply={applyRules}
                action={filterAction}
                disabled={locked}
              />
            </div>
          )}
        </div>
        {error && (
          <div className="tm-error" role="alert">
            {error}
            <ActionButton title="Reload" glyph="Sync" disabled={locked} onClick={reload} />
          </div>
        )}
        {board ? (
          <Board
            toolbar={toolbar}
            list={
              view !== 'all' ? { id: view, name: view === 'draft' ? 'Current filter' : title } : undefined
            }
            key={kind + view + (focus?.tier.id || '')}
            entry={
              history.location.key ||
              (props.selection.target && (window as any).navigation?.currentEntry?.key) ||
              kind + '-' + view + (focus?.tier.id || '')
            }
            target={!focus && props.selection.target}
            filtered={view !== 'all'}
            focus={focus}
            enter={enter}
            kind={kind}
            board={board}
            visible={eligible}
            playTimes={playTimes}
            busy={readOnly}
            opening={opening}
            saving={saving}
            placementStatus={placementStatus}
            act={act}
            showFilters={() => showFilters()}
          />
        ) : (
          !error && (
            <div className="tm-loading" role="status">
              {icon('LayerGroup')}
              {'Loading ' + kind + '…'}
            </div>
          )
        )}
      </main>
      {editor}
      {dialog === 'save' && (
        <NameDialog
          title="Save tier list as"
          initialName={suggestedTitle(kind, boardFilters(rules))}
          kind={kind}
          folders={library.folders}
          initialFolder={editing ? editing.folder || '' : browser.here(kind)}
          close={close}
          busy={busy}
          error={error}
          submit={(name: string, folder: string) =>
            manage('saveView', { name, folder, filters: activeFilters })
          }
        />
      )}
      {leaving && (
        <LeaveDialog
          resume={leaving}
          close={cancelLeave}
          save={() => update(true)}
          busy={locked}
          error={error}
        />
      )}
      {dialog === 'tiers' && board && (
        <Editor board={board} close={close} save={(a: any) => act('configure', a)} />
      )}
      {dialog === 'ratings' && board && (
        <Ratings
          key={focus?.tier.id || 'board'}
          kind={kind}
          board={board}
          eligible={eligible}
          review={review}
          filtered={view !== 'all'}
          close={close}
        />
      )}
    </div>
  );
}
