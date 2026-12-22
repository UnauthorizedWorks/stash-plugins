import { createElement, Fragment } from '@shared/stash';
import { score } from '../model';
import { BoardTile, type Preview } from './BoardTile';
import type { BoardProps } from './Board';
import { contrast, type layout } from './layout';
import { rating, tierHigh } from './moves';
import { changedScore } from './scoreRows';
import type { useBoardDrag } from './useBoardDrag';
import type { useBoardGrid } from './useBoardGrid';

type RowProps = Pick<BoardProps, 'focus' | 'enter' | 'board' | 'busy'> &
  Pick<ReturnType<typeof useBoardGrid>, 'grid' | 'positions'> & {
    size: number;
    matches?: Set<string>;
    actions: ReturnType<typeof useBoardDrag>;
    jumpState: string;
    preview?: string;
    show: (preview: Preview) => void;
    record: (id: string) => any;
  };

export function BoardRows({
  board,
  matches,
  focus,
  enter,
  busy,
  size,
  actions,
  grid,
  positions,
  jumpState,
  preview,
  show,
  record,
}: RowProps) {
  const { mark, result, drag, dragging, setDragging } = actions;
  const pending = board.remaining == null;
  function tierRow(row: ReturnType<typeof layout>[number], index: number) {
    const { tier, ids, columns, height, shown } = row;
    const high = focus ? focus.high : tierHigh(board.tiers, index);
    const indexes = positions[tier.id];
    const range = score(tier.low) + '–' + score(high);
    const on = dragging && mark?.key === tier.id;
    const last = on && mark.slot === ids.length && ids.length > 0 && ids.length % columns === 0;
    const open = enter && ids.length > 0;
    const Label = open ? 'button' : 'div';
    const rankRange =
      focus &&
      (indexes.at(-1) - indexes[0] + 1 !== ids.length
        ? ids.length.toLocaleString() + ' matches'
        : '#' +
          (indexes[0] + 1).toLocaleString() +
          (ids.length > 1 ? '–' + (indexes.at(-1) + 1).toLocaleString() : ''));
    const title = focus
      ? 'Proposed rating ' + tier.name + ', ' + rankRange
      : (open ? 'Rank within ' : '') + tier.name + ', ' + range;
    return (
      <section
        key={tier.id}
        className={'tm-tier' + (on ? ' tm-over' : '')}
        style={{ height }}
        onDragOver={(e) => actions.over(e, row)}
        onDrop={(e) => actions.drop(e, row)}
      >
        <Label
          className={tier.name.length > 4 ? 'tm-label tm-long-label' : 'tm-label'}
          title={title}
          tabIndex={0}
          style={{ backgroundColor: tier.color, color: contrast(tier.color) }}
          {...(open && {
            type: 'button' as const,
            'aria-label': 'Rank within ' + tier.name,
            onClick: () => enter(tier.id),
          })}
        >
          <div>
            <strong>{tier.name}</strong>
            {focus ? (
              <small>{rankRange}</small>
            ) : (
              <>
                <small className="tm-ranked-count">{ids.length.toLocaleString()}</small>
                <small className="tm-range">{range}</small>
              </>
            )}
          </div>
        </Label>
        <div className="tm-cells">
          {!ids.length && <span className="tm-empty">{on ? 'Drop here' : ''}</span>}
          {shown.map(({ id, i }) => {
            const position = indexes[i];
            const estimate = focus
              ? tier.name
              : score(rating(high, tier.low, position, board.rows[tier.id].length));
            const change =
              focus && mark?.placement && changedScore(focus, mark.placement, position, tier.low);
            const item = record(id);
            return (
              <BoardTile
                key={id}
                id={id}
                item={item}
                index={i}
                columns={columns}
                size={size}
                estimate={estimate}
                rank={focus ? position + 1 : undefined}
                outsideList={matches && !matches.has(id)}
                change={change}
                lifted={dragging === id}
                highlighted={jumpState === id || result?.item === id}
                expanded={preview === id}
                show={show}
                drag={drag}
                setDragging={setDragging}
                disabled={busy || (pending && (!item || item.missing))}
              />
            );
          })}
          {on && (
            <div
              className="tm-mark"
              style={{
                height: size,
                left: Math.max(0, (last ? columns : mark.slot % columns) * size - 3),
                top: Math.floor((last ? mark.slot - 1 : mark.slot) / columns) * size,
              }}
            />
          )}
        </div>
      </section>
    );
  }
  return <>{grid.map(tierRow)}</>;
}
