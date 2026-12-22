import { useThemeRef } from '@shared/theme';
import { api, React, createElement, Fragment } from '@shared/stash';
import { rankPath } from '../views/navigation';
import type { DetailItem } from './place';
import { useRankings } from './useRankings';
import { TierPicker } from './TierPicker';

function DetailRank({ kind, item, rating100 }: DetailItem) {
  const theme = useThemeRef();
  const { overall, placement, refresh, rows, progress, failure, retry } = useRankings(kind, item);
  if (!overall && !placement) return null;
  // Let the browser unload the scene player. Stash 0.32 can leave player
  // callbacks running against a disposed element on in-app transitions.
  const Link = kind === 'scenes' ? 'a' : api.libraries.ReactRouterDOM.Link;
  const links = [{ id: 'all', rank: overall, name: 'All ' + kind, folder: '' }, ...rows];
  return (
    <>
      {placement && (
        <TierPicker kind={kind} item={item} rating100={rating100} placement={placement} refresh={refresh} />
      )}
      {overall > 0 && (
        <nav ref={theme} className={'tm-detail-rank tm-detail-rank-' + kind} aria-label="Tier Maker rankings">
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
          {progress && <small role="status">{progress}</small>}
          {!progress && failure && (
            <small role="alert">
              {failure}{' '}
              <button type="button" className="btn btn-link" onClick={retry}>
                Retry
              </button>
            </small>
          )}
        </nav>
      )}
    </>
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
            <DetailRank
              key={'tm-scene-' + item}
              kind="scenes"
              item={String(item)}
              rating100={props.scene.rating100}
            />,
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
          <DetailRank
            key={'tm-performer-' + item}
            kind="performers"
            item={String(item)}
            rating100={props.performer.rating100}
          />,
          props.children,
        ],
      };
    return args;
  });
  api.patch.after?.('StudioDetailsPanel', (...args: any[]) => {
    const studio = args[0]?.studio;
    const panel = args.at(-1);
    if (!studio?.id || !panel) return panel;
    return (
      <>
        <DetailRank
          key={'tm-studio-' + studio.id}
          kind="studios"
          item={String(studio.id)}
          rating100={studio.rating100}
        />
        {panel}
      </>
    );
  });
}
