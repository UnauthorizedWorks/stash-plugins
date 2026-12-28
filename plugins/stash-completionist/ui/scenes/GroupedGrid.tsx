import { artEndpoint, libraryIcon } from '@shared/browser';
import { LibraryArt } from '@shared/browser/LibraryArt';
import { createElement, Fragment } from '@shared/stash';
import { CompletionBar, completionCount } from './CompletionBar';
import { StudioLogo } from './StudioLogo';
import { groupKey, type GroupedScene, type GroupFolds, type SceneGroup } from './useGroupFolds';

// Align the section's start with its pinned heading before removing the cards.
// Otherwise the old scroll offset can land far inside a later group.
function keepHeadingInPlace(heading: HTMLElement) {
  const main = heading.closest<HTMLElement>('.sc-main');
  const controls = main?.querySelector('.sc-list-controls');
  if (!controls) return;
  const offset = heading.parentElement.getBoundingClientRect().top - controls.getBoundingClientRect().bottom;
  if (offset < 0) main.scrollTop += offset;
}

export function GroupedGrid({
  result,
  sources,
  card,
  kind,
  folds,
}: {
  result: { scenes: GroupedScene[]; groups?: SceneGroup[] };
  kind: 'studio' | 'coappearance';
  folds: GroupFolds;
  sources: { id: string; endpoint: string }[];
  card: (scene: GroupedScene) => React.ReactNode;
}) {
  const endpoints = new Map(sources.map((s) => [s.id, artEndpoint(s.endpoint)]));
  // A group can span batches. Include headers with no cards, and keep
  // separate appearances of the same scene in their respective groups.
  const groups = new Map<string, { group: SceneGroup; scenes: GroupedScene[] }>();
  for (const group of result.groups || []) groups.set(groupKey(group), { group, scenes: [] });
  for (const scene of result.scenes) {
    const group = scene.studio_group || scene.coappearance_group;
    if (!group) continue;
    const key = groupKey(group);
    if (!groups.has(key)) groups.set(key, { group, scenes: [] });
    groups.get(key).scenes.push(scene);
  }
  const studio = kind === 'studio';
  return (
    <>
      {Array.from(groups, ([key, { group, scenes }]) => {
        const { source, id, name, counters } = group;
        const collapsed = folds.collapsed(key);
        const label = name || (studio ? 'No studio' : 'No other performer');
        const endpoint = endpoints.get(source);
        return (
          <section key={kind + ':' + key} className="sc-grid sc-scene-group" data-sc-anchor={'group:' + key}>
            <div
              className="sc-group-heading"
              onClick={(event) => {
                if (!collapsed) keepHeadingInPlace(event.currentTarget);
                folds.toggle(key);
              }}
            >
              <button
                type="button"
                className="sc-group-toggle"
                aria-expanded={!collapsed}
                aria-label={(collapsed ? 'Expand ' : 'Collapse ') + label}
              >
                {libraryIcon(collapsed ? 'right' : 'down', 18)}
              </button>
              {id && endpoint ? (
                studio ? (
                  <StudioLogo id={id} source={source} endpoint={endpoint} />
                ) : (
                  <LibraryArt
                    small
                    glyph="performer"
                    subjects={[{ kind: 'performer', id, name, endpoint }]}
                  />
                )
              ) : (
                libraryIcon(studio ? 'studio' : 'performer', 18)
              )}
              <h2 title={label}>{label}</h2>
              <span className="sc-group-count" title="Available + wishlisted / non-ignored + ignored">
                {completionCount(counters, true)}
              </span>
              {counters && <CompletionBar c={counters} label={label + ' breakdown'} />}
            </div>
            {!collapsed && scenes.map(card)}
          </section>
        );
      })}
    </>
  );
}
