import { libraryIcon } from '@shared/browser';
import { FilterDialog } from '@shared/filters/FilterDialog';
import { createElement, Fragment, useState } from '@shared/stash';
import { ActionButton } from '../controls';
import { kinds, label, type Kind } from '../model';

export function NewTierListButton({ disabled, create }: { disabled: boolean; create: (kind: Kind) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionButton
        title="New tier list"
        glyph="Plus"
        className="tm-new"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen(true)}
      />
      {open && (
        <FilterDialog title="New tier list" compact close={() => setOpen(false)}>
          <div className="vf-body tm-list-kinds">
            {kinds.map((kind) => (
              <button
                key={kind}
                type="button"
                className="vf-btn"
                disabled={disabled}
                onClick={() => {
                  setOpen(false);
                  create(kind);
                }}
              >
                {libraryIcon(label(kind).toLowerCase(), 24)}
                {label(kind) + 's'}
              </button>
            ))}
          </div>
        </FilterDialog>
      )}
    </>
  );
}
