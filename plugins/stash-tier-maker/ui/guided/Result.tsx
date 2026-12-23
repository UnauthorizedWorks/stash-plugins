import { createElement, Fragment, useState } from '@shared/stash';
import { useItems } from '../board/useItems';
import { ActionButton } from '../controls';
import { imageOf, score, titleOf, type Kind } from '../model';
import { TierBadge } from '../rankings/TierBadge';
import { destination, gaps, refine, type Destination } from './position';
import { type Search } from './search';
import { refineStep, type Step } from './session';

type Props = {
  kind: Kind;
  search: Search;
  subject: any;
  detail: boolean;
  step: Step;
  advance: (next: Step) => void;
  confirm: (target: Destination) => void;
};

function Item({ record, id }: { record: any; id: string }) {
  const src = imageOf(record);
  return (
    <span className="tm-guide-item">
      {src && <img src={src} alt="" />}
      <span>{record ? titleOf(record, id) : 'Loading…'}</span>
    </span>
  );
}

// Page through large conflicts without fetching titles for an entire tier.
function Manual({ kind, search, step, advance, subject }: Props) {
  const tier = step.result.tier;
  const { ids, positions } = search.rows[tier];
  const range = gaps(search, tier, step.picks);
  const start = range.conflict ? range.start : 0;
  const end = range.conflict ? range.end : positions.length;
  const [at, setAt] = useState(start);
  const stop = Math.min(at + 5, end + 1);
  const neighbors = positions.slice(Math.max(0, at - 1), stop).map((i) => ids[i]);
  const items = useItems(kind, neighbors, false);
  const neighbor = (i: number) => {
    const id = ids[positions[i]];
    if (!id) return null;
    const pick = step.picks.find((p) => p.id === id);
    return (
      <div className="tm-neighbor">
        <span>#{positions[i] + 1}</span>
        <Item record={items.map.get(id)} id={id} />
        {pick?.won != null && <small>{pick.won ? 'Lost matchup' : 'Won matchup'}</small>}
      </div>
    );
  };
  return (
    <div className="tm-manual">
      <div className="tm-neighbor">
        <TierBadge tier={search.tiers[tier]} />
        <Item record={subject} id={search.item} />
      </div>
      {range.conflict && <p>No position fits both choices. Pick a gap to keep the other items in order.</p>}
      {items.error && (
        <p role="alert">
          {items.error} <ActionButton title="Retry" onClick={items.retry} />
        </p>
      )}
      {end - start >= 5 && (
        <div className="tm-guide-actions">
          <ActionButton title="Earlier" disabled={at === start} onClick={() => setAt(at - 5)} />
          <ActionButton title="Later" disabled={stop > end} onClick={() => setAt(stop)} />
        </div>
      )}
      {neighbor(at - 1)}
      {Array.from({ length: stop - at }, (_, offset) => {
        const slot = offset + at;
        const { index } = destination(search, tier, slot);
        return (
          <Fragment key={slot}>
            <button
              className="tm-gap"
              type="button"
              onClick={() => advance({ ...step, slot, manual: false })}
            >
              Place here · #{index + 1}
            </button>
            {neighbor(slot)}
          </Fragment>
        );
      })}
    </div>
  );
}

export function Result(props: Props) {
  const { subject, search, step, detail, confirm, advance } = props;
  if (step.manual) return <Manual {...props} />;
  const { tier, choices } = step.result;
  const target = destination(search, tier, step.slot);
  const { value, index, count, unchanged } = target;
  const option = search.tiers[tier];
  const action = search.current < 0 ? 'Place in ' : 'Move to ';
  const text = unchanged
    ? 'Keep current placement'
    : action + option.name + (detail ? ' and rate ' + score(value) : '');
  const comparisons = step.picks.filter((p) => p.won !== null).length;
  const { next, range } = refine(search, tier, step.picks);
  const canRefine = !step.refined && (next || range.conflict);
  const canPick = search.rows[tier].positions.length > 0;
  return (
    <div className="tm-recommendation">
      <Item record={subject} id={search.item} />
      <div className="tm-guide-summary">
        <TierBadge tier={option} />
        <strong>
          #{index + 1} of {count}
        </strong>
        {!unchanged && <span>Proposed rating {score(value)}</span>}
      </div>
      <p>
        {comparisons} {comparisons === 1 ? 'comparison' : 'comparisons'}
        {choices.length === 2 &&
          ' · Close call between ' + choices.map((i) => search.tiers[i].name).join(' and ')}
        {choices.length > 2 && ' · ' + choices.length + ' possible tiers'}
      </p>
      {choices.length > 1 && (
        <label>
          Choose tier
          <select
            className="form-control"
            value={tier}
            onChange={(e) => {
              const to = Number(e.target.value);
              advance({
                picks: step.picks,
                result: { tier: to, choices },
                slot: gaps(search, to, step.picks).slot,
              });
            }}
          >
            {choices.map((i) => (
              <option key={i} value={i}>
                {search.tiers[i].name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="tm-guide-actions">
        {canRefine && (
          <ActionButton title="Refine position" onClick={() => advance(refineStep(search, step))} />
        )}
        {canPick && !canRefine && (
          <ActionButton title="Choose position" onClick={() => advance({ ...step, manual: true })} />
        )}
        <button type="button" className="tm-btn tm-primary" onClick={() => confirm(target)}>
          {text}
        </button>
      </div>
    </div>
  );
}
