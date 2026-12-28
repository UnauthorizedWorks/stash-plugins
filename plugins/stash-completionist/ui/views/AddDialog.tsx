import { createElement } from '@shared/stash';
import { libraryIcon } from '@shared/browser';
import { FilterDialog } from '@shared/filters/FilterDialog';

type Props = {
  close: () => void;
  addTracker: () => void;
  addView: () => void;
  hasTrackers: boolean;
};

export function AddDialog({ close, addTracker, addView, hasTrackers }: Props) {
  return (
    <FilterDialog title="Add to library" compact close={close}>
      <div className="vf-body sc-add-choices">
        <button type="button" className="vf-btn" onClick={addTracker}>
          {libraryIcon('scene', 22)}
          <span>
            <strong>Tracker</strong>
            Follow a performer or studio. Completionist imports their catalog and checks for new scenes.
          </span>
          {libraryIcon('right')}
        </button>
        <button type="button" className="vf-btn" disabled={!hasTrackers} onClick={addView}>
          {libraryIcon('filter', 22)}
          <span>
            <strong>View</strong>
            {hasTrackers
              ? 'Save a filtered list from one tracker. It updates as the tracker changes.'
              : 'Add a tracker first, then save a filtered list of its scenes.'}
          </span>
          {libraryIcon('right')}
        </button>
      </div>
    </FilterDialog>
  );
}
