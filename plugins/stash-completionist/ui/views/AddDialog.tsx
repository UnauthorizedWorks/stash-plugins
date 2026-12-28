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
    <FilterDialog title="Create" compact close={close}>
      <div className="vf-body sc-add-choices">
        <button type="button" className="vf-btn" onClick={addTracker}>
          {libraryIcon('scene', 22)}
          <span>
            <strong>Tracker</strong>
            Follow all scenes from a performer or studio.
          </span>
          {libraryIcon('right')}
        </button>
        <button type="button" className="vf-btn" disabled={!hasTrackers} onClick={addView}>
          {libraryIcon('filter', 22)}
          <span>
            <strong>View</strong>
            {hasTrackers
              ? 'Filter a tracker to get a more specific list of scenes.'
              : 'Create a tracker first, then filter its scenes.'}
          </span>
          {libraryIcon('right')}
        </button>
      </div>
    </FilterDialog>
  );
}
