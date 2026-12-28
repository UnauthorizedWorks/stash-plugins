import { createElement } from '../stash';
import type { LibraryBrowser } from './useLibraryBrowser';

export function trackerPanelId(side: boolean) {
  return side ? 'lb-sidebar-trackers' : 'lb-library-trackers';
}

export function TrackerTabs({ browser: b, side }: { browser: LibraryBrowser; side: boolean }) {
  const groups = b.config.groups.filter((g) => g.trackers);
  const select = (kind: string) => {
    if (kind !== b.config.path.trackerKind) b.config.switchTab('trackers', kind);
  };
  return (
    <div className="lb-tracker-tabs" role="tablist" aria-label="Trackers">
      {groups.map(({ trackers, label }, i) => {
        const active = b.config.path.trackerKind === trackers;
        return (
          <button
            type="button"
            key={trackers}
            role="tab"
            aria-selected={active}
            aria-controls={trackerPanelId(side)}
            tabIndex={active ? 0 : -1}
            onClick={() => select(trackers)}
            onKeyDown={(e) => {
              const last = groups.length - 1;
              const next = {
                ArrowLeft: i ? i - 1 : last,
                ArrowRight: i === last ? 0 : i + 1,
                Home: 0,
                End: last,
              }[e.key];
              if (next === undefined) return;
              e.preventDefault();
              e.currentTarget.parentElement.querySelectorAll('button')[next].focus();
              select(groups[next].trackers);
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
