import { createElement, Fragment, useEffect, useRef, useState } from '../stash';
import { LibraryButton } from './controls';
import { listNoun } from './labels';
import { canFile, folderPaths, moveRoots } from './model';
import { type LibraryBrowser } from './useLibraryBrowser';

function LibraryDialog({ browser: b }: { browser: LibraryBrowser }) {
  const { action, group, item, parent, ids } = b.dialog;
  const [name, setName] = useState(item?.name || ''),
    [target, setTarget] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    const field = el.querySelector('input,select');
    field?.focus();
    if (action === 'rename') field?.select();
    return () => el.close();
  }, []);
  const items = moveRoots(b.index, ids);
  const title =
    action === 'move'
      ? items.length === 1
        ? 'Move “' + items[0].name + '”'
        : 'Move ' + items.length + ' items'
      : action === 'create'
        ? 'New folder'
        : action === 'remove'
          ? 'Remove “' + item.name + '”?'
          : action === 'actions'
            ? item.name
            : item.directory
              ? 'Rename folder'
              : 'Rename ' + listNoun;
  function close() {
    if (!b.working) {
      b.show(null);
      b.setFailure('');
    }
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (action === 'move') b.move(items, group, target);
    else b.mutate(action, group, { id: item?.id, folder: parent, name: name.trim() });
  };
  const change = (next: string) => b.promptFor(next, group, item, next === 'create' ? item.id : '');
  const choices = action === 'move' ? folderPaths(b.index, group) : [];
  const root = b.config.groups.find((g) => g.id === group)?.label;
  return (
    <dialog
      className="lb-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <form onSubmit={submit}>
        <div className="lb-title">
          <strong>{title}</strong>
          <LibraryButton title="Close" glyph="close" onClick={close} />
        </div>
        {action === 'actions' ? (
          <div className="lb-actions">
            {item.directory && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => change('create')}>
                New subfolder
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => change('rename')}>
              Rename
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => change('move')}>
              Move…
            </button>
            {item.directory && (
              <button type="button" className="btn btn-outline-danger" onClick={() => change('remove')}>
                Remove folder…
              </button>
            )}
          </div>
        ) : (
          <>
            {action === 'move' ? (
              <label>
                Destination
                <select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">{root + ' (top level)'}</option>
                  {choices.map(([id, path]) => (
                    <option key={id} value={id} disabled={!canFile(b.index, items, group, id)}>
                      {path}
                    </option>
                  ))}
                </select>
              </label>
            ) : action === 'remove' ? (
              <p>
                Move its contents to “{b.index.byId.get(item.parent)?.name || root}” and keep all subfolders
                intact?
              </p>
            ) : (
              <label>
                {action === 'create'
                  ? [root, ...b.index.trail(parent).map((x) => x.name)].join(' / ')
                  : 'Name'}
                <input
                  autoFocus
                  required
                  placeholder="Folder name"
                  value={name}
                  maxLength={120}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            {b.failure && <p role="alert">{b.failure}</p>}
            <div className="lb-buttons">
              <button type="button" className="btn btn-secondary btn-sm" disabled={b.working} onClick={close}>
                Cancel
              </button>
              <button
                className={'btn ' + (action === 'remove' ? 'btn-danger' : 'btn-primary')}
                type="submit"
                disabled={
                  b.locked ||
                  (action === 'move'
                    ? !canFile(b.index, items, group, target)
                    : action !== 'remove' && !name.trim())
                }
              >
                {({ create: 'Create', move: 'Move', remove: 'Remove folder', rename: 'Save' } as any)[action]}
              </button>
            </div>
          </>
        )}
      </form>
    </dialog>
  );
}

export function LibraryDialogs({ browser: b }: { browser: LibraryBrowser }) {
  if (b.dialog) return <LibraryDialog key={b.dialog.action} browser={b} />;
  return (
    b.failure && (
      <div role="alert" className="lb-error">
        {b.failure}
        <LibraryButton title="Dismiss" glyph="close" onClick={() => b.setFailure('')} />
      </div>
    )
  );
}
