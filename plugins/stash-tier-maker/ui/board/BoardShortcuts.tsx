import { createElement, useState } from '@shared/stash';
import type { Tier } from '../model';
import { contrast, type layout } from './layout';
import { stripHeight, type TierFocus } from './scoreRows';
import type { useBoardDrag } from './useBoardDrag';

type Drag = ReturnType<typeof useBoardDrag>;

export function RankTarget({ actions, start }: { actions: Drag; start: (item: string) => void }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={'tm-rank-target' + (over ? ' tm-rank-over' : '')}
      onDragEnter={() => {
        actions.clear();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDragOver={(e) => {
        if (!actions.drag.current) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(e) => {
        const item = actions.takeDrop(e);
        if (item) start(item);
      }}
    >
      Help me rank
    </div>
  );
}

export function BoardShortcuts({
  grid,
  focus,
  dragging,
  actions,
}: {
  grid: ReturnType<typeof layout>;
  focus?: TierFocus;
  dragging: string;
  actions: Drag;
}) {
  function button(tier: Tier, top: number | 'end', key: string, arrow = '') {
    return (
      <button
        key={key}
        type="button"
        style={{ background: tier.color, color: contrast(tier.color) }}
        onClick={() => actions.jump(top)}
        title={'Jump to ' + tier.name}
        onDragEnter={() => {
          if (dragging) actions.jump(top);
        }}
      >
        {arrow}
        {tier.name}
      </button>
    );
  }
  return (
    <div className="tm-jumps">
      {focus?.above && button(focus.above, 0, 'above', '↑ ')}
      <div className="tm-jump-rows">{grid.map((row) => button(row.tier, row.y, row.tier.id))}</div>
      {focus?.below && button(focus.below, 'end', 'below', '↓ ')}
    </div>
  );
}

export function TierStrip({ tier, edge, actions }: { tier: Tier; edge: 'above' | 'below'; actions: Drag }) {
  const arrow = edge === 'above' ? '↑' : '↓';
  const action = edge === 'above' ? 'Move to bottom of' : 'Move to top of';
  return (
    <div
      className={'tm-tier-strip' + (actions.mark?.key === edge ? ' tm-strip-over' : '')}
      style={{ height: stripHeight, '--tm-tier-color': tier.color }}
      title={arrow + ' ' + action + ' ' + tier.name}
      onDragOver={(e) => actions.over(e, edge)}
      onDrop={(e) => actions.drop(e, edge)}
    >
      <span>
        <strong aria-hidden>{arrow}</strong> {action} <strong>{tier.name}</strong>
      </span>
    </div>
  );
}
