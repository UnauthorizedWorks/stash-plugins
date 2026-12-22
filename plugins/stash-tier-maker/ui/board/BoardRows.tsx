import { createElement, Fragment } from '@shared/stash';
import { icon } from '../controls';
import { imageOf, score, titleOf } from '../model';
import type { BoardProps } from './Board';
import { contrast, dragProps, type layout } from './layout';
import { rating, tierHigh } from './moves';
import { changedScore } from './scoreRows';
import type { useBoardDrag } from './useBoardDrag';
import type { useBoardGrid } from './useBoardGrid';

export type Preview = { id: string; anchor: DOMRect };
type RowProps = Pick<BoardProps, 'focus' | 'enter' | 'board' | 'busy'> &
  Pick<ReturnType<typeof useBoardGrid>, 'grid' | 'positions'> & {
    size: number;
    actions: ReturnType<typeof useBoardDrag>;
    jumpState: string;
    preview?: string;
    show: (preview: Preview) => void;
    record: (id: string) => any;
  };

export function BoardRows({
  board,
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
  function tile(id: string, i: number, columns: number, estimate: string, position: number, change?: number) {
    const r = record(id),
      title = titleOf(r, id),
      src = imageOf(r);
    return (
      <button
        key={id}
        type="button"
        title={title}
        aria-label={title}
        aria-description={(focus ? 'Rank ' + (position + 1) + ', ' : '') + 'Proposed rating ' + estimate}
        aria-expanded={preview === id}
        className={
          'tm-tile' +
          (dragging === id ? ' tm-lifted' : '') +
          (jumpState === id || result?.item === id ? ' tm-highlight' : '') +
          (change ? ' tm-shifting' : '')
        }
        style={{
          width: size,
          height: size,
          left: (i % columns) * size,
          top: Math.floor(i / columns) * size,
        }}
        onClick={(e) => show({ id, anchor: e.currentTarget.getBoundingClientRect() })}
        {...dragProps(drag, id, setDragging, busy || (pending && (!r || r.missing)))}
      >
        {src ? <img src={src} alt={title} draggable={false} /> : <span>{r ? title : '…'}</span>}
        {change && (
          <span className="tm-shift" aria-hidden>
            {'→ ' + score(change)}
          </span>
        )}
        <span className="tm-estimate" aria-hidden>
          {!focus && icon('Star')}
          {focus ? '#' + (position + 1).toLocaleString() : estimate}
        </span>
      </button>
    );
  }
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
      '#' +
        (indexes[0] + 1).toLocaleString() +
        (ids.length > 1 ? '–' + (indexes.at(-1) + 1).toLocaleString() : '');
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
          style={{ background: tier.color, color: contrast(tier.color) }}
          {...(open && {
            type: 'button' as const,
            'aria-label': 'Rank within ' + tier.name,
            onClick: () => enter(tier.id),
          })}
        >
          <div>
            <strong>
              {tier.name}
              {open && icon('ChevronRight')}
            </strong>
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
            return tile(id, i, columns, estimate, position, change);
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
