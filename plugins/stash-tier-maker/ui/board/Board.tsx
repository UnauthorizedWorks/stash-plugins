import { createElement, Fragment, useEffect, useMemo, useRef, useState } from '@shared/stash';
import { useNativeCard } from '@shared/cards';
import { ActionButton, icon } from '../controls';
import { imageOf, label, score, titleOf, type Kind, type Rows, type Tier } from '../model';
import { CandidateTray } from './CandidateTray';
import { contrast, dragProps, insertion } from './layout';
import { rating, tierHigh } from './moves';
import { TilePreview } from './TilePreview';
import { useBoardGrid } from './useBoardGrid';
import { useBoardViewport } from './useBoardViewport';
import { useItems } from './useItems';
import { useRankJump } from './useRankJump';

export type BoardProps = {
  kind: Kind;
  board: {
    tiers: Tier[];
    rows: Rows;
    generation: number;
    order?: string;
    hand: string[];
    upcoming?: string[];
    remaining: number | null;
    skipped: number;
    back?: string;
  };
  visible: Set<string>;
  playTimes?: Map<string, number>;
  act: (action: string, args: object) => void;
  busy: boolean;
  opening: boolean;
  saving: boolean;
  showFilters: () => void;
  entry: string;
  target?: string;
};

export function Board(props: BoardProps) {
  const { kind, board, visible, act, busy, opening, entry } = props;
  const viewport = useBoardViewport(entry, board.tiers);
  const { area, pane, strip, dock, side, closed, setClosed, dim, size, setSize, labelWidth } = viewport;
  const drag = useRef<string>(null);
  const pending = board.remaining == null;
  const [dragging, setDragging] = useState(null),
    [mark, setMark] = useState(null),
    [preview, setPreview] = useState(null);

  const { positions, count, grid, tiles } = useBoardGrid(board, visible, dragging, viewport);
  const jumpState = useRankJump(props.target, !opening && !pending, grid, viewport);
  const order = board.order || '';
  const field = order.replace(/^-/, '');
  // Keep items returned by Undo or unplacing in the same order as the Stash query.
  const orderIndex = useMemo(() => {
    const index = new Map<string, number>();
    if (order) for (const id of visible) index.set(id, index.size);
    return index;
  }, [visible, order]);
  const hand = useMemo(
    () =>
      order
        ? board.hand
            .filter((id: string) => visible.has(id))
            .sort((a: string, b: string) => orderIndex.get(a) - orderIndex.get(b))
        : board.hand,
    [board.hand, orderIndex],
  );
  const cards = useItems(kind, closed ? [] : board.hand, true, field, closed ? [] : board.upcoming);
  const thumbs = useItems(kind, dim.h ? tiles.filter((id) => !cards.map.has(id)) : [], false);
  const Native = useNativeCard(label(kind) + 'Card');
  const speed = useRef(0);
  useEffect(() => {
    if (!dragging) {
      setMark(null);
      speed.current = 0;
      return;
    }
    const timer = setInterval(() => {
      if (speed.current && pane.current) pane.current.scrollTop += speed.current;
    }, 16);
    const stop = () => {
      speed.current = 0;
    };
    window.addEventListener('dragend', stop);
    return () => {
      clearInterval(timer);
      window.removeEventListener('dragend', stop);
    };
  }, [dragging]);
  const jump = (row: any) =>
    pane.current.scrollTo({ top: row.y, behavior: drag.current ? 'instant' : 'smooth' });
  function locate(e: any, row: any) {
    const rect = e.currentTarget.querySelector('.tm-cells').getBoundingClientRect();
    const col = Math.max(0, Math.min(row.columns, Math.round((e.clientX - rect.left) / size)));
    const line = Math.max(0, Math.floor((e.clientY - rect.top) / size));
    return Math.min(row.ids.length, line * row.columns + col);
  }
  function over(e: any, row: any) {
    if (!drag.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const bounds = pane.current.getBoundingClientRect();
    speed.current = e.clientY < bounds.top + 36 ? -10 : e.clientY > bounds.bottom - 36 ? 10 : 0;
    const slot = locate(e, row);
    if (mark?.tier !== row.tier.id || mark?.slot !== slot) setMark({ tier: row.tier.id, slot });
  }
  function drop(e: any, row?: any) {
    if (!drag.current) return;
    e.preventDefault();
    const id = drag.current;
    drag.current = null;
    setDragging(null);
    speed.current = 0;
    if (!row && board.hand.includes(id)) return;
    if (row) {
      const slot = locate(e, row),
        at = row.ids.indexOf(id);
      if (at !== -1 && (slot === at || slot === at + 1)) return;
      act('move', insertion(row.ids, slot, id, row.tier.id));
    } else {
      setClosed(false);
      act('move', { item: id, tier: null });
      strip.current?.scrollTo({ left: 0, top: 0 });
    }
  }
  function tile(id: string, i: number, columns: number, estimate: string) {
    const r = cards.map.get(id) || thumbs.map.get(id),
      title = titleOf(r, id),
      src = imageOf(r);
    return (
      <button
        key={id}
        type="button"
        title={title}
        aria-label={title}
        aria-description={'Proposed rating ' + estimate}
        aria-expanded={preview?.id === id}
        className={
          'tm-tile' + (dragging === id ? ' tm-lifted' : '') + (jumpState === id ? ' tm-highlight' : '')
        }
        style={{
          width: size,
          height: size,
          left: (i % columns) * size,
          top: Math.floor(i / columns) * size,
        }}
        onClick={(e) => setPreview({ id, anchor: e.currentTarget.getBoundingClientRect() })}
        {...dragProps(drag, id, setDragging, busy || (pending && (!r || r.missing)))}
      >
        {src ? <img src={src} alt={title} draggable={false} /> : <span>{r ? title : '…'}</span>}
        <span className="tm-estimate" aria-hidden>
          {icon('Star')}
          {estimate}
        </span>
      </button>
    );
  }
  function tierRow({ tier, ids, columns, height, shown }: any, index: number) {
    const high = tierHigh(board.tiers, index);
    const range = score(tier.low) + '–' + score(high);
    const on = dragging && mark?.tier === tier.id;
    const last = on && mark.slot === ids.length && ids.length > 0 && ids.length % columns === 0;
    return (
      <section
        key={tier.id}
        className={'tm-tier' + (on ? ' tm-over' : '')}
        style={{ height }}
        onDragOver={(e) => over(e, { tier, ids, columns })}
        onDrop={(e) => drop(e, { tier, ids, columns })}
      >
        <div
          className={tier.name.length > 4 ? 'tm-label tm-long-label' : 'tm-label'}
          title={tier.name + ', ' + range}
          tabIndex={0}
          style={{ background: tier.color, color: contrast(tier.color) }}
        >
          <div>
            <strong>{tier.name}</strong>
            <small className="tm-ranked-count">{ids.length.toLocaleString()}</small>
            <small className="tm-range">{range}</small>
          </div>
        </div>
        <div className="tm-cells">
          {!ids.length && <span className="tm-empty">{on ? 'Drop here' : ''}</span>}
          {shown.map(({ id, i }: any) =>
            tile(
              id,
              i,
              columns,
              score(rating(high, tier.low, positions[tier.id][i], board.rows[tier.id].length)),
            ),
          )}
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
  return (
    <>
      <div className="tm-stats">
        <span>
          <b>{count.toLocaleString()}</b>
          {' ranked'}
        </span>
        {jumpState === 'missing' && (
          <span role="status">This {label(kind).toLowerCase()} is no longer ranked.</span>
        )}
        {pending ? (
          <span role="status">{opening ? 'Checking matches…' : 'Matches unavailable'}</span>
        ) : (
          <span>
            <b>{(hand.length + board.remaining).toLocaleString()}</b>
            {' waiting'}
          </span>
        )}
        {board.skipped > 0 && <span>{board.skipped + ' skipped'}</span>}
        <div className="tm-jumps">
          {grid.map((row) => (
            <button
              key={row.tier.id}
              style={{ background: row.tier.color, color: contrast(row.tier.color) }}
              onClick={() => jump(row)}
              title={'Jump to ' + row.tier.name}
              onDragEnter={() => {
                if (drag.current) {
                  speed.current = 0;
                  jump(row);
                }
              }}
            >
              {row.tier.name}
            </button>
          ))}
        </div>
        <input
          type="range"
          aria-label="Thumbnail size"
          min={50}
          max={136}
          step={2}
          value={size}
          onChange={(e) => setSize(+e.target.value)}
        />
      </div>
      {(thumbs.error || cards.error) && (
        <div role="alert">
          {thumbs.error || cards.error}
          <ActionButton
            title="Retry"
            onClick={() => {
              thumbs.retry();
              cards.retry();
            }}
          />
        </div>
      )}
      <div ref={area} className={'tm-workarea tm-' + dock + (side ? ' tm-side' : '')}>
        <div
          className="tm-board"
          style={{ '--tm-label-width': labelWidth + 'ch' }}
          ref={pane}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) speed.current = 0;
          }}
        >
          {grid.map(tierRow)}
        </div>
        {preview && (
          <TilePreview {...preview} key={preview.id} kind={kind} Native={Native} setPreview={setPreview} />
        )}

        <CandidateTray
          {...props}
          viewport={viewport}
          cards={cards}
          Native={Native}
          count={count}
          hand={hand}
          drag={drag}
          dragging={dragging}
          setDragging={setDragging}
          onDragOver={(e) => {
            if (drag.current) {
              speed.current = 0;
              e.preventDefault();
              setMark(null);
            }
          }}
          onDrop={(e) => drop(e)}
        />
      </div>
    </>
  );
}
