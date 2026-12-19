import { api, React, createElement } from '@shared/stash';
import { rankPath } from '../views/navigation';
import type { Subject } from './ranks';
import { useRankings } from './useRankings';

function DetailRank({ kind, item }: Subject) {
  const { overall, rows, progress, failure, retry } = useRankings(kind, item);
  if (!overall) return null;

  // Let the browser unload the scene player. Stash 0.32 can leave player
  // callbacks running against a disposed element on in-app transitions.
  const Link = kind === 'scenes' ? 'a' : api.libraries.ReactRouterDOM.Link;
  const links = [{ id: 'all', rank: overall, name: 'All ' + kind, folder: '' }, ...rows];
  return (
    <nav className={'tm-detail-rank tm-detail-rank-' + kind} aria-label="Tier Maker rankings">
      {links.map(({ id, name, rank, folder }) => {
        const path = rankPath(kind, id, item);
        return (
          <Link key={id} {...(kind === 'scenes' ? { href: path } : { to: path })}>
            <span>#{rank.toLocaleString()}</span>
            <span>
              {name}
              {folder && <small>{folder}</small>}
            </span>
          </Link>
        );
      })}
      {progress ? (
        <small role="status">{progress}</small>
      ) : failure ? (
        <small role="alert">
          {failure}{' '}
          <button type="button" className="btn btn-link" onClick={retry}>
            Retry
          </button>
        </small>
      ) : (
        !rows.length && <small>No matching saved lists.</small>
      )}
    </nav>
  );
}

export function registerRanks() {
  // Keep the host's panes and children intact. A different Stash layout can
  // omit the detail slot without affecting the rest of the page.
  api.patch.before('ScenePage.TabContent', (...args: any[]) => {
    const props = args[0],
      item = props?.scene?.id;
    if (!item || !Array.isArray(props.children)) return args;
    const children = props.children.map((pane: React.ReactElement<any>) =>
      pane?.props?.eventKey === 'scene-details-panel'
        ? React.cloneElement(
            pane,
            {},
            <DetailRank key={'tm-scene-' + item} kind="scenes" item={String(item)} />,
            pane.props.children,
          )
        : pane,
    );
    args[0] = { ...props, children };
    return args;
  });
  api.patch.before('PerformerDetailsPanel.DetailGroup', (...args: any[]) => {
    const props = args[0],
      item = props?.performer?.id;
    if (item)
      args[0] = {
        ...props,
        children: [
          <DetailRank key={'tm-performer-' + item} kind="performers" item={String(item)} />,
          props.children,
        ],
      };
    return args;
  });
}
