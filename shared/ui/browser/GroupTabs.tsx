import { createElement } from '../stash';
import type { LibraryBrowser } from './useLibraryBrowser';

export function panelId(side: boolean) {
  return side ? 'lb-sidebar-panel' : 'lb-library-panel';
}

export function GroupTabs({ browser: b, side }: { browser: LibraryBrowser; side: boolean }) {
  const { groups, groupTab, switchTab } = b.config;
  const select = (id: string) => {
    if (id === groupTab) return;
    b.clearSelection();
    switchTab(id);
  };
  return (
    <div className="lb-navigation">
      <div className="lb-tabs lb-group-tabs" role="tablist" aria-label="Library sections">
        {groups.map(({ id, label }, i) => (
          <button
            type="button"
            key={id}
            role="tab"
            aria-selected={id === groupTab}
            aria-controls={panelId(side)}
            tabIndex={id === groupTab ? 0 : -1}
            onClick={() => select(id)}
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
              select(groups[next].id);
            }}
            {...b.drop(id)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
