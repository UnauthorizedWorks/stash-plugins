import { api, createElement, Fragment, useMemo, useRef, useState } from '@shared/stash';
import { libraryIcon } from '@shared/browser';
import { useNativeCard } from '@shared/cards';
import { ActionButton } from '../controls';
import { Guide } from '../guided/Guide';
import { startSearch, type Search } from '../guided/search';
import { label, type Kind, type Rows, type Tier } from '../model';
import { BoardShortcuts, RankTarget, TierStrip } from './BoardShortcuts';
import type { TierFocus } from './scoreRows';
import { destination, useBoardDrag } from './useBoardDrag';
import { CandidateTray } from './CandidateTray';
import { BoardRows } from './BoardRows';
import type { Preview } from './BoardTile';
import { TilePreview } from './TilePreview';
import { TierScope } from './TierScope';
import { useBoardGrid } from './useBoardGrid';
import { useBoardViewport } from './useBoardViewport';
import { useItems } from './useItems';
import { useRankJump } from './useRankJump';

export type BoardProps = {
  toolbar: React.RefObject<HTMLDivElement>;
  list?: { id: string; name: string };
  kind: Kind;
  board: {
    rev: number;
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
  placementStatus: 'idle' | 'placing' | 'saved';
  showFilters: () => void;
  entry: string;
  target?: string;
  focus?: TierFocus;
  filtered?: boolean;
  enter?: (id: string) => void;
};

export function Board(props: BoardProps) {
  const { kind, board, visible, busy, opening, entry, focus, enter } = props;
  const viewport = useBoardViewport(entry, board.tiers, !!focus);
  const { area, pane, dock, side, closed, dim, size, setSize, labelWidth } = viewport;
  const drag = useRef<string>(null);
  const pending = board.remaining == null;
  const [dragging, setDragging] = useState(null),
    [preview, setPreview] = useState<Preview>(null);
  const [guide, setGuide] = useState<{ search: Search; generation: number }>();
  const canCompare = dragging && !busy && !opening && !pending && !props.saving;

  const filtered = !!focus && props.filtered;
  const full = filtered && viewport.full;
  const { positions, count, grid, tiles } = useBoardGrid(board, visible, dragging, viewport, focus, full);
  const actions = useBoardDrag(props, viewport, positions, drag, dragging, setDragging);
  const { mark, result } = actions;
  const jumpState = useRankJump(props.target, !opening && !pending, grid, viewport);
  const order = focus ? '' : board.order || '';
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
  const cards = useItems(
    kind,
    closed || focus ? [] : board.hand,
    true,
    field,
    closed || focus ? [] : board.upcoming,
  );
  const thumbs = useItems(kind, dim.h ? tiles.filter((id) => !cards.map.has(id)) : [], false);
  const Native = useNativeCard(label(kind) + 'Card');
  return (
    <>
      {guide && (
        <Guide
          kind={kind}
          item={guide.search.item}
          boardSearch={guide.search}
          list={props.list}
          close={() => setGuide(undefined)}
          confirm={({ move }) => {
            setGuide(undefined);
            props.act('move', { ...move, guided: true, rev: guide.search.rev, generation: guide.generation });
          }}
        />
      )}
      <div className={'tm-stats' + (focus ? ' tm-score-stats' : '') + (filtered ? ' tm-filtered-stats' : '')}>
        {focus && dragging ? (
          <span className="tm-move-result" role="status">
            {mark?.placement ? destination(mark.placement) : '…'}
          </span>
        ) : filtered && result ? (
          <span className="tm-move-result" role="status">
            {result.text}
          </span>
        ) : filtered ? (
          <span className="tm-tier-count" title={'Matching items in ' + focus.tier.name}>
            <b>{count.toLocaleString()}</b> of {focus.ids.length.toLocaleString()} in {focus.tier.name}
          </span>
        ) : (
          <span>
            <b>{count.toLocaleString()}</b>
            {' ranked'}
          </span>
        )}
        {jumpState === 'missing' && (
          <span role="status">This {label(kind).toLowerCase()} is no longer ranked.</span>
        )}
        {!focus &&
          (pending ? (
            <span role="status">{opening ? 'Checking matches…' : 'Matches unavailable'}</span>
          ) : (
            <span>
              <b>{(hand.length + board.remaining).toLocaleString()}</b>
              {' waiting'}
            </span>
          ))}
        {!focus && board.skipped > 0 && <span>{board.skipped + ' skipped'}</span>}
        {result && !filtered && (
          <span className="tm-move-result" role="status">
            {result.text}
          </span>
        )}
        {filtered && <TierScope grid={grid} matches={visible} viewport={viewport} />}
        <div className="tm-board-tools">
          <BoardShortcuts grid={grid} focus={focus} dragging={dragging} actions={actions} />
          <span className="tm-placement-status" role="status" aria-label="Placements">
            {props.placementStatus === 'placing' && 'Saving…'}
            {props.placementStatus === 'saved' && (
              <span title="Placement saved">{libraryIcon('check', 15)}Saved</span>
            )}
          </span>
          <input
            type="range"
            aria-label="Thumbnail size"
            min={50}
            max={136}
            step={2}
            value={size}
            onChange={(e) => setSize(+e.target.value)}
          />
          {canCompare &&
            props.toolbar.current &&
            api.ReactDOM.createPortal(
              <RankTarget
                actions={actions}
                start={(item) => {
                  setPreview(null);
                  setGuide({ search: startSearch(board, item, visible), generation: board.generation });
                }}
              />,
              props.toolbar.current,
            )}
        </div>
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
          data-kind={kind}
          style={{ '--tm-label-width': labelWidth + 'ch' }}
          ref={pane}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) actions.clear();
          }}
        >
          {focus?.above && <TierStrip tier={focus.above} edge="above" actions={actions} />}
          <BoardRows
            board={board}
            matches={full ? visible : undefined}
            focus={focus}
            enter={enter}
            busy={busy}
            grid={grid}
            positions={positions}
            size={size}
            actions={actions}
            preview={preview?.id}
            show={setPreview}
            jumpState={jumpState}
            record={(id) => cards.map.get(id) || thumbs.map.get(id)}
          />
          {focus?.below && <TierStrip tier={focus.below} edge="below" actions={actions} />}
        </div>
        {preview && (
          <TilePreview {...preview} key={preview.id} kind={kind} Native={Native} setPreview={setPreview} />
        )}

        {!focus && (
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
                actions.clear();
                e.preventDefault();
              }
            }}
            onDrop={(e) => actions.drop(e)}
          />
        )}
      </div>
    </>
  );
}
