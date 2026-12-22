import { createElement, React } from '@shared/stash';
import { icon } from '../controls';
import { imageOf, score, titleOf } from '../model';
import { dragProps } from './layout';

export type Preview = { id: string; anchor: DOMRect };

type TileProps = {
  id: string;
  item: any;
  index: number;
  columns: number;
  size: number;
  estimate: string;
  rank?: number;
  outsideList?: boolean;
  change?: number;
  lifted: boolean;
  highlighted: boolean;
  expanded: boolean;
  show: (preview: Preview) => void;
  drag: React.MutableRefObject<string>;
  setDragging: (id: string) => void;
  disabled: boolean;
};

// Pass only the state of this tile. Scrolling or moving the insertion marker
// should leave the other thumbnails, handlers and rating icons untouched.
export const BoardTile = React.memo(function BoardTile({
  id,
  item,
  index,
  columns,
  size,
  estimate,
  rank,
  outsideList,
  change,
  lifted,
  highlighted,
  expanded,
  show,
  drag,
  setDragging,
  disabled,
}: TileProps) {
  const title = titleOf(item, id);
  const src = imageOf(item);
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-description={
        (outsideList ? 'Outside this list, preview only. ' : '') +
        (rank ? 'Rank ' + rank + ', ' : '') +
        'Proposed rating ' +
        estimate
      }
      aria-expanded={expanded}
      className={
        'tm-tile' +
        (outsideList ? ' tm-outside-list' : '') +
        (lifted ? ' tm-lifted' : '') +
        (highlighted ? ' tm-highlight' : '') +
        (change ? ' tm-shifting' : '')
      }
      style={{
        width: size,
        height: size,
        left: (index % columns) * size,
        top: Math.floor(index / columns) * size,
      }}
      onClick={(e) => show({ id, anchor: e.currentTarget.getBoundingClientRect() })}
      {...dragProps(drag, id, setDragging, disabled || outsideList)}
    >
      {src ? (
        <img src={src} alt={title} draggable={false} decoding="async" />
      ) : (
        <span>{item ? title : '…'}</span>
      )}
      {change && (
        <span className="tm-shift" aria-hidden>
          {'→ ' + score(change)}
        </span>
      )}
      <span className="tm-estimate" aria-hidden>
        {!rank && icon('Star')}
        {rank ? '#' + rank.toLocaleString() : estimate}
      </span>
    </button>
  );
});
