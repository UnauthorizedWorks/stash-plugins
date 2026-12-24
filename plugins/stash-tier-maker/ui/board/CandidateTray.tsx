import { createElement, useLayoutEffect, useMemo, useRef } from '@shared/stash';
import { ActionButton, icon, SortDirection } from '../controls';
import { titleOf } from '../model';
import { candidateOrders } from '../views/matching';
import { candidateValue } from './candidateValue';
import { CandidateCard } from './CandidateCard';
import { dragProps } from './layout';
import { TrayHandle } from './TrayHandle';
import type { BoardProps } from './Board';
import type { BoardViewport } from './useBoardViewport';
import type { useItems } from './useItems';

type TrayProps = BoardProps & {
  viewport: BoardViewport;
  cards: ReturnType<typeof useItems>;
  Native: React.ElementType;
  count: number;
  hand: string[];
  drag: React.MutableRefObject<string>;
  dragging: string;
  setDragging: (id: string) => void;
  onDragOver: React.DragEventHandler;
  onDrop: React.DragEventHandler;
};

export function CandidateTray({
  viewport,
  cards,
  Native,
  count,
  hand,
  drag,
  dragging,
  setDragging,
  onDragOver,
  onDrop,
  kind,
  board,
  visible,
  playTimes,
  act,
  busy,
  opening,
  saving,
  showFilters,
}: TrayProps) {
  const { strip, dock, side, canDock, changeDock, closed, setClosed } = viewport;
  const locked = busy || opening || saving;
  const pending = board.remaining == null;
  const nextCount = Math.min(board.remaining, board.upcoming?.length || 25);
  const order = board.order || '';
  const field = order.replace(/^-/, '');
  const orders = candidateOrders(kind);
  const sortLabel = orders.find(([key]) => key === field)?.[1];
  const descending = order.startsWith('-');
  const restore = useRef(null);
  useLayoutEffect(() => {
    const previous = restore.current;
    if (!previous || previous.generation === board.generation || !strip.current) return;
    if (!cards.error && hand.some((id: string) => !cards.map.has(id))) return;
    const index = hand.findIndex((id: string) => !previous.ids.has(id));
    if (index >= 0) strip.current.children[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    restore.current = null;
  }, [board.generation, hand, cards.version, cards.error, closed]);
  function candidate(id: string) {
    const r = cards.map.get(id),
      title =
        field === 'title' && !r?.title && r?.files?.[0]?.path
          ? r.files[0].path.split(/[\\/]/).pop()
          : titleOf(r, id),
      value = candidateValue(
        field,
        pending && kind === 'performers' && field === 'play_duration' ? null : r,
        playTimes?.get(id),
      );
    return (
      <article key={id} className={'tm-card' + (dragging === id ? ' tm-lifted' : '')} aria-busy={!r}>
        <div className="tm-card-bar">
          <div
            className="tm-grip"
            title={'Drag ' + title}
            aria-label={'Drag ' + title}
            {...dragProps(drag, id, setDragging, busy || (pending && (!r || r.missing)))}
          >
            {icon('GripVertical')}
            <span className={field === 'name' || field === 'title' ? 'tm-sorted-title' : ''}>{title}</span>
            {value && (
              <div className="tm-sort-value" title={sortLabel + ', ' + value}>
                <small>{field === 'created_at' ? 'Added' : sortLabel}</small>
                <strong>{value}</strong>
              </div>
            )}
          </div>
          <ActionButton
            title={'Skip ' + title}
            glyph="Forward"
            disabled={locked}
            compact
            onClick={() => act('skip', { item: id })}
          />
        </div>
        <CandidateCard kind={kind} id={id} record={r} Native={Native} />
      </article>
    );
  }
  const candidates = useMemo(
    () => (closed ? null : hand.map(candidate)),
    [closed, hand, field, cards.version, cards.map, Native, playTimes, dragging, busy, locked, act],
  );
  function scroll(direction: number) {
    const el = strip.current;
    const distance = direction * 0.85;
    el.scrollBy({
      left: side ? 0 : el.clientWidth * distance,
      top: side ? el.clientHeight * distance : 0,
      behavior: 'smooth',
    });
  }
  function draw(order?: string) {
    strip.current?.scrollTo({ left: 0, top: 0 });
    if (order === undefined) act('next', {});
    else act('sort', { order });
  }
  const collapseIcon = dock === 'left' ? 'ChevronLeft' : dock === 'right' ? 'ChevronRight' : 'ChevronDown';
  const expandIcon = dock === 'left' ? 'ChevronRight' : dock === 'right' ? 'ChevronLeft' : 'ChevronUp';

  return (
    <div className={'tm-tray ' + kind + (closed ? ' tm-closed' : '')} onDragOver={onDragOver} onDrop={onDrop}>
      {!closed && <TrayHandle dock={dock} key={dock} />}
      <div className="tm-tray-head">
        <div className="tm-tray-name">
          <ActionButton
            title={closed ? 'Expand candidates' : 'Collapse candidates'}
            glyph={closed ? expandIcon : collapseIcon}
            compact
            aria-expanded={!closed}
            onClick={() => setClosed(!closed)}
          />
          <strong>
            {dragging && !board.hand.includes(dragging) ? 'Drop here to unplace' : 'Candidates'}
          </strong>
          <span className="tm-count">{pending && !hand.length ? '…' : hand.length}</span>
        </div>
        {canDock && (
          <div className="tm-docks" role="group" aria-label="Candidate position">
            {['left', 'bottom', 'right'].map((pos) => {
              const name = 'Dock candidates ' + pos;
              return (
                <button
                  key={pos}
                  type="button"
                  className={'tm-pos-' + pos}
                  aria-label={name}
                  aria-pressed={dock === pos}
                  title={name}
                  onClick={() => changeDock(pos)}
                />
              );
            })}
          </div>
        )}
        {canDock && (
          <label className={'tm-dock-picker tm-pos-' + dock} title="Candidate position">
            <select
              value={dock}
              onChange={(e) => changeDock(e.target.value)}
              aria-label="Dock candidates"
              className="tm-dock-select"
            >
              {[
                ['left', 'Left'],
                ['bottom', 'Bottom'],
                ['right', 'Right'],
              ].map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
          </label>
        )}
        {!closed && (
          <div className="tm-order">
            <label>
              <span>Sort by</span>
              <select
                value={field}
                onChange={(e) => {
                  const key = e.target.value;
                  draw(key && key !== 'title' && key !== 'name' ? '-' + key : key);
                }}
                aria-label="Sort candidates"
                title={'Sort by ' + sortLabel}
                disabled={locked}
                className="tm-sort"
              >
                {orders.map(([id, text]) => (
                  <option key={id} value={id}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
            {field && (
              <SortDirection
                descending={descending}
                reverse={() => draw(descending ? field : '-' + field)}
                disabled={locked}
              />
            )}
          </div>
        )}
        <div className="tm-batch">
          {!closed && (
            <ActionButton
              title="Previous candidates"
              glyph={side ? 'ChevronUp' : 'ChevronLeft'}
              className="tm-scroll"
              compact
              onClick={() => scroll(-1)}
            />
          )}
          {!closed && (
            <ActionButton
              title="More candidates"
              glyph={side ? 'ChevronDown' : 'ChevronRight'}
              className="tm-scroll"
              compact
              onClick={() => scroll(1)}
            />
          )}
          {board.skipped > 0 && (
            <ActionButton
              title={board.back === 'single' ? 'Undo skip' : 'Previous batch'}
              glyph="Undo"
              className="tm-back"
              disabled={locked}
              compact="adaptive"
              onClick={() => {
                setClosed(false);
                if (board.back === 'single')
                  restore.current = { generation: board.generation, ids: new Set(hand) };
                else strip.current?.scrollTo({ left: 0, top: 0 });
                act('unskip', {});
              }}
            />
          )}
          <ActionButton
            title={
              pending
                ? 'Next'
                : board.remaining
                  ? 'Next ' + nextCount
                  : board.hand.length
                    ? 'Skip remaining'
                    : board.skipped
                      ? 'Revisit skipped'
                      : 'Refresh'
            }
            glyph={board.remaining ? (order ? 'ArrowRight' : 'Shuffle') : 'RotateRight'}
            className="tm-primary"
            disabled={busy || opening || (saving && !board.upcoming?.length)}
            compact="adaptive"
            onClick={() => draw()}
          />
        </div>
      </div>
      {!closed && (
        <div ref={strip} className="tm-strip">
          {candidates}
          {!hand.length && pending && (
            <div className="tm-complete tm-pending" role="status">
              {opening ? 'Loading candidates…' : 'Reload to check candidates.'}
            </div>
          )}
          {!hand.length && !pending && (
            <div className="tm-complete">
              {icon('CircleCheck')}
              {board.remaining
                ? 'Batch complete. Draw the next ' + nextCount + ' when ready.'
                : board.skipped
                  ? 'Only skipped candidates remain.'
                  : count
                    ? 'All matching items ranked.'
                    : 'No matches for this tier list.'}
              {!visible.size && <ActionButton title="Edit filters" glyph="Filter" onClick={showFilters} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
