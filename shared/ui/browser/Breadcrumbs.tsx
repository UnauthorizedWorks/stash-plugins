import { createElement, React } from '../stash';
import { libraryIcon } from './controls';
import type { LibraryGroup } from './model';
import type { LibraryBrowser } from './useLibraryBrowser';

export function Breadcrumbs({
  browser: b,
  group,
  id,
}: {
  browser: LibraryBrowser;
  group: LibraryGroup;
  id: string;
}) {
  const crumb = (key: string, name: string) => (
    <button
      key={key}
      type="button"
      title={name}
      onClick={() => b.visit(group.id, key)}
      {...b.drop(group.id, key)}
    >
      {name}
    </button>
  );
  return (
    <nav className="lb-crumbs" aria-label={group.label + ' path'}>
      {crumb('', group.label)}
      {b.index.trail(id).map((x) => (
        <React.Fragment key={x.id}>
          {libraryIcon('right', 13)}
          {crumb(x.id, x.name)}
        </React.Fragment>
      ))}
    </nav>
  );
}
