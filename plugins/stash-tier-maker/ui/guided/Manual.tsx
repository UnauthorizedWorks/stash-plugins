import { createElement, useMemo } from '@shared/stash';
import { contrast } from '../board/layout';
import { useItems } from '../board/useItems';
import { ActionButton, icon } from '../controls';
import { imageOf, titleOf, type Kind } from '../model';
import { destination, gaps } from './position';
import type { Search } from './search';
import type { Step } from './session';
import { useManualGrid } from './useManualGrid';

type Props = {
  kind: Kind;
  search: Search;
  subject: any;
  step: Step;
  advance: (next: Step) => void;
};

export function Manual({ kind, search, step, advance, subject }: Props) {
  const tier = step.result.tier;
  const option = search.tiers[tier];
  const { ids, positions } = search.rows[tier];
  const range = gaps(search, tier, step.picks);
  const start = range.conflict ? range.start : 0;
  const end = range.conflict ? range.end : positions.length;
  const matches = useMemo(() => positions.slice(start, end).map((i) => ids[i]), [ids, positions, start, end]);
  const initial = Math.min(end, Math.max(start, step.slot)) - start;
  const place = (i: number) => advance({ ...step, slot: start + i, manual: false, refined: true });
  const { pane, cells, row, size, marker, slot, pointer, handle, locate } = useManualGrid(
    option,
    matches,
    initial,
    place,
  );
  const items = useItems(
    kind,
    row.shown.map((v) => v.id),
    false,
  );
  const rank = destination(search, tier, start + slot).index + 1;
  const title = titleOf(subject, search.item);
  const src = imageOf(subject);
  return (
    <div className="tm-manual">
      {range.conflict && (
        <p>No position fits both choices. Place the item between or beside these opponents.</p>
      )}
      {items.error && (
        <p role="alert">
          {items.error} <ActionButton title="Retry" onClick={items.retry} />
        </p>
      )}
      <div ref={pane} className="tm-board" data-kind={kind}>
        <section className={'tm-tier' + (pointer ? ' tm-over' : '')} style={{ height: row.height }}>
          <div
            className="tm-label tm-long-label"
            title={option.name}
            style={{ backgroundColor: option.color, color: contrast(option.color) }}
          >
            <div>
              <strong>{option.name}</strong>
            </div>
          </div>
          <div
            ref={cells}
            className="tm-cells"
            onClick={(e) => {
              const next = locate(e);
              if (next != null) place(next);
            }}
          >
            {row.shown.map(({ id, i }) => {
              const item = items.map.get(id);
              const image = imageOf(item);
              const name = titleOf(item, id);
              const pick = step.picks.find((p) => p.id === id);
              return (
                <div
                  className="tm-tile"
                  key={id}
                  title={name}
                  style={{
                    width: size,
                    height: size,
                    left: (i % row.columns) * size,
                    top: Math.floor(i / row.columns) * size,
                  }}
                >
                  {image ? (
                    <img src={image} alt={name} draggable={false} />
                  ) : (
                    <span>{item ? name : '…'}</span>
                  )}
                  {range.conflict && pick?.won != null && <small>{pick.won ? 'Lost' : 'Won'}</small>}
                  <span className="tm-estimate">#{positions[start + i] + 1}</span>
                </div>
              );
            })}
            <div className="tm-mark" style={marker} />
          </div>
        </section>
      </div>
      <div className="tm-manual-tray">
        <p>Drag into the tier or tap a position.</p>
        <button
          type="button"
          className="tm-guide-item"
          {...handle}
          aria-description="Use arrow keys to move, then Enter to preview the placement."
        >
          {icon('GripVertical')}
          {src && <img src={src} alt="" draggable={false} />}
          <span>{title}</span>
          <strong aria-live="polite">#{rank}</strong>
        </button>
      </div>
      {pointer && (
        <div className="tm-manual-ghost" style={{ left: pointer.clientX, top: pointer.clientY }}>
          {src ? <img src={src} alt="" /> : title}
        </div>
      )}
    </div>
  );
}
