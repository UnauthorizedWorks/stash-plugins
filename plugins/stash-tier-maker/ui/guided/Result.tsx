import { createElement } from '@shared/stash';
import { Manual } from './Manual';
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
        {canPick && (
          <ActionButton title="Place manually" onClick={() => advance({ ...step, manual: true })} />
        )}
        <button type="button" className="tm-btn tm-primary" onClick={() => confirm(target)}>
          {text}
        </button>
      </div>
    </div>
  );
}
