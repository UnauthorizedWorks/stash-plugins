import { createElement } from '../stash';
import { LibraryDivider } from './LibraryDivider';
import { LibraryPane } from './LibraryPane';
import { type LibraryBrowser } from './useLibraryBrowser';

export function LibrarySidebar({
  browser: b,
  children,
}: {
  browser: LibraryBrowser;
  children?: React.ReactNode;
}) {
  const width = Math.min(560, Math.max(208, Number(b.width) || 268));
  return (
    <aside className="lb-side" hidden={b.hidden} style={{ '--lb-width': width + 'px' }}>
      {!b.hidden && <LibraryPane browser={b} side />}
      {children}
      {!b.hidden && <LibraryDivider width={width} save={b.setWidth} />}
    </aside>
  );
}
