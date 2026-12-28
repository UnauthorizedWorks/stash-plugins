import { createElement, Fragment, useState } from '@shared/stash';
import { ratio } from '../Ratio';

type Count = { k: number; m: number; n: number; total?: number };

export function count(c: Count, includeIgnored = false) {
  if (!c) return '…';
  const ignored = (c.total ?? c.n) - c.n;
  return `${c.k}${c.m ? '+' + c.m : ''}/${c.n}${includeIgnored && ignored > 0 ? '+' + ignored : ''}`;
}
export function completionCount(c: Count, includeIgnored = false) {
  return c ? ratio(c.k, c.n, count(c, includeIgnored)) : '…';
}

export const countClass = (c: Count) =>
  c?.n > 0 && c.k === c.n ? 'sc-count-complete' : c?.k > 0 ? 'sc-count-partial' : '';

function completionParts(c: Count) {
  const total = c.total ?? c.n;
  const amounts = [c.k, c.m, Math.max(0, c.n - c.k - c.m), Math.max(0, total - c.n)];
  return ['available', 'wishlisted', 'unreviewed', 'ignored'].map((status, i) => ({
    amount: amounts[i],
    status,
    width: (amounts[i] / (total || 1)) * 100 + '%',
    label: amounts[i] + ' ' + status,
  }));
}

// Compact meters are children of clickable browser rows, with no nested
// focus targets. They share the exact segment order and palette of the main bar.
export function compactCompletion(c: Count) {
  const parts = completionParts(c);
  const label = parts.map((p) => p.label).join(', ');
  return (
    <span className="sc-completion-bar sc-mini-meter" role="img" aria-label={label} title={label}>
      {parts.map(
        (p) =>
          p.amount > 0 && (
            <span key={p.status} className={'sc-segment sc-segment-' + p.status} style={{ width: p.width }} />
          ),
      )}
    </span>
  );
}

export function CompletionBar({ c, label = 'Catalog breakdown' }: { c: Count; label?: string }) {
  const [tip, setTip] = useState(null as any);

  const position = (e: any, label: string) =>
    setTip({
      label,
      x: Math.max(8, Math.min(e.clientX + 12, window.innerWidth - 170)),
      y: Math.max(8, Math.min(e.clientY + 16, window.innerHeight - 42)),
    });
  return (
    <>
      <div className="sc-completion-bar" role="group" aria-label={label} onMouseLeave={() => setTip(null)}>
        {completionParts(c).map(
          ({ amount, status, width, label }) =>
            amount > 0 && (
              <span
                key={status}
                className={'sc-segment sc-segment-' + status}
                style={{ width }}
                aria-label={label}
                tabIndex={0}
                onMouseEnter={(e) => position(e, label)}
                onMouseMove={(e) => position(e, label)}
                onFocus={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  position({ clientX: r.left, clientY: r.bottom }, label);
                }}
                onBlur={() => setTip(null)}
              />
            ),
        )}
      </div>
      {tip && (
        <div className="sc-pointer-tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          {tip.label}
        </div>
      )}
    </>
  );
}
