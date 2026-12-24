import { createElement, useMemo, useState } from '@shared/stash';
import type { Preview } from '../board/BoardTile';
import { contrast } from '../board/layout';
import { TilePreview } from '../board/TilePreview';
import { useItems } from '../board/useItems';
import { ActionButton, icon } from '../controls';
import { imageOf, titleOf, type Kind } from '../model';
import { CardLinks } from './CardLinks';
import { destination } from './position';
import type { Search } from './search';
import type { Step } from './session';
import { useManualGrid } from './useManualGrid';

type Props = {
  kind: Kind;
  search: Search;
  subject: any;
  step: Step;
  advance: (next: Step) => void;
  Native: React.ElementType;
  conflict: boolean;
};

export function Manual({ kind, search, step, advance, subject, Native, conflict }: Props) {
  const [preview, setPreview] = useState<Preview>(null);
  const tier = step.result.tier;
  const option = search.tiers[tier];
  const { ids, positions } = search.rows[tier];
  const matches = useMemo(() => positions.map((i) => ids[i]), [ids, positions]);
  const place = (slot: number) => {
    if (slot !== step.slot || !step.dropped) advance({ ...step, slot, dropped: true });
  };
  const { pane, cells, row, size, marker, slot, pointer, handle, inserted } = useManualGrid(
    option,
    matches,
    step.slot,
    place,
    step.dropped ? search.item : undefined,
  );
  const items = useItems(
    kind,
    row.shown.map(({ id }) => id).filter((id) => id !== search.item),
    false,
  );
  const rank = destination(search, tier, slot).index + 1;
  const title = titleOf(subject, search.item);
  const src = imageOf(subject);
  return (
    <div className="tm-manual">
      {conflict && <p>Your comparisons disagree. The tiles show which opponents won or lost.</p>}
      {items.error && (
        <p role="alert">
          {items.error} <ActionButton title="Retry" onClick={items.retry} />
        </p>
      )}
      <div className="tm-manual-tray">
        <div className="tm-guide-item" {...handle} title={title}>
          {icon('GripVertical')}
          {src && <img src={src} alt="" draggable={false} />}
          <span>Drag into the tier</span>
          <strong>#{rank.toLocaleString()}</strong>
        </div>
      </div>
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
          <div ref={cells} className="tm-cells">
            {row.shown.map(({ id, i }) => {
              const current = id === search.item;
              const shifted = inserted && i > slot;
              const number = current ? rank : shifted ? positions[i - 1] + 2 : positions[i] + 1;
              const item = current ? subject : items.map.get(id);
              const image = imageOf(item);
              const name = titleOf(item, id);
              const pick = conflict && step.picks.find((p) => p.id === id);
              return (
                <button
                  type="button"
                  className={current ? 'tm-tile tm-highlight' : 'tm-tile'}
                  key={id}
                  title={name}
                  aria-label={name}
                  aria-expanded={preview?.id === id}
                  onClick={(e) => setPreview({ id, anchor: e.currentTarget.getBoundingClientRect() })}
                  style={{
                    width: size,
                    height: size,
                    left: (i % row.columns) * size,
                    top: Math.floor(i / row.columns) * size,
                  }}
                >
                  {image ? (
                    <img src={image} alt="" draggable={false} decoding="async" />
                  ) : (
                    <span>{item ? name : '…'}</span>
                  )}
                  {pick && pick.won != null && <small>{pick.won ? 'Lost' : 'Won'}</small>}
                  <span className="tm-estimate">#{number.toLocaleString()}</span>
                </button>
              );
            })}
            {!inserted && <div className="tm-mark" style={marker} />}
          </div>
        </section>
      </div>
      {preview && (
        <CardLinks className="tm-preview-links">
          <TilePreview
            {...preview}
            key={preview.id}
            kind={kind}
            Native={Native}
            setPreview={setPreview}
            inGuide
          />
        </CardLinks>
      )}
      {pointer && (
        <div className="tm-manual-ghost" style={{ left: pointer.clientX, top: pointer.clientY }}>
          {src ? <img src={src} alt="" /> : title}
        </div>
      )}
    </div>
  );
}
