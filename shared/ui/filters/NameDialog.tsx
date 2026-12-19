import { listNoun } from '../browser/labels';
import { folderChoices, type Folder } from '../browser/model';
import { createElement, useState } from '../stash';
import { FilterDialog } from './FilterDialog';
import { shortViewName } from './rules';

export function folderSelector(
  folders: Folder[],
  kind: string | undefined,
  folder: string,
  change: (id: string) => void,
) {
  return (
    <label>
      Folder
      <select aria-label="Folder" value={folder} onChange={(e) => change(e.target.value)}>
        <option value="">{(kind ? kind[0].toUpperCase() + kind.slice(1) : 'Views') + ' (top level)'}</option>
        {folderChoices(folders, kind).map(([id, path]) => (
          <option key={id} value={id}>
            {path}
          </option>
        ))}
      </select>
    </label>
  );
}

type NameDialogProps = {
  title: string;
  initialName: string;
  initialFolder?: string;
  folders?: Folder[];
  kind?: string;
  close: () => void;
  submit: (name: string, folder: string) => void;
  busy: boolean;
  error?: string;
};

export function NameDialog({
  title,
  initialName,
  close,
  submit,
  busy,
  folders,
  initialFolder,
  kind,
  error,
}: NameDialogProps) {
  const [name, setName] = useState(shortViewName(initialName)),
    [folder, setFolder] = useState(initialFolder || '');
  return (
    <FilterDialog title={title} close={close} busy={busy} error={error} compact>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !busy) submit(name.trim(), folder);
        }}
      >
        <div className="vf-body">
          <label>
            Name
            <input data-focus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          {folders && name !== shortViewName(initialName) && (
            <div className="vf-auto vf-restore">
              <button
                type="button"
                className="vf-btn vf-quiet"
                onClick={() => setName(shortViewName(initialName))}
              >
                Use suggested name
              </button>
              <span>{shortViewName(initialName)}</span>
            </div>
          )}
          {folders && folderSelector(folders, kind, folder, setFolder)}
        </div>
        <div className="vf-footer">
          <button type="button" disabled={busy} className="vf-btn vf-quiet" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="vf-btn vf-primary" disabled={busy || !name.trim()}>
            {folders ? 'Save ' + listNoun : 'Rename'}
          </button>
        </div>
      </form>
    </FilterDialog>
  );
}
