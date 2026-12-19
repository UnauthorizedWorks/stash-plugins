import { createElement, Fragment } from '../stash';
import { ActionsMenu, type ViewAction } from './ActionsMenu';

type ViewActionsProps = {
  dirty: boolean;
  saved: boolean;
  locked: boolean;
  save: () => void;
  items: ViewAction[];
  id?: string;
};

export function ViewActions({ dirty, saved, locked, save, items, id }: ViewActionsProps) {
  const canSave = dirty || !saved;
  return (
    <>
      {dirty && <small className="vf-unsaved">Unsaved</small>}
      <button
        type="button"
        disabled={locked || !canSave}
        className={canSave ? 'vf-btn vf-primary' : 'vf-btn'}
        onClick={save}
      >
        Save
      </button>
      {!!items.length && <ActionsMenu items={items} id={id} />}
    </>
  );
}
